// VS Code client for the RAP Lens host spike (ARCHITECTURE.md 8.2, A1-A8).
// Every command writes to the "RAP Lens Spike" output channel. Not product code.

import * as vscode from "vscode";
import { LanguageClient, TransportKind, type LanguageClientOptions, type ServerOptions } from "vscode-languageclient/node";

const ADT_EXTENSION_ID = "SAPSE.adt-vscode";
const SELF_EXTENSION_ID = "nexform.rap-lens-spike";
const SEARCH_TIME_LIMIT_MS = 5000;
const SEARCH_MAX_DEPTH = 6;

interface ReadObjectParams {
  type: "BDEF" | "CLAS";
  name: string;
  part: string;
  near: string;
}

interface FlowGraph {
  schemaVersion: number;
  uri: string;
  nodes: Array<{ id: string; kind: string; label: string; detail: string; line: number }>;
}

let output: vscode.OutputChannel;
let client: LanguageClient | undefined;

function log(message: string): void {
  output.appendLine(`[${new Date().toISOString()}] ${message}`);
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function describeDocument(document: vscode.TextDocument): string {
  return (
    `scheme=${document.uri.scheme} languageId=${document.languageId} uri=${document.uri.toString()} ` +
    `fileName=${document.fileName} lines=${document.lineCount} dirty=${document.isDirty}`
  );
}

// A3: candidate file names for one object part, in both naming schemes and
// with both namespace encodings. Compared case-insensitively.
function candidateFileNames(params: Pick<ReadObjectParams, "type" | "name" | "part">): Set<string> {
  const name = params.name.toLowerCase();
  const namespaced = /^\/(\w+)\/(.+)$/.exec(name);
  const stems = namespaced ? [`(${namespaced[1]})${namespaced[2]}`, `#${namespaced[1]}#${namespaced[2]}`] : [name];
  const suffixes =
    params.type === "BDEF"
      ? [".bdef.abdl", ".bdef.asbdef"]
      : params.part === "main"
        ? [".clas.abap"]
        : [".clas.implementations.abap", ".clas.locals_imp.abap", ".clas.locals.abap"];
  return new Set(stems.flatMap((stem) => suffixes.map((suffix) => stem + suffix)));
}

async function findInDirectory(directory: vscode.Uri, names: Set<string>): Promise<vscode.Uri | undefined> {
  const entries = await vscode.workspace.fs.readDirectory(directory);
  const hit = entries.find(([entryName, type]) => type === vscode.FileType.File && names.has(entryName.toLowerCase()));
  return hit ? vscode.Uri.joinPath(directory, hit[0]) : undefined;
}

// A4: bounded breadth-first search through the workspace folders.
async function searchWorkspace(names: Set<string>): Promise<{ uri?: vscode.Uri; visited: number; ms: number }> {
  const started = Date.now();
  const queue = (vscode.workspace.workspaceFolders ?? []).map((folder) => ({ uri: folder.uri, depth: 0 }));
  let visited = 0;
  while (queue.length > 0 && Date.now() - started < SEARCH_TIME_LIMIT_MS) {
    const { uri, depth } = queue.shift()!;
    visited += 1;
    try {
      for (const [entryName, type] of await vscode.workspace.fs.readDirectory(uri)) {
        const child = vscode.Uri.joinPath(uri, entryName);
        if (type === vscode.FileType.File && names.has(entryName.toLowerCase())) {
          return { uri: child, visited, ms: Date.now() - started };
        }
        if (type === vscode.FileType.Directory && depth < SEARCH_MAX_DEPTH) {
          queue.push({ uri: child, depth: depth + 1 });
        }
      }
    } catch (error) {
      log(`  readDirectory failed for ${uri.toString()}: ${errorText(error)}`);
    }
  }
  return { visited, ms: Date.now() - started };
}

async function readText(uri: vscode.Uri): Promise<{ text: string; ms: number }> {
  const started = Date.now();
  const bytes = await vscode.workspace.fs.readFile(uri);
  return { text: new TextDecoder("utf-8").decode(bytes), ms: Date.now() - started };
}

// Server -> client request, resolved through vscode.workspace.fs only.
async function readObject(params: ReadObjectParams): Promise<{ uri: string; text: string } | null> {
  const names = candidateFileNames(params);
  log(`readObject ${params.type} ${params.name} ${params.part} near=${params.near} candidates=${[...names].join(",")}`);
  try {
    const sibling = await findInDirectory(vscode.Uri.joinPath(vscode.Uri.parse(params.near), ".."), names);
    const found = sibling ?? (await searchWorkspace(names)).uri;
    if (!found) {
      log("  readObject: not found in the sibling folder or the workspace folders");
      return null;
    }
    const { text, ms } = await readText(found);
    log(`  readObject: ${sibling ? "sibling" : "workspace search"} hit ${found.toString()} (${text.length} chars, read in ${ms} ms)`);
    return { uri: found.toString(), text };
  } catch (error) {
    log(`  readObject failed: ${errorText(error)}`);
    return null;
  }
}

function describeExports(exports: unknown): string {
  if (exports === undefined || exports === null) {
    return "none";
  }
  if (typeof exports !== "object") {
    return typeof exports;
  }
  return Object.entries(exports as Record<string, unknown>)
    .map(([key, value]) => `${key}:${typeof value}`)
    .join(", ");
}

// A1, A2, A5, A8.
async function dump(): Promise<void> {
  log("=== Dump host info ===");
  log(`VS Code ${vscode.version}, ${process.platform}/${process.arch}, remoteName=${vscode.env.remoteName ?? "none"}, theme=${vscode.ColorThemeKind[vscode.window.activeColorTheme.kind]}`);
  for (const id of [ADT_EXTENSION_ID, SELF_EXTENSION_ID]) {
    const extension = vscode.extensions.getExtension(id);
    if (!extension) {
      log(`${id}: not installed`);
      continue;
    }
    const pkg = extension.packageJSON as Record<string, unknown>;
    const contributes = (pkg.contributes ?? {}) as Record<string, unknown>;
    log(`${id} ${String(pkg.version)} kind=${vscode.ExtensionKind[extension.extensionKind]} active=${extension.isActive}`);
    if (id === ADT_EXTENSION_ID) {
      log(`  exports: ${extension.isActive ? describeExports(extension.exports) : "(not active yet)"}`);
      log(`  activationEvents: ${JSON.stringify(pkg.activationEvents ?? [])}`);
      log(`  contributes.languages: ${JSON.stringify(contributes.languages ?? [])}`);
      log(`  contributes keys: ${Object.keys(contributes).join(", ")}`);
    }
  }
  const languages = (await vscode.languages.getLanguages()).filter((id) => /abap|bdef|behav|cds|ddl|srv|sap/i.test(id));
  log(`ABAP-related language ids: ${languages.join(", ") || "(none)"}`);
  for (const folder of vscode.workspace.workspaceFolders ?? []) {
    log(`workspace folder "${folder.name}": ${folder.uri.toString()}`);
  }
  const editor = vscode.window.activeTextEditor;
  log(editor ? `active editor: ${describeDocument(editor.document)}` : "active editor: none");
  output.show(true);
}

// A3: what a package folder looks like.
async function listFolder(): Promise<void> {
  const editor = vscode.window.activeTextEditor;
  if (!editor) {
    void vscode.window.showWarningMessage("Open an ABAP object first.");
    return;
  }
  const folder = vscode.Uri.joinPath(editor.document.uri, "..");
  for (const directory of [folder, vscode.Uri.joinPath(folder, "..")]) {
    try {
      const entries = await vscode.workspace.fs.readDirectory(directory);
      log(`=== ${directory.toString()} (${entries.length} entries) ===`);
      for (const [name, type] of entries) {
        log(`  ${vscode.FileType[type] ?? type}  ${name}`);
      }
    } catch (error) {
      log(`readDirectory failed for ${directory.toString()}: ${errorText(error)}`);
    }
  }
  output.show(true);
}

// A4: the three ways to find an object that is not open, with timings.
async function readPool(): Promise<void> {
  const editor = vscode.window.activeTextEditor;
  const match = editor && /implementation\s+in\s+class\s+([\w/]+)/i.exec(editor.document.getText());
  if (!editor || !match) {
    void vscode.window.showWarningMessage("Open a BDEF with 'implementation in class' first.");
    return;
  }
  const params = { type: "CLAS" as const, name: match[1].toUpperCase(), part: "implementations" };
  const names = candidateFileNames(params);
  log(`=== Read behavior pool ${params.name} (candidates ${[...names].join(", ")}) ===`);
  const folder = vscode.Uri.joinPath(editor.document.uri, "..");
  try {
    log(`sibling folder: ${(await findInDirectory(folder, names))?.toString() ?? "no hit"}`);
  } catch (error) {
    log(`sibling folder failed: ${errorText(error)}`);
  }
  const findStarted = Date.now();
  try {
    const glob = `**/{${[...names].join(",")}}`;
    const hits = await vscode.workspace.findFiles(glob, undefined, 5);
    log(`findFiles(${glob}): ${hits.map((uri) => uri.toString()).join(", ") || "no hit"} in ${Date.now() - findStarted} ms`);
  } catch (error) {
    log(`findFiles failed: ${errorText(error)}`);
  }
  const search = await searchWorkspace(names);
  log(`workspace search: ${search.uri?.toString() ?? "no hit"}, ${search.visited} folders in ${search.ms} ms`);
  if (search.uri) {
    for (const attempt of ["first", "repeat"]) {
      try {
        const { text, ms } = await readText(search.uri);
        log(`readFile ${attempt}: ${text.length} chars in ${ms} ms, first line "${text.split(/\r?\n/, 1)[0]}"`);
      } catch (error) {
        log(`readFile ${attempt} failed: ${errorText(error)}`);
      }
    }
  }
  output.show(true);
}

function flowMapHtml(): string {
  const nonce = Math.random().toString(36).slice(2);
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}';">
<style nonce="${nonce}">
  body { font-family: var(--vscode-font-family); color: var(--vscode-foreground); background: var(--vscode-editor-background); }
  li { cursor: pointer; padding: 2px 0; }
  li:hover { color: var(--vscode-textLink-foreground); }
  .kind { opacity: 0.7; display: inline-block; min-width: 9em; }
</style>
</head>
<body>
<h3>RAP Lens spike flow map</h3>
<p id="status">Waiting for graph...</p>
<ul id="nodes"></ul>
<script nonce="${nonce}">
  const vscode = acquireVsCodeApi();
  window.addEventListener("message", (event) => {
    const message = event.data;
    if (message.type !== "graph") { return; }
    document.getElementById("status").textContent = message.graph.nodes.length + " nodes from " + message.graph.uri;
    const list = document.getElementById("nodes");
    list.replaceChildren(...message.graph.nodes.map((node) => {
      const item = document.createElement("li");
      item.innerHTML = '<span class="kind"></span><span class="label"></span>';
      item.querySelector(".kind").textContent = node.kind;
      item.querySelector(".label").textContent = node.label + (node.detail ? " (" + node.detail + ")" : "") + "  line " + (node.line + 1);
      item.addEventListener("click", () => vscode.postMessage({ type: "reveal", uri: message.graph.uri, line: node.line }));
      return item;
    }));
  });
  vscode.postMessage({ type: "ready" });
</script>
</body>
</html>`;
}

// A7: webview beside an ADT editor, click to reveal a line.
async function openFlowMap(): Promise<void> {
  const editor = vscode.window.activeTextEditor;
  if (!editor || !client) {
    void vscode.window.showWarningMessage("Open a BDEF first.");
    return;
  }
  const uri = editor.document.uri.toString();
  const column = editor.viewColumn ?? vscode.ViewColumn.One;
  const panel = vscode.window.createWebviewPanel("rapLensSpikeFlowMap", "RAP Lens Spike Flow Map", vscode.ViewColumn.Beside, { enableScripts: true });
  panel.webview.html = flowMapHtml();
  panel.webview.onDidReceiveMessage(async (message: { type: string; uri?: string; line?: number }) => {
    if (message.type === "ready") {
      const graph = await client!.sendRequest<FlowGraph>("rapLens/flowMap", { uri });
      log(`flowMap: ${graph.nodes.length} nodes`);
      void panel.webview.postMessage({ type: "graph", graph });
    } else if (message.type === "reveal" && message.uri !== undefined && message.line !== undefined) {
      const range = new vscode.Range(message.line, 0, message.line, 0);
      try {
        await vscode.window.showTextDocument(vscode.Uri.parse(message.uri), { viewColumn: column, selection: range });
        log(`reveal ok: line ${message.line + 1}`);
      } catch (error) {
        log(`reveal failed: ${errorText(error)}`);
      }
    }
  });
}

async function startClient(context: vscode.ExtensionContext): Promise<LanguageClient> {
  const bdefLanguages = (await vscode.languages.getLanguages()).filter((id) => /bdef|behav/i.test(id));
  const documentSelector = [
    { pattern: "**/*.bdef.{abdl,asbdef}" },
    { pattern: "**/*.clas*.abap" },
    ...bdefLanguages.map((language) => ({ language })),
  ];
  log(`document selector: ${JSON.stringify(documentSelector)}`);
  const module = context.asAbsolutePath("dist/server.js");
  const serverOptions: ServerOptions = {
    run: { module, transport: TransportKind.stdio },
    debug: { module, transport: TransportKind.stdio },
  };
  const clientOptions: LanguageClientOptions = {
    documentSelector,
    outputChannel: output,
    initializationOptions: { host: "vscode-spike" },
  };
  const languageClient = new LanguageClient("rapLensSpike", "RAP Lens Spike", serverOptions, clientOptions);
  languageClient.onRequest("rapLens/readObject", readObject);
  await languageClient.start();
  return languageClient;
}

export async function activate(context: vscode.ExtensionContext): Promise<void> {
  output = vscode.window.createOutputChannel("RAP Lens Spike");
  log("RAP Lens spike activated");
  context.subscriptions.push(
    output,
    vscode.workspace.onDidOpenTextDocument((document) => {
      if (document.uri.scheme !== "output") {
        log(`opened: ${describeDocument(document)}`);
      }
    }),
    vscode.commands.registerCommand("rapLensSpike.dump", dump),
    vscode.commands.registerCommand("rapLensSpike.listFolder", listFolder),
    vscode.commands.registerCommand("rapLensSpike.readPool", readPool),
    vscode.commands.registerCommand("rapLensSpike.flowMap", openFlowMap),
  );
  for (const document of vscode.workspace.textDocuments) {
    if (document.uri.scheme !== "output") {
      log(`already open: ${describeDocument(document)}`);
    }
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
