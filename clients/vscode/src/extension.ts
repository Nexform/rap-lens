// RAP Lens for ABAP Development Tools for VS Code and local abapGit folders (ARCHITECTURE.md 4.6): starts
// the language server on the extension host's Node and reads for it the objects that are not open.
import { identifyDocument, type SourceFile } from "@rap-lens/core/source";
import { READ_OBJECT, type ReadObjectParams } from "@rap-lens/server/protocol";
import * as vscode from "vscode";
import {
  LanguageClient,
  TransportKind,
  type LanguageClientOptions,
  type ServerOptions,
} from "vscode-languageclient/node";
import { holdsSource, ObjectFinder, type FileTree } from "./objects";

/** ADT for VS Code serves a system as the `abap` file system; abapGit folders are plain files. */
const SCHEMES = ["abap", "file"];
/** By file name (4.2): ADT for VS Code opens a BDEF as plain text, without a language of its own. */
const PATTERNS = ["**/*.bdef.{abdl,asbdef}", "**/*.clas*.abap", "**/*.ddls.{acds,asddls}"];
const SELECTOR = SCHEMES.flatMap((scheme) => PATTERNS.map((pattern) => ({ scheme, pattern })));

let client: LanguageClient | undefined;

/** Activated after startup; the server starts with the first BDEF that opens, as in Eclipse. */
export function activate(context: vscode.ExtensionContext): void {
  const output = vscode.window.createOutputChannel("RAP Lens");
  const startFor = (document: vscode.TextDocument) => {
    if (!client && vscode.languages.match(SELECTOR, document) > 0 && isBdef(document)) {
      client = createClient(context, output);
      client
        .start()
        .catch((error: unknown) =>
          output.appendLine(`The server did not start: ${String(error)}. Reload the window to try again.`),
        );
    }
  };
  context.subscriptions.push(output, vscode.workspace.onDidOpenTextDocument(startFor));
  vscode.workspace.textDocuments.forEach(startFor);
}

export async function deactivate(): Promise<void> {
  await client?.stop();
}

function isBdef(document: vscode.TextDocument): boolean {
  return identifyDocument(document.uri.toString())?.type === "BDEF";
}

function createClient(context: vscode.ExtensionContext, output: vscode.OutputChannel): LanguageClient {
  const serverOptions: ServerOptions = {
    module: context.asAbsolutePath("dist/server/server.cjs"),
    transport: TransportKind.stdio,
  };
  const clientOptions: LanguageClientOptions = { documentSelector: SELECTOR, outputChannel: output };
  const languageClient = new LanguageClient("rapLens", "RAP Lens", serverOptions, clientOptions);
  const finder = new ObjectFinder(workspaceTree(output));
  languageClient.onRequest(READ_OBJECT, (params: ReadObjectParams) => readObject(finder, output, params));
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
    // A workspace folder can come with a trailing slash; the folders above a file come without.
    key: (location) => location.toString().replace(/\/$/, ""),
  };
}

/**
 * `rapLens/readObject` (4.3): the sources of an object, found in the workspace folder of the document
 * that needs it and read in parallel. Open documents are left out, the server has them with their edits.
 * Each request leaves one line in the output, with its time and folder listings.
 */
async function readObject(
  finder: ObjectFinder<vscode.Uri>,
  output: vscode.OutputChannel,
  { type, name, near }: ReadObjectParams,
): Promise<SourceFile[]> {
  const started = Date.now();
  const from = vscode.Uri.parse(near);
  const root = vscode.workspace.getWorkspaceFolder(from)?.uri;
  const found = await finder.find(from, root, (fileName) => holdsSource(fileName, type, name));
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
