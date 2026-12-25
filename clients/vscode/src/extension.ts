// RAP Lens for ABAP Development Tools for VS Code and local abapGit folders (ARCHITECTURE.md 4.6): starts
// the language server on the extension host's Node, reads for it the objects that are not open and shows
// the flow map.
import { posix } from "node:path";
import type { FlowObject } from "@rap-lens/core";
import { identifyDocument, opensObject, type SourceFile } from "@rap-lens/core/source";
import {
  ANALYZED,
  FLOW_MAP,
  READ_OBJECT,
  type AnalyzedParams,
  type ExperimentalCapabilities,
  type FlowMapParams,
  type FlowMapResult,
  type ReadObjectParams,
} from "@rap-lens/server/protocol";
import * as vscode from "vscode";
import {
  LanguageClient,
  TransportKind,
  type LanguageClientOptions,
  type ServerOptions,
  type StaticFeature,
} from "vscode-languageclient/node";
import { FLOW_MAP_VIEW, FlowMapPanel } from "./flowMap";
import { holdsSource, ObjectFinder, type FileTree } from "./objects";

/** ADT for VS Code serves a system as the `abap` file system; abapGit folders are plain files. */
const SCHEMES = ["abap", "file"];
/** By file name (4.2): ADT for VS Code opens a BDEF as plain text, without a language of its own. */
const PATTERNS = ["**/*.bdef.{abdl,asbdef}", "**/*.clas*.abap", "**/*.ddls.{acds,asddls}"];
const SELECTOR = SCHEMES.flatMap((scheme) => PATTERNS.map((pattern) => ({ scheme, pattern })));

/** Declares in `initialize` that the client takes `rapLens/analyzed` (4.3), on which the flow map reloads. */
const TAKES_ANALYZED: StaticFeature = {
  fillClientCapabilities(capabilities) {
    const experimental: ExperimentalCapabilities = { rapLens: { analyzed: true } };
    capabilities.experimental = { ...(capabilities.experimental as object | undefined), ...experimental };
  },
  initialize() {
    // Nothing to set up: the notification has its handler.
  },
  getState: () => ({ kind: "static" }),
  clear() {
    // Nothing to clear.
  },
};

let client: LanguageClient | undefined;

/** Activated after startup; the server starts with the first BDEF that opens, as in Eclipse. */
export function activate(context: vscode.ExtensionContext): void {
  const output = vscode.window.createOutputChannel("RAP Lens", { log: true });
  // One finder for sources and links, so that both use the same folder listings.
  const finder = new ObjectFinder(workspaceTree(output));
  const flowMap = new FlowMapPanel(context.extensionUri, {
    hasFlowMap: isBehaviorDefinition,
    flowMap: async (uri, refresh) => {
      const params: FlowMapParams = { uri, refresh };
      return client ? client.sendRequest<FlowMapResult | null>(FLOW_MAP, params) : null;
    },
    findObject: (object, near) => findObject(finder, object, near),
    log: (line) => output.appendLine(line),
  });
  const startFor = (document: vscode.TextDocument) => {
    if (!client && isBehaviorDefinition(document)) {
      client = createClient(context, output, finder, flowMap);
      client
        .start()
        .catch((error: unknown) =>
          output.appendLine(`The server did not start: ${String(error)}. Reload the window to try again.`),
        );
    }
  };
  context.subscriptions.push(
    output,
    flowMap,
    vscode.commands.registerCommand("rapLens.showFlowMap", () => flowMap.show()),
    vscode.window.registerWebviewPanelSerializer(FLOW_MAP_VIEW, flowMap),
    vscode.workspace.onDidOpenTextDocument(startFor),
  );
  vscode.workspace.textDocuments.forEach(startFor);
}

export async function deactivate(): Promise<void> {
  await client?.stop();
}

function isBehaviorDefinition(document: vscode.TextDocument): boolean {
  return (
    vscode.languages.match(SELECTOR, document) > 0 &&
    identifyDocument(document.uri.toString())?.type === "BDEF"
  );
}

function createClient(
  context: vscode.ExtensionContext,
  output: vscode.LogOutputChannel,
  finder: ObjectFinder<vscode.Uri>,
  flowMap: FlowMapPanel,
): LanguageClient {
  const serverOptions: ServerOptions = {
    module: context.asAbsolutePath("dist/server/server.cjs"),
    transport: TransportKind.stdio,
  };
  const clientOptions: LanguageClientOptions = { documentSelector: SELECTOR, outputChannel: output };
  const languageClient = new LanguageClient("rapLens", "RAP Lens", serverOptions, clientOptions);
  languageClient.registerFeature(TAKES_ANALYZED);
  languageClient.onRequest(READ_OBJECT, (params: ReadObjectParams) => readObject(finder, output, params));
  languageClient.onNotification(ANALYZED, ({ uri }: AnalyzedParams) => flowMap.analyzed(uri));
  return languageClient;
}

function workspaceTree(output: vscode.OutputChannel): FileTree<vscode.Uri> {
  return {
    async list(folder) {
      try {
        const entries = await vscode.workspace.fs.readDirectory(folder);
        return entries.map(([name, type]) => ({ name, folder: (type & vscode.FileType.Directory) !== 0 }));
      } catch (error) {
        output.appendLine(`Cannot list ${folder.toString()}: ${String(error)}`);
        throw error;
      }
    },
    child: (folder, name) => vscode.Uri.joinPath(folder, name),
    parent: (location) => vscode.Uri.joinPath(location, ".."),
    name: (location) => posix.basename(location.path),
    // A workspace folder can come with a trailing slash; the folders above a file come without.
    key: (location) => location.toString().replace(/\/$/, ""),
  };
}

/**
 * `rapLens/readObject` (4.3): the sources of an object, found in the workspace folder of the document
 * that needs it and read in parallel. Open documents are left out, the server has them with their edits.
 * Nothing is read while the setting `rapLens.readObjects` is off, as with the preference in Eclipse.
 * Each request leaves one line in the output, with its time and folder listings.
 */
async function readObject(
  finder: ObjectFinder<vscode.Uri>,
  output: vscode.OutputChannel,
  { type, name, near }: ReadObjectParams,
): Promise<SourceFile[]> {
  if (!vscode.workspace.getConfiguration("rapLens").get<boolean>("readObjects", true)) {
    output.appendLine(`readObject ${type} ${name}: not read, the setting rapLens.readObjects is off`);
    return [];
  }
  const started = Date.now();
  const from = vscode.Uri.parse(near);
  const root = vscode.workspace.getWorkspaceFolder(from)?.uri;
  const found = await finder.find(from, root, { type, name }, (file) => holdsSource(file, type, name));
  const open = new Set(vscode.workspace.textDocuments.map((document) => document.uri.toString()));
  const decoder = new TextDecoder();
  const reads = await Promise.allSettled(
    found.files
      .filter((file) => !open.has(file.toString()))
      .map(async (file) => ({
        uri: file.toString(),
        text: decoder.decode(await vscode.workspace.fs.readFile(file)),
      })),
  );
  const sources = reads.flatMap((read) => {
    if (read.status === "fulfilled") {
      return [read.value];
    }
    output.appendLine(`Cannot read a source of ${type} ${name}: ${String(read.reason)}`);
    return [];
  });
  output.appendLine(
    `readObject ${type} ${name}: ${Date.now() - started} ms, files found ${found.files.length}, ` +
      `read ${sources.length}, folders listed ${found.listed}, slowest listing ${found.slowestMs} ms` +
      (root ? "" : ", in no workspace folder"),
  );
  return sources;
}

/** The file that opens an object named on the flow map, found as `rapLens/readObject` finds sources. */
async function findObject(
  finder: ObjectFinder<vscode.Uri>,
  object: FlowObject,
  near: string,
): Promise<vscode.Uri | undefined> {
  const from = vscode.Uri.parse(near);
  const root = vscode.workspace.getWorkspaceFolder(from)?.uri;
  const found = await finder.find(from, root, object, (file) => opensObject(file, object.type, object.name));
  return found.files[0];
}
