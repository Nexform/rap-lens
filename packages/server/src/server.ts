import {
  analyze,
  containsPosition,
  identifyDocument,
  implementationClasses,
  isSourceOfClass,
  parseBdef,
  type Analysis,
  type Finding,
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
  type ReadObjectResult,
} from "./protocol";

const RULE_DOCS = "https://github.com/Nexform/rap-lens/blob/main/docs/rules";
const DEBOUNCE_MS = 200;
const READ_OBJECT_TIMEOUT_MS = 5000;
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
  /** Per BDEF: sources the client returned for classes that are not open. */
  const fetched = new Map<string, Map<string, SourceFile[]>>();
  /** Per target document: the diagnostics each BDEF contributed. */
  const published = new Map<string, Map<string, Diagnostic[]>>();
  const pending = new Set<string>();
  let clientReadsObjects = true;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let queue: Promise<void> = Promise.resolve();

  const isBdef = (uri: string): boolean => identifyDocument(uri)?.type === "BDEF";

  const openSources = (scope: string, className: string): SourceFile[] =>
    documents
      .all()
      .filter((document) => {
        const identity = identifyDocument(document.uri);
        return identity?.scope === scope && isSourceOfClass(identity, className);
      })
      .map((document) => ({ uri: document.uri, text: document.getText() }));

  const readObject = async (name: string, near: string): Promise<SourceFile[]> => {
    if (!clientReadsObjects) {
      return [];
    }
    const params: ReadObjectParams = { type: "CLAS", name, near };
    let timeout: ReturnType<typeof setTimeout> | undefined;
    try {
      const result = await Promise.race([
        connection.sendRequest<ReadObjectResult>(READ_OBJECT, params),
        new Promise<null>((resolve) => {
          timeout = setTimeout(() => resolve(null), READ_OBJECT_TIMEOUT_MS);
        }),
      ]);
      return Array.isArray(result)
        ? result.filter((source) => typeof source?.uri === "string" && typeof source?.text === "string")
        : [];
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
    for (const name of implementationClasses(parseBdef(document.getText()))) {
      if (openSources(scope, name).length === 0 && !cache.has(name)) {
        cache.set(name, await readObject(name, uri));
      }
    }
    const current = documents.get(uri);
    if (!current) {
      return;
    }
    const analysis = analyze({ uri, text: current.getText() }, (name) => {
      const open = openSources(scope, name);
      return open.length > 0 ? open : (cache.get(name) ?? []);
    });
    analyses.set(uri, analysis);
    publish(uri, analysis.findings);
  };

  /** Runs analyses one after the other, so a slow client answer cannot interleave two runs. */
  const enqueue = (task: () => Promise<void>): Promise<void> => {
    queue = queue
      .then(task)
      .catch((error: unknown) => connection.console.error(`RAP Lens analysis failed: ${String(error)}`));
    return queue;
  };

  /** The open BDEFs that an edit of this document can change: itself, or those implemented in the class. */
  const affectedBy = (changed: string): string[] => {
    const identity = identifyDocument(changed);
    if (identity?.type === "BDEF") {
      return [changed];
    }
    return documents
      .all()
      .filter((document) => {
        const bdef = identifyDocument(document.uri);
        return (
          bdef?.type === "BDEF" &&
          bdef.scope === identity?.scope &&
          implementationClasses(parseBdef(document.getText())).some((name) => isSourceOfClass(identity, name))
        );
      })
      .map((document) => document.uri);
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
      pending.delete(document.uri);
      retract(document.uri);
    } else {
      schedule(document.uri);
    }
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
