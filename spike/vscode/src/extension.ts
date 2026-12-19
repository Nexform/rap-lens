// Throwaway host spike for RAP Lens on ADT for VS Code: ARCHITECTURE.md 8.2, questions A1-A8, on the
// real language server and the real flow map. Everything it finds goes to the output channel
// "RAP Lens Spike". Never merged: the findings go into ARCHITECTURE.md section 9, then into clients/vscode.

import { readFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import * as vscode from "vscode";
import {
  LanguageClient,
  TransportKind,
  type DocumentSelector,
  type LanguageClientOptions,
  type ServerOptions,
  type StaticFeature,
} from "vscode-languageclient/node";
import { identifyDocument, isSourceOf, type LookupType } from "../../../packages/core/src/source";

const ADT_EXTENSION_ID = "SAPSE.adt-vscode";
const SELF_EXTENSION_ID = "nexform.rap-lens-spike";
const FLOW_MAP = "rapLens/flowMap";
const READ_OBJECT = "rapLens/readObject";
const ANALYZED = "rapLens/analyzed";
const SEARCH_TIME_LIMIT_MS = 5000;
const SEARCH_MAX_DEPTH = 6;

interface ReadObjectParams {
  type: LookupType;
  name: string;
  near: string;
}

interface Position {
  line: number;
  character: number;
}

interface FlowLocation {
  uri: string;
  range: { start: Position; end: Position };
  object?: { type: string; name: string };
}

interface FlowMapSummary {
  graph: { entities: { name: string; poolState?: string; nodes: unknown[] }[] };
  findings: { ruleId: string }[];
}

let output: vscode.OutputChannel;
let client: LanguageClient | undefined;

function log(message: string): void {
  output.appendLine(`[${new Date().toISOString()}] ${message}`);
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Question 1 of the spike: does core know the object behind a URI of ADT for VS Code? */
function describeIdentity(uri: string): string {
  const identity = identifyDocument(uri);
  return identity
    ? `${identity.type} names=[${identity.names.join(",")}] scope=${identity.scope || "-"}`
    : "none (core does not know this file)";
}

function describeDocument(document: vscode.TextDocument): string {
  return (
    `scheme=${document.uri.scheme} languageId=${document.languageId} uri=${document.uri.toString()} ` +
    `dirty=${document.isDirty} identity=${describeIdentity(document.uri.toString())}`
  );
}

function describeTab(tab: vscode.Tab): string {
  const input = tab.input;
  if (input instanceof vscode.TabInputText) {
    return `text editor "${tab.label}" ${input.uri.toString()}`;
  }
  if (input instanceof vscode.TabInputCustom) {
    return `custom editor ${input.viewType} "${tab.label}" ${input.uri.toString()}`;
  }
  if (input instanceof vscode.TabInputWebview) {
    return `webview ${input.viewType} "${tab.label}"`;
  }
  return `other "${tab.label}"`;
}

/** The URI behind the active tab, also for a custom editor. */
function activeUri(): vscode.Uri | undefined {
  const input = vscode.window.tabGroups.activeTabGroup.activeTab?.input;
  if (input instanceof vscode.TabInputText || input instanceof vscode.TabInputCustom) {
    return input.uri;
  }
  return vscode.window.activeTextEditor?.document.uri;
}

async function readText(uri: vscode.Uri): Promise<{ text: string; ms: number }> {
  const started = Date.now();
  const bytes = await vscode.workspace.fs.readFile(uri);
  return { text: new TextDecoder("utf-8").decode(bytes), ms: Date.now() - started };
}

/** PR #48: the server ignores a source it reads only if the URI string equals that of an open document. */
function openState(uri: vscode.Uri): string {
  const documents = vscode.workspace.textDocuments;
  if (documents.some((document) => document.uri.toString() === uri.toString())) {
    return "[open, same URI]";
  }
  const sameFile = documents.find(
    (document) =>
      document.uri.scheme === uri.scheme && document.uri.path.toLowerCase() === uri.path.toLowerCase(),
  );
  return sameFile ? `[OPEN UNDER ANOTHER URI: ${sameFile.uri.toString()}]` : "[not open]";
}

function stemsOf(name: string): string[] {
  const lower = name.toLowerCase();
  const namespaced = /^\/([^/]+)\/(.+)$/.exec(lower);
  return namespaced ? [`(${namespaced[1]})${namespaced[2]}`, `#${namespaced[1]}#${namespaced[2]}`] : [lower];
}

/** A3: whether a file name holds a source of an object, by the naming schemes that core knows (4.2). */
function holdsSource(fileName: string, type: string, name: string): boolean {
  if (type === "CLAS" || type === "DDLS" || type === "BDEF") {
    return isSourceOf(identifyDocument(fileName), type, name);
  }
  const lower = fileName.toLowerCase();
  return stemsOf(name).some((stem) => lower.startsWith(`${stem}.${type.toLowerCase()}.`));
}

/** Bounded breadth-first search under `start`, skipping what was searched; the matches of the first folder with any. */
async function searchTree(
  start: vscode.Uri,
  searched: Set<string>,
  matches: (fileName: string) => boolean,
  deadline: number,
): Promise<{ uris: vscode.Uri[]; visited: number }> {
  const queue = [{ uri: start, depth: 0 }];
  let visited = 0;
  for (let next = queue.shift(); next && Date.now() < deadline; next = queue.shift()) {
    const { uri, depth } = next;
    if (searched.has(uri.toString())) {
      continue;
    }
    visited += 1;
    try {
      const entries = await vscode.workspace.fs.readDirectory(uri);
      const uris = entries
        .filter(([fileName, type]) => type === vscode.FileType.File && matches(fileName))
        .map(([fileName]) => vscode.Uri.joinPath(uri, fileName));
      if (uris.length > 0) {
        return { uris, visited };
      }
      for (const [fileName, type] of entries) {
        if (type === vscode.FileType.Directory && depth < SEARCH_MAX_DEPTH) {
          queue.push({ uri: vscode.Uri.joinPath(uri, fileName), depth: depth + 1 });
        }
      }
    } catch (error) {
      log(`  readDirectory failed for ${uri.toString()}: ${errorText(error)}`);
    }
  }
  searched.add(start.toString());
  return { uris: [], visited };
}

/**
 * A4: the files of an object, nearest first. ADT for VS Code sorts a package into folders per object
 * type, so this searches under the folder of `near`, then under each folder above it up to the
 * workspace folder (the package comes before the System Library), then the other workspace folders.
 */
async function locate(
  type: string,
  name: string,
  near: vscode.Uri | undefined,
): Promise<{ uris: vscode.Uri[]; how: string; ms: number }> {
  const started = Date.now();
  const deadline = started + SEARCH_TIME_LIMIT_MS;
  const matches = (fileName: string) => holdsSource(fileName, type, name);
  const searched = new Set<string>();
  let visited = 0;
  if (near) {
    const root = vscode.workspace.getWorkspaceFolder(near)?.uri.toString();
    let folder = vscode.Uri.joinPath(near, "..");
    for (let level = 0; level <= SEARCH_MAX_DEPTH && Date.now() < deadline; level += 1) {
      const found = await searchTree(folder, searched, matches, deadline);
      visited += found.visited;
      if (found.uris.length > 0) {
        return {
          uris: found.uris,
          how: `search under the folder ${level} level(s) above, ${visited} folders`,
          ms: Date.now() - started,
        };
      }
      const parent = vscode.Uri.joinPath(folder, "..");
      if (folder.toString() === root || parent.toString() === folder.toString()) {
        break;
      }
      folder = parent;
    }
  }
  for (const workspaceFolder of vscode.workspace.workspaceFolders ?? []) {
    const found = await searchTree(workspaceFolder.uri, searched, matches, deadline);
    visited += found.visited;
    if (found.uris.length > 0) {
      return { uris: found.uris, how: `workspace search, ${visited} folders`, ms: Date.now() - started };
    }
  }
  const outcome = Date.now() >= deadline ? `time limit of ${SEARCH_TIME_LIMIT_MS} ms` : "searched all";
  return { uris: [], how: `${outcome}, ${visited} folders`, ms: Date.now() - started };
}

/**
 * rapLens/readObject through vscode.workspace.fs only. It also returns what is open, on purpose: the
 * server must ignore those (PR #48), and the log shows whether their URIs are the same.
 */
async function readObject(params: ReadObjectParams): Promise<{ uri: string; text: string }[]> {
  log(`readObject ${params.type} ${params.name} near=${params.near}`);
  try {
    const { uris, how, ms } = await locate(params.type, params.name, vscode.Uri.parse(params.near));
    if (uris.length === 0) {
      log(`  not found: ${how} in ${ms} ms`);
      return [];
    }
    log(`  found by ${how} in ${ms} ms`);
    const sources: { uri: string; text: string }[] = [];
    for (const uri of uris) {
      const read = await readText(uri);
      log(`  ${uri.toString()}: ${read.text.length} chars in ${read.ms} ms ${openState(uri)}`);
      sources.push({ uri: uri.toString(), text: read.text });
    }
    return sources;
  } catch (error) {
    log(`  readObject failed: ${errorText(error)}`);
    return [];
  }
}

function describeExports(exports: unknown): string {
  if (exports === undefined || exports === null) {
    return "none";
  }
  return typeof exports === "object"
    ? Object.entries(exports as Record<string, unknown>)
        .map(([key, value]) => `${key}:${typeof value}`)
        .join(", ") || "{}"
    : typeof exports;
}

/** A1, A2, A5, A8. */
async function dump(): Promise<void> {
  log("=== Dump host info (A1, A2, A5, A8) ===");
  log(
    `VS Code ${vscode.version}, ${process.platform}/${process.arch}, extension host Node ${process.versions.node}, ` +
      `remoteName=${vscode.env.remoteName ?? "none"}, uiKind=${vscode.UIKind[vscode.env.uiKind]}`,
  );
  for (const id of [ADT_EXTENSION_ID, SELF_EXTENSION_ID]) {
    const extension = vscode.extensions.getExtension(id);
    if (!extension) {
      log(`${id}: not installed`);
      continue;
    }
    const pkg = extension.packageJSON as Record<string, unknown>;
    log(
      `${id} ${String(pkg.version)} kind=${vscode.ExtensionKind[extension.extensionKind]} active=${extension.isActive}`,
    );
    if (id !== ADT_EXTENSION_ID) {
      continue;
    }
    const contributes = (pkg.contributes ?? {}) as Record<string, unknown>;
    log(`  exports (A5): ${extension.isActive ? describeExports(extension.exports) : "(not active yet)"}`);
    log(`  extensionKind in package.json: ${JSON.stringify(pkg.extensionKind ?? null)}`);
    log(`  contributes: ${Object.keys(contributes).join(", ")}`);
    log(`  languages: ${JSON.stringify(contributes.languages ?? [])}`);
    log(`  customEditors: ${JSON.stringify(contributes.customEditors ?? [])}`);
    log(`  resourceLabelFormatters: ${JSON.stringify(contributes.resourceLabelFormatters ?? [])}`);
  }
  const languages = (await vscode.languages.getLanguages()).filter((id) =>
    /abap|bdef|behav|cds|ddl/i.test(id),
  );
  log(`ABAP-related language ids: ${languages.join(", ") || "(none)"}`);
  for (const folder of vscode.workspace.workspaceFolders ?? []) {
    const writable = vscode.workspace.fs.isWritableFileSystem(folder.uri.scheme);
    log(
      `workspace folder "${folder.name}": ${folder.uri.toString()} (file system writable=${String(writable)})`,
    );
  }
  for (const tab of vscode.window.tabGroups.all.flatMap((group) => group.tabs)) {
    log(`tab: ${describeTab(tab)}`);
  }
  for (const document of vscode.workspace.textDocuments.filter(
    (candidate) => candidate.uri.scheme !== "output",
  )) {
    log(`document: ${describeDocument(document)}`);
  }
  output.show(true);
}

/** A3: what the folder of the active file and its parent hold. */
async function listFolder(): Promise<void> {
  const uri = activeUri();
  if (!uri) {
    void vscode.window.showWarningMessage("Open an ABAP object first.");
    return;
  }
  for (const directory of [vscode.Uri.joinPath(uri, ".."), vscode.Uri.joinPath(uri, "..", "..")]) {
    try {
      const entries = await vscode.workspace.fs.readDirectory(directory);
      log(`=== ${directory.toString()} (${entries.length} entries) ===`);
      for (const [fileName, type] of entries) {
        log(`  ${vscode.FileType[type] ?? type}  ${fileName}  identity=${describeIdentity(fileName)}`);
      }
    } catch (error) {
      log(`readDirectory failed for ${directory.toString()}: ${errorText(error)}`);
    }
  }
  output.show(true);
}

/** A4: the ways to find the behavior pool of the active BDEF, with timings of a first and a repeated read. */
async function readPool(): Promise<void> {
  const uri = activeUri();
  const text = uri ? (vscode.window.activeTextEditor?.document.getText() ?? (await readText(uri)).text) : "";
  const name = /implementation\s+in\s+class\s+([\w/]+)/i.exec(text)?.[1]?.toLowerCase();
  if (!uri || !name) {
    void vscode.window.showWarningMessage("Open a BDEF with 'implementation in class' first.");
    return;
  }
  log(`=== Read behavior pool ${name} of ${uri.toString()} (A4) ===`);
  const located = await locate("CLAS", name, uri);
  log(`locate: ${located.uris.length} files by ${located.how} in ${located.ms} ms`);
  const glob = `**/{${stemsOf(name)
    .map((stem) => `${stem}.clas*.abap`)
    .join(",")}}`;
  const findStarted = Date.now();
  try {
    const hits = await vscode.workspace.findFiles(glob, undefined, 20);
    log(`findFiles(${glob}): ${hits.length} hits in ${Date.now() - findStarted} ms`);
    hits.forEach((hit) => log(`  ${hit.toString()}`));
  } catch (error) {
    log(`findFiles failed: ${errorText(error)}`);
  }
  for (const file of located.uris) {
    for (const attempt of ["first", "repeat"]) {
      try {
        const read = await readText(file);
        log(
          `readFile ${attempt} ${file.toString()}: ${read.text.length} chars in ${read.ms} ms ${openState(file)}`,
        );
      } catch (error) {
        log(`readFile ${attempt} failed for ${file.toString()}: ${errorText(error)}`);
      }
    }
  }
  output.show(true);
}

/** A7: the real flow map bundle, inlined into one page with a nonce, as the Eclipse client does. */
function pageHtml(context: vscode.ExtensionContext): string {
  const read = (file: string) => readFileSync(context.asAbsolutePath(`dist/web/${file}`), "utf8");
  const nonce = randomBytes(16).toString("base64");
  return (
    '<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8">' +
    `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}';">` +
    `<style nonce="${nonce}">${read("flowmap.css")}</style></head>` +
    `<body><div id="app"></div><script nonce="${nonce}">${read("flowmap.js")}</script></body></html>`
  );
}

function isBdef(document: vscode.TextDocument): boolean {
  return identifyDocument(document.uri.toString())?.type === "BDEF";
}

let panel: vscode.WebviewPanel | undefined;
let target: vscode.TextDocument | undefined;
let targetColumn: vscode.ViewColumn | undefined;
let pageReady = false;
let requests = 0;

function post(message: unknown): void {
  void panel?.webview.postMessage(message);
}

function postTheme(): void {
  const kind = vscode.window.activeColorTheme.kind;
  post({
    type: "theme",
    dark: kind === vscode.ColorThemeKind.Dark || kind === vscode.ColorThemeKind.HighContrast,
  });
}

function follow(editor: vscode.TextEditor | undefined): void {
  if (!editor || editor.document.uri.scheme === "output") {
    return;
  }
  if (isBdef(editor.document)) {
    target = editor.document;
    targetColumn = editor.viewColumn;
    void load(false);
  } else if (/bdef|behav/i.test(editor.document.languageId)) {
    log(`core does not identify this BDEF, the map cannot follow it: ${describeDocument(editor.document)}`);
  }
}

async function load(refresh: boolean): Promise<void> {
  if (!panel || !pageReady || !client) {
    return;
  }
  if (!target) {
    post({ type: "empty" });
    return;
  }
  const uri = target.uri.toString();
  const request = ++requests;
  try {
    const result = await client.sendRequest<FlowMapSummary | null>(FLOW_MAP, { uri, refresh });
    if (request !== requests) {
      return;
    }
    if (!result) {
      log(`flowMap ${uri}: null`);
      post({
        type: "empty",
        text: "The server has no flow map for this document; see the output RAP Lens Spike.",
      });
      return;
    }
    const entities = result.graph.entities
      .map((entity) => `${entity.name} (pool ${entity.poolState ?? "-"}, ${entity.nodes.length} cards)`)
      .join("; ");
    const findings = result.findings.map((finding) => finding.ruleId).join(", ") || "none";
    log(`flowMap ${uri}${refresh ? " (refresh)" : ""}: ${entities || "no entity"}; findings: ${findings}`);
    post({ type: "flowMap", result });
  } catch (error) {
    log(`flowMap failed: ${errorText(error)}`);
    post({ type: "empty", text: `RAP Lens could not build the flow map: ${errorText(error)}` });
  }
}

/** A7: a click in the map. A location that names an object opens the object's file if the workspace has it. */
async function reveal(location: FlowLocation): Promise<void> {
  const column = targetColumn ?? vscode.ViewColumn.One;
  if (location.object) {
    const { type, name } = location.object;
    const located = await locate(type, name, target?.uri);
    const file = located.uris
      .filter((uri) => !uri.path.toLowerCase().endsWith(".json"))
      .sort((left, right) => left.path.length - right.path.length)[0];
    log(
      `reveal object ${type} ${name}: ${file ? file.toString() : "not found"} (${located.how}, ${located.ms} ms)`,
    );
    if (file) {
      try {
        await vscode.window.showTextDocument(file, { viewColumn: column, preview: false });
        return;
      } catch (error) {
        log(`  open failed: ${errorText(error)}`);
      }
    }
  }
  const { start, end } = location.range;
  try {
    await vscode.window.showTextDocument(vscode.Uri.parse(location.uri), {
      viewColumn: column,
      preview: false,
      selection: new vscode.Range(start.line, start.character, end.line, end.character),
    });
    log(`reveal ${location.uri} line ${start.line + 1}: ok`);
  } catch (error) {
    log(`reveal ${location.uri} line ${start.line + 1} failed: ${errorText(error)}`);
  }
}

function openFlowMap(context: vscode.ExtensionContext): void {
  follow(vscode.window.activeTextEditor);
  if (panel) {
    panel.reveal(undefined, true);
    return;
  }
  panel = vscode.window.createWebviewPanel(
    "rapLensSpikeFlowMap",
    "RAP Flow Map (spike)",
    { viewColumn: vscode.ViewColumn.Beside, preserveFocus: true },
    { enableScripts: true, retainContextWhenHidden: true, localResourceRoots: [] },
  );
  pageReady = false;
  panel.webview.html = pageHtml(context);
  panel.webview.onDidReceiveMessage((message: { type?: string; location?: FlowLocation }) => {
    switch (message.type) {
      case "ready":
        pageReady = true;
        postTheme();
        void load(false);
        break;
      case "refresh":
        void load(true);
        break;
      case "reveal":
        if (message.location) {
          void reveal(message.location);
        }
        break;
      default:
        log(`message of the page not known: ${JSON.stringify(message)}`);
    }
  });
  panel.onDidDispose(() => {
    panel = undefined;
  });
}

/** PR #47: the client declares that it takes rapLens/analyzed. */
const analyzedFeature: StaticFeature = {
  fillClientCapabilities(capabilities) {
    capabilities.experimental = {
      ...(capabilities.experimental as object | undefined),
      rapLens: { analyzed: true },
    };
  },
  initialize() {
    // Nothing to set up.
  },
  getState() {
    return { kind: "static" };
  },
  clear() {
    // Nothing to clear.
  },
};

async function startClient(context: vscode.ExtensionContext): Promise<LanguageClient> {
  const languages = (await vscode.languages.getLanguages()).filter((id) =>
    /abap|bdef|behav|cds|ddl/i.test(id),
  );
  const documentSelector: DocumentSelector = [
    { pattern: "**/*.bdef.{abdl,asbdef}" },
    { pattern: "**/*.clas*.abap" },
    { pattern: "**/*.ddls.{asddls,acds}" },
    ...languages.map((language) => ({ language })),
  ];
  log(`document selector: ${JSON.stringify(documentSelector)}`);
  const module = context.asAbsolutePath("dist/server.cjs");
  const serverOptions: ServerOptions = {
    run: { module, transport: TransportKind.stdio },
    debug: { module, transport: TransportKind.stdio },
  };
  const clientOptions: LanguageClientOptions = {
    documentSelector,
    outputChannel: output,
    traceOutputChannel: output,
  };
  const languageClient = new LanguageClient("rapLensSpike", "RAP Lens Spike", serverOptions, clientOptions);
  languageClient.registerFeature(analyzedFeature);
  languageClient.onRequest(READ_OBJECT, readObject);
  languageClient.onNotification(ANALYZED, ({ uri }: { uri: string }) => {
    const codes = vscode.languages
      .getDiagnostics(vscode.Uri.parse(uri))
      .filter((diagnostic) => diagnostic.source === "rap-lens")
      .map((diagnostic) =>
        String(typeof diagnostic.code === "object" ? diagnostic.code.value : diagnostic.code),
      );
    log(`analyzed ${uri}: RAP Lens diagnostics ${codes.join(", ") || "none"}`);
    if (uri === target?.uri.toString()) {
      void load(false);
    }
  });
  await languageClient.start();
  return languageClient;
}

export async function activate(context: vscode.ExtensionContext): Promise<void> {
  output = vscode.window.createOutputChannel("RAP Lens Spike");
  output.show(true);
  log(`RAP Lens spike activated: VS Code ${vscode.version}, extension host Node ${process.versions.node}`);
  context.subscriptions.push(
    output,
    vscode.workspace.onDidOpenTextDocument((document) => {
      if (document.uri.scheme !== "output") {
        log(`opened: ${describeDocument(document)}`);
      }
    }),
    vscode.window.tabGroups.onDidChangeTabs(({ opened }) =>
      opened.forEach((tab) => log(`tab opened: ${describeTab(tab)}`)),
    ),
    vscode.window.onDidChangeActiveTextEditor((editor) => {
      if (panel) {
        follow(editor);
      }
    }),
    vscode.window.onDidChangeActiveColorTheme(() => postTheme()),
    vscode.commands.registerCommand("rapLensSpike.dump", dump),
    vscode.commands.registerCommand("rapLensSpike.listFolder", listFolder),
    vscode.commands.registerCommand("rapLensSpike.readPool", readPool),
    vscode.commands.registerCommand("rapLensSpike.flowMap", () => openFlowMap(context)),
  );
  for (const document of vscode.workspace.textDocuments.filter(
    (candidate) => candidate.uri.scheme !== "output",
  )) {
    log(`already open: ${describeDocument(document)}`);
  }
  try {
    client = await startClient(context);
    log("language client started");
  } catch (error) {
    log(`language client failed to start: ${errorText(error)}`);
  }
}

export async function deactivate(): Promise<void> {
  await client?.stop();
}
