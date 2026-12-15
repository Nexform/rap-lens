import {
  analyze,
  containsPosition,
  identifyDocument,
  isSourceOf,
  type Analysis,
  type Finding,
  type LookupType,
  type SourceFile,
} from "@rap-lens/core";
import {
  DiagnosticSeverity,
  ErrorCodes,
  ResponseError,
  TextDocuments,
  TextDocumentSyncKind,
  type Connection,
  type Diagnostic,
  type Hover,
} from "vscode-languageserver";
import { TextDocument } from "vscode-languageserver-textdocument";
import { version } from "../package.json";
import { describeNode } from "./hover";
import {
  FLOW_MAP,
  READ_OBJECT,
  type FlowMapParams,
  type FlowMapResult,
  type ReadObjectParams,
} from "./protocol";

const RULE_DOCS = "https://github.com/Nexform/rap-lens/blob/main/docs/rules";
const DEBOUNCE_MS = 200;
const READ_OBJECT_TIMEOUT_MS = 5000;
/** An analysis can learn of further objects from the ones it reads: a projection view names the base BDEF. */
const MAX_LOOKUP_ROUNDS = 3;
const LOOKUP_TYPES: readonly LookupType[] = ["CLAS", "DDLS", "BDEF"];
const keyOf = (type: LookupType, name: string): string => `${type}:${name.toLowerCase()}`;
const isSourceFile = (value: unknown): value is SourceFile =>
  typeof value === "object" &&
  value !== null &&
  typeof (value as Partial<SourceFile>).uri === "string" &&
  typeof (value as Partial<SourceFile>).text === "string";
const SEVERITIES = {
  error: DiagnosticSeverity.Error,
  warning: DiagnosticSeverity.Warning,
  info: DiagnosticSeverity.Information,
} as const;

/**
 * Wires core to a language server connection. All sources come from the
 * client: open documents through text synchronization, anything else through
 * `rapLens/readObject`. The server itself reads neither disk nor network.
 */
export function startServer(connection: Connection): void {
  const documents = new TextDocuments(TextDocument);
  const analyses = new Map<string, Analysis>();
  /** Per BDEF: sources the client returned for objects that are not open, by type and name. */
  const fetched = new Map<string, Map<string, SourceFile[]>>();
  /** Per BDEF: every object its last analysis asked for, by type and name. */
  const dependencies = new Map<string, Set<string>>();
  /** Per target document: the diagnostics each BDEF contributed. */
  const published = new Map<string, Map<string, Diagnostic[]>>();
  const pending = new Set<string>();
  let clientReadsObjects = true;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let queue: Promise<void> = Promise.resolve();

  const isBdef = (uri: string): boolean => identifyDocument(uri)?.type === "BDEF";

  const openSources = (scope: string, type: LookupType, name: string): SourceFile[] =>
    documents
      .all()
      .filter((document) => {
        const identity = identifyDocument(document.uri);
        return identity?.scope === scope && isSourceOf(identity, type, name);
      })
      .map((document) => ({ uri: document.uri, text: document.getText() }));

  const readObject = async (type: LookupType, name: string, near: string): Promise<SourceFile[]> => {
    if (!clientReadsObjects) {
      return [];
    }
    const params: ReadObjectParams = { type, name, near };
    let timeout: ReturnType<typeof setTimeout> | undefined;
    try {
      // The answer comes from another process: only well-formed sources are taken from it.
      const result = await Promise.race([
        connection.sendRequest<unknown>(READ_OBJECT, params),
        new Promise<null>((resolve) => {
          timeout = setTimeout(() => resolve(null), READ_OBJECT_TIMEOUT_MS);
        }),
      ]);
      return Array.isArray(result) ? result.filter(isSourceFile) : [];
    } catch (error) {
      if (error instanceof ResponseError && error.code === ErrorCodes.MethodNotFound) {
        clientReadsObjects = false;
      }
      return [];
    } finally {
      clearTimeout(timeout);
    }
  };

  const publish = (owner: string, findings: Finding[]): void => {
    const byTarget = new Map<string, Diagnostic[]>([[owner, []]]);
    for (const finding of findings) {
      const diagnostics = byTarget.get(finding.uri) ?? [];
      diagnostics.push({
        range: finding.range,
        severity: SEVERITIES[finding.severity],
        source: "rap-lens",
        code: finding.ruleId,
        codeDescription: { href: `${RULE_DOCS}/${finding.ruleId}.md` },
        message: finding.message,
      });
      byTarget.set(finding.uri, diagnostics);
    }
    const targets = new Set(byTarget.keys());
    for (const [target, owners] of published) {
      if (owners.has(owner)) {
        targets.add(target);
      }
    }
    for (const target of targets) {
      const owners = published.get(target) ?? new Map<string, Diagnostic[]>();
      const own = byTarget.get(target);
      if (own) {
        owners.set(owner, own);
      } else {
        owners.delete(owner);
      }
      if (owners.size > 0) {
        published.set(target, owners);
      } else {
        published.delete(target);
      }
      void connection.sendDiagnostics({ uri: target, diagnostics: [...owners.values()].flat() });
    }
  };

  /** Removes everything a closed BDEF contributed, also its own empty entry. */
  const retract = (owner: string): void => {
    publish(owner, []);
    const owners = published.get(owner);
    owners?.delete(owner);
    if (owners?.size === 0) {
      published.delete(owner);
    }
  };

  const analyzeBdef = async (uri: string): Promise<void> => {
    const document = documents.get(uri);
    if (!document) {
      return;
    }
    const scope = identifyDocument(uri)?.scope ?? "";
    const cache = fetched.get(uri) ?? new Map<string, SourceFile[]>();
    fetched.set(uri, cache);
    for (let round = 1; ; round++) {
      const current = documents.get(uri);
      if (!current) {
        return;
      }
      const used = new Set<string>();
      const missing: [LookupType, string][] = [];
      const analysis = analyze({ uri, text: current.getText() }, (type, name) => {
        const key = keyOf(type, name);
        used.add(key);
        const open = openSources(scope, type, name);
        if (open.length === 0 && !cache.has(key)) {
          missing.push([type, name]);
        }
        return open.length > 0 ? open : (cache.get(key) ?? []);
      });
      if (missing.length === 0 || round === MAX_LOOKUP_ROUNDS) {
        analyses.set(uri, analysis);
        dependencies.set(uri, used);
        publish(uri, analysis.findings);
        return;
      }
      // Ask the client for what is not open, then analyze again with the answers.
      for (const [type, name] of missing) {
        cache.set(keyOf(type, name), await readObject(type, name, uri));
      }
    }
  };

  /** Runs analyses one after the other, so a slow client answer cannot interleave two runs. */
  const enqueue = (task: () => Promise<void>): Promise<void> => {
    queue = queue
      .then(task)
      .catch((error: unknown) => connection.console.error(`RAP Lens analysis failed: ${String(error)}`));
    return queue;
  };

  /**
   * The open BDEFs that an edit of this document can change: the BDEF itself,
   * and every BDEF that asked for the document as a class, a projection view
   * or a base BDEF.
   */
  const affectedBy = (changed: string): string[] => {
    const identity = identifyDocument(changed);
    // Whatever the changed document can be, a BDEF is affected if its last analysis asked for it.
    const keys = LOOKUP_TYPES.flatMap((type) =>
      (identity?.names ?? [])
        .filter((name) => isSourceOf(identity, type, name))
        .map((name) => keyOf(type, name)),
    );
    const dependents = documents
      .all()
      .map((document) => document.uri)
      .filter(
        (uri) =>
          uri !== changed &&
          isBdef(uri) &&
          identifyDocument(uri)?.scope === identity?.scope &&
          // Not analyzed yet: its dependencies are unknown, so it may need the document.
          (!dependencies.has(uri) || keys.some((key) => dependencies.get(uri)?.has(key))),
      );
    return identity?.type === "BDEF" ? [changed, ...dependents] : dependents;
  };

  const schedule = (changed: string): void => {
    affectedBy(changed).forEach((uri) => pending.add(uri));
    clearTimeout(timer);
    timer = setTimeout(() => {
      const uris = [...pending];
      pending.clear();
      void enqueue(async () => {
        for (const uri of uris) {
          await analyzeBdef(uri);
        }
      });
    }, DEBOUNCE_MS);
  };

  connection.onInitialize(() => ({
    capabilities: { textDocumentSync: TextDocumentSyncKind.Incremental, hoverProvider: true },
    serverInfo: { name: "rap-lens", version },
  }));

  documents.onDidChangeContent(({ document }) => schedule(document.uri));

  documents.onDidClose(({ document }) => {
    if (isBdef(document.uri)) {
      analyses.delete(document.uri);
      fetched.delete(document.uri);
      dependencies.delete(document.uri);
      retract(document.uri);
    }
    // What used the closed document is analyzed again: handler classes, and projections of a closed BDEF.
    schedule(document.uri);
  });

  connection.onHover(({ textDocument, position }): Hover | null => {
    const graph = analyses.get(textDocument.uri)?.graph;
    for (const entity of graph?.entities ?? []) {
      const node = entity.nodes.find(
        (candidate) =>
          candidate.location.uri === textDocument.uri && containsPosition(candidate.location.range, position),
      );
      if (graph && node) {
        return {
          contents: { kind: "markdown", value: describeNode(graph, entity, node) },
          range: node.location.range,
        };
      }
    }
    return null;
  });

  connection.onRequest(FLOW_MAP, async ({ uri, refresh }: FlowMapParams): Promise<FlowMapResult | null> => {
    if (!isBdef(uri) || !documents.get(uri)) {
      return null;
    }
    // Analysis publishes diagnostics, and clients refresh the map on diagnostics:
    // only an explicit refresh or a first request may analyze again.
    if (refresh || !analyses.has(uri)) {
      fetched.delete(uri);
      await enqueue(() => analyzeBdef(uri));
    } else {
      await queue;
    }
    const analysis = analyses.get(uri);
    return analysis ? { graph: analysis.graph, findings: analysis.findings } : null;
  });

  documents.listen(connection);
  connection.listen();
}
