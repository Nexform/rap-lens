// Stub language server for the RAP Lens host spike (ARCHITECTURE.md section 8).
// It only makes host behavior visible: it logs what it receives, marks BDEFs
// with a diagnostic, answers hover, probes rapLens/readObject and returns a
// crude rapLens/flowMap graph. None of this is product code.

import {
  createConnection,
  DiagnosticSeverity,
  ProposedFeatures,
  TextDocuments,
  TextDocumentSyncKind,
  type Diagnostic,
  type Hover,
  type InitializeResult,
} from "vscode-languageserver/node";
import { TextDocument } from "vscode-languageserver-textdocument";

const SOURCE = "rap-lens-spike";
const READ_OBJECT_TIMEOUT_MS = 15000;

interface ReadObjectParams {
  type: "BDEF" | "CLAS";
  name: string;
  part: string;
  near: string;
}

interface ReadObjectResult {
  uri: string;
  text: string;
}

interface FlowNode {
  id: string;
  kind: "entity" | "determination" | "validation" | "action" | "sideEffects";
  label: string;
  detail: string;
  line: number;
}

const connection = createConnection(ProposedFeatures.all);
const documents = new TextDocuments(TextDocument);
const openVersions = new Map<string, number>();
const changeCounts = new Map<string, number>();
const probeResults = new Map<string, Diagnostic>();

function log(message: string): void {
  connection.console.info(`[stub ${new Date().toISOString()}] ${message}`);
}

function schemeOf(uri: string): string {
  const colon = uri.indexOf(":");
  return colon > 0 ? uri.slice(0, colon) : "(none)";
}

function isBdef(document: TextDocument): boolean {
  return (
    /\.bdef\.(abdl|asbdef)$/i.test(document.uri) ||
    /bdef|behav/i.test(document.languageId) ||
    /\bdefine\s+behavior\s+for\b/i.test(document.getText())
  );
}

function firstLine(text: string): string {
  return text.split(/\r?\n/, 1)[0].slice(0, 120);
}

function lineDiagnostic(line: number, severity: DiagnosticSeverity, message: string): Diagnostic {
  return { range: { start: { line, character: 0 }, end: { line, character: 200 } }, severity, source: SOURCE, message };
}

function publish(document: TextDocument): void {
  if (!isBdef(document)) {
    return;
  }
  const changes = changeCounts.get(document.uri) ?? 0;
  const diagnostics = [
    lineDiagnostic(
      0,
      DiagnosticSeverity.Warning,
      `RAP Lens spike: BDEF seen. languageId=${document.languageId}, scheme=${schemeOf(document.uri)}, version=${document.version}, changes=${changes}`,
    ),
  ];
  const probe = probeResults.get(document.uri);
  if (probe) {
    diagnostics.push(probe);
  }
  void connection.sendDiagnostics({ uri: document.uri, diagnostics });
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`timeout after ${ms} ms`)), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error instanceof Error ? error : new Error(String(error)));
      },
    );
  });
}

async function probeBehaviorPool(document: TextDocument): Promise<void> {
  const match = /implementation\s+in\s+class\s+([\w/]+)/i.exec(document.getText());
  if (!match) {
    log(`readObject probe skipped: no 'implementation in class' in ${document.uri}`);
    return;
  }
  const params: ReadObjectParams = { type: "CLAS", name: match[1].toUpperCase(), part: "implementations", near: document.uri };
  const line = document.positionAt(match.index).line;
  const outcomes: string[] = [];
  for (const attempt of ["first", "repeat"]) {
    const started = Date.now();
    try {
      const result = await withTimeout(
        connection.sendRequest<ReadObjectResult | null>("rapLens/readObject", params),
        READ_OBJECT_TIMEOUT_MS,
      );
      const ms = Date.now() - started;
      outcomes.push(result ? `${attempt}: ${result.text.length} chars in ${ms} ms` : `${attempt}: null in ${ms} ms`);
      log(`readObject ${attempt} -> ${result ? `${result.uri} (${result.text.length} chars)` : "null"} in ${ms} ms`);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      outcomes.push(`${attempt}: error ${message}`);
      log(`readObject ${attempt} failed: ${message}`);
      break;
    }
  }
  probeResults.set(
    document.uri,
    lineDiagnostic(line, DiagnosticSeverity.Information, `RAP Lens spike: readObject(CLAS ${params.name}, implementations) ${outcomes.join("; ")}`),
  );
  publish(document);
}

const NODE_PATTERNS: ReadonlyArray<{ kind: FlowNode["kind"]; pattern: RegExp }> = [
  { kind: "entity", pattern: /\bdefine\s+behavior\s+for\s+([\w/]+)(?:\s+alias\s+(\w+))?/i },
  { kind: "determination", pattern: /\bdetermination\s+(\w+)\s+on\s+(modify|save)/i },
  { kind: "validation", pattern: /\bvalidation\s+(\w+)\s+on\s+(save)/i },
  { kind: "action", pattern: /\b((?:(?:static|factory|internal|draft|repeatable)\s+)*action)\s*(?:\([^)]*\))?\s+(\w+)/i },
  { kind: "sideEffects", pattern: /\bside\s+effects\b/i },
];

function flowMap(document: TextDocument): { schemaVersion: number; uri: string; nodes: FlowNode[] } {
  const nodes: FlowNode[] = [];
  document
    .getText()
    .split(/\r?\n/)
    .forEach((text, line) => {
      for (const { kind, pattern } of NODE_PATTERNS) {
        const match = pattern.exec(text);
        if (!match) {
          continue;
        }
        const label = kind === "action" ? match[2] : (match[1] ?? kind);
        const detail = kind === "action" ? match[1] : (match[2] ?? "");
        nodes.push({ id: `${kind}:${line}`, kind, label, detail, line });
      }
    });
  return { schemaVersion: 0, uri: document.uri, nodes };
}

connection.onInitialize((params): InitializeResult => {
  const client = params.clientInfo ? `${params.clientInfo.name} ${params.clientInfo.version ?? ""}` : "(no clientInfo)";
  log(
    `initialize from ${client}; rootUri=${params.rootUri ?? "null"}; workspaceFolders=${params.workspaceFolders?.length ?? 0}; ` +
      `textDocument capabilities=${Object.keys(params.capabilities.textDocument ?? {}).join(",")}; ` +
      `initializationOptions=${JSON.stringify(params.initializationOptions ?? null)}`,
  );
  return {
    capabilities: { textDocumentSync: TextDocumentSyncKind.Incremental, hoverProvider: true },
    serverInfo: { name: "rap-lens-spike-server", version: "0.0.1" },
  };
});

connection.onInitialized(() => log("initialized"));

documents.onDidOpen(({ document }) => {
  log(
    `didOpen uri=${document.uri} scheme=${schemeOf(document.uri)} languageId=${document.languageId} version=${document.version} ` +
      `length=${document.getText().length} bdef=${isBdef(document)} firstLine="${firstLine(document.getText())}"`,
  );
  openVersions.set(document.uri, document.version);
  changeCounts.set(document.uri, 0);
  publish(document);
  if (isBdef(document)) {
    void probeBehaviorPool(document);
  }
});

documents.onDidChangeContent(({ document }) => {
  const count = changeCounts.get(document.uri);
  if (count === undefined || document.version === openVersions.get(document.uri)) {
    return;
  }
  changeCounts.set(document.uri, count + 1);
  log(`didChange uri=${document.uri} version=${document.version} length=${document.getText().length}`);
  publish(document);
});

documents.onDidClose(({ document }) => {
  log(`didClose uri=${document.uri}`);
  openVersions.delete(document.uri);
  changeCounts.delete(document.uri);
  probeResults.delete(document.uri);
  void connection.sendDiagnostics({ uri: document.uri, diagnostics: [] });
});

connection.onHover((params): Hover | null => {
  const document = documents.get(params.textDocument.uri);
  log(`hover uri=${params.textDocument.uri} line=${params.position.line} character=${params.position.character}`);
  if (!document) {
    return null;
  }
  const lineText = document.getText({
    start: { line: params.position.line, character: 0 },
    end: { line: params.position.line + 1, character: 0 },
  });
  const before = /[\w~/]*$/.exec(lineText.slice(0, params.position.character))?.[0] ?? "";
  const after = /^[\w~/]*/.exec(lineText.slice(params.position.character))?.[0] ?? "";
  const word = before + after;
  return {
    contents: {
      kind: "markdown",
      value: [
        "**RAP Lens spike hover**",
        "",
        `- uri: \`${document.uri}\``,
        `- languageId: \`${document.languageId}\``,
        `- position: ${params.position.line + 1}:${params.position.character + 1}`,
        `- word: \`${word}\``,
      ].join("\n"),
    },
  };
});

connection.onRequest("rapLens/flowMap", (params: { uri: string }) => {
  const document = documents.get(params.uri);
  log(`flowMap uri=${params.uri} known=${document !== undefined}`);
  return document ? flowMap(document) : { schemaVersion: 0, uri: params.uri, nodes: [] };
});

connection.onShutdown(() => log("shutdown"));

documents.listen(connection);
connection.listen();
