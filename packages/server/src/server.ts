import {
  analyze,
  containsPosition,
  identifyDocument,
  isSourceOf,
  type Analysis,
  type DocumentIdentity,
  type LookupType,
  type SourceFile,
} from "@rap-lens/core";
import {
  ErrorCodes,
  ResponseError,
  TextDocuments,
  TextDocumentSyncKind,
  type Connection,
  type Hover,
} from "vscode-languageserver";
import { TextDocument } from "vscode-languageserver-textdocument";
import { version } from "../package.json";
import { diagnosticsPublisher } from "./diagnostics";
import { describeNode } from "./hover";
import {
  ANALYZED,
  FLOW_MAP,
  READ_OBJECT,
  type AnalyzedParams,
  type ExperimentalCapabilities,
  type FlowMapParams,
  type FlowMapResult,
  type ReadObjectParams,
} from "./protocol";

const DEBOUNCE_MS = 200;
/** A client can read from a remote system, several objects one after the other. */
const READ_OBJECT_TIMEOUT_MS = 20000;
/**
 * An analysis can learn of further objects from the ones it reads: a
 * projection view names the base BDEF. The longest way is that of an
 * extension: its interface, the view of the interface, the BDEF behind it.
 */
const MAX_LOOKUP_ROUNDS = 4;
const LOOKUP_TYPES: readonly LookupType[] = ["CLAS", "DDLS", "BDEF"];
const keyOf = (type: LookupType, name: string): string => `${type}:${name.toLowerCase()}`;
const isSourceFile = (value: unknown): value is SourceFile =>
  typeof value === "object" &&
  value !== null &&
  typeof (value as Partial<SourceFile>).uri === "string" &&
  typeof (value as Partial<SourceFile>).text === "string";

/**
 * Wires core to a language server connection. All sources come from the
 * client: open documents through text synchronization, anything else through
 * `rapLens/readObject`. The server itself reads neither disk nor network.
 */
export function startServer(connection: Connection): void {
  const documents = new TextDocuments(TextDocument);
  const analyses = new Map<string, Analysis>();
  /** Per BDEF: what the client returned for the sources of an object that are not open, by type and name. */
  const fetched = new Map<string, Map<string, SourceFile[]>>();
  /** Per BDEF: every object its last analysis asked for, by type and name. */
  const dependencies = new Map<string, Set<string>>();
  const diagnostics = diagnosticsPublisher(
    (uri, list) => void connection.sendDiagnostics({ uri, diagnostics: list }),
  );
  const pending = new Set<string>();
  let clientReadsObjects = true;
  let clientTakesAnalyzed = false;
  /** Counts documents that open or close: an answer of the client is only good for the set it was given for. */
  let openings = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let queue: Promise<void> = Promise.resolve();

  const isBdef = (uri: string): boolean => identifyDocument(uri)?.type === "BDEF";

  /** Every object a document can be a source of, as keys. */
  const keysOf = (identity: DocumentIdentity | undefined): string[] =>
    LOOKUP_TYPES.flatMap((type) =>
      (identity?.names ?? [])
        .filter((name) => isSourceOf(identity, type, name))
        .map((name) => keyOf(type, name)),
    );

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
        if (!cache.has(key)) {
          missing.push([type, name]);
        }
        // An object can be open in part, such as one include of a class: the client adds the rest.
        // A source the client sends under the URI of an open document is that document: the open text wins.
        return [
          ...openSources(scope, type, name),
          ...(cache.get(key) ?? []).filter((source) => documents.get(source.uri) === undefined),
        ];
      });
      if (missing.length === 0 || round === MAX_LOOKUP_ROUNDS) {
        analyses.set(uri, analysis);
        dependencies.set(uri, used);
        diagnostics.publish(uri, analysis.findings);
        if (clientTakesAnalyzed) {
          const params: AnalyzedParams = { uri };
          void connection.sendNotification(ANALYZED, params);
        }
        return;
      }
      // Ask the client for what is not open, then analyze again with the answers.
      const asked = openings;
      const answers = await Promise.all(missing.map(([type, name]) => readObject(type, name, uri)));
      if (asked === openings) {
        missing.forEach(([type, name], index) => cache.set(keyOf(type, name), answers[index] ?? []));
      }
      // Otherwise a document opened or closed meanwhile and an answer may repeat or miss it: ask again.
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
    const keys = keysOf(identity);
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

  connection.onInitialize(({ capabilities }) => {
    // These come from another process: only an explicit `true` counts.
    const experimental = capabilities.experimental as ExperimentalCapabilities | null | undefined;
    clientTakesAnalyzed = experimental?.rapLens?.analyzed === true;
    return {
      capabilities: { textDocumentSync: TextDocumentSyncKind.Incremental, hoverProvider: true },
      serverInfo: { name: "rap-lens", version },
    };
  });

  /**
   * The client answers `rapLens/readObject` with the sources that are not
   * open. Once a document opens or closes, its answers for the objects that
   * the document can belong to are out of date.
   */
  const forgetAnswersFor = (uri: string): void => {
    openings++;
    const keys = keysOf(identifyDocument(uri));
    for (const cache of fetched.values()) {
      keys.forEach((key) => cache.delete(key));
    }
  };

  documents.onDidOpen(({ document }) => forgetAnswersFor(document.uri));

  documents.onDidChangeContent(({ document }) => schedule(document.uri));

  documents.onDidClose(({ document }) => {
    forgetAnswersFor(document.uri);
    if (isBdef(document.uri)) {
      analyses.delete(document.uri);
      fetched.delete(document.uri);
      dependencies.delete(document.uri);
      diagnostics.retract(document.uri);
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
    // Clients refresh the map when an analysis ends, on `rapLens/analyzed` or on the
    // diagnostics it publishes: only an explicit refresh or a first request may analyze again.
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
