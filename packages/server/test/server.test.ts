import { readFileSync } from "node:fs";
import { PassThrough } from "node:stream";
import type { SourceFile } from "@rap-lens/core";
import { afterAll, describe, expect, it } from "vitest";
import {
  createConnection,
  createMessageConnection,
  StreamMessageReader,
  StreamMessageWriter,
  type PublishDiagnosticsParams,
} from "vscode-languageserver/node";
import {
  ANALYZED,
  FLOW_MAP,
  READ_OBJECT,
  type AnalyzedParams,
  type FlowMapResult,
  type ReadObjectParams,
} from "../src/protocol";
import { startServer } from "../src/server";

const fixture = (name: string) =>
  readFileSync(new URL(`../../core/test/fixtures/travel/${name}`, import.meta.url), "utf8");
const PROJECT = "semanticfs:/P01_100_user_en/.adt";
const BDEF_URI = `${PROJECT}/wbobj2/bo/bdef/z_r_rl_travel/z_r_rl_travel.asbdef`;
const POOL_URI = `${PROJECT}/classlib/classes/z_bp_rl_travel/includes/implementations.acinc`;

const toServer = new PassThrough();
const toClient = new PassThrough();
startServer(createConnection(new StreamMessageReader(toServer), new StreamMessageWriter(toClient)));
const client = createMessageConnection(new StreamMessageReader(toClient), new StreamMessageWriter(toServer));

const readRequests: ReadObjectParams[] = [];
/** What the client answers to `rapLens/readObject`; an empty list unless a test sets something else. */
let answer: (params: ReadObjectParams) => SourceFile[] | Promise<SourceFile[]> = () => [];
const waiting: { uri: string; resolve: (params: PublishDiagnosticsParams) => void }[] = [];
client.onRequest(READ_OBJECT, (params: ReadObjectParams) => {
  readRequests.push(params);
  return answer(params);
});
let publications = 0;
client.onNotification("textDocument/publishDiagnostics", (params: PublishDiagnosticsParams) => {
  publications++;
  const at = waiting.findIndex((entry) => entry.uri === params.uri);
  if (at >= 0) {
    waiting.splice(at, 1)[0]?.resolve(params);
  }
});
/** This client does not declare `rapLens/analyzed` in `initialize`, so this must stay empty. */
const analyzedUris: string[] = [];
client.onNotification(ANALYZED, ({ uri }: AnalyzedParams) => {
  analyzedUris.push(uri);
});
client.listen();

const diagnosticsFor = (uri: string) =>
  new Promise<PublishDiagnosticsParams>((resolve) => {
    waiting.push({ uri, resolve });
  });
const open = (uri: string, languageId: string, text: string) =>
  client.sendNotification("textDocument/didOpen", { textDocument: { uri, languageId, version: 1, text } });
const flowMap = () => client.sendRequest<FlowMapResult | null>(FLOW_MAP, { uri: BDEF_URI });
const stateOf = (result: FlowMapResult | null, name: string) =>
  result?.graph.entities[0]?.nodes.find((node) => node.name === name)?.handlerState;

afterAll(() => client.dispose());

describe("language server", () => {
  it("announces incremental sync and hover", async () => {
    const result = await client.sendRequest<{ capabilities: object; serverInfo: object }>("initialize", {
      processId: null,
      rootUri: null,
      capabilities: {},
    });
    expect(result.capabilities).toEqual({ textDocumentSync: 2, hoverProvider: true });
    expect(result.serverInfo).toMatchObject({ name: "rap-lens" });
  });

  it("analyzes a BDEF on open and asks the client for a pool that is not open", async () => {
    const published = diagnosticsFor(BDEF_URI);
    await open(BDEF_URI, "bdef", fixture("z_r_rl_travel.bdef.asbdef"));
    expect((await published).diagnostics).toEqual([]);
    expect(readRequests).toEqual([{ type: "CLAS", name: "z_bp_rl_travel", near: BDEF_URI }]);
    expect(stateOf(await flowMap(), "validateDates")).toBe("unknown");
  });

  it("links handlers once the pool include is open in the same project", async () => {
    const published = diagnosticsFor(BDEF_URI);
    await open(POOL_URI, "abap", fixture("z_bp_rl_travel.clas.locals_imp.abap"));
    await published;
    const result = await flowMap();
    expect(result?.graph.entities[0]?.poolState).toBe("resolved");
    expect(stateOf(result, "validateDates")).toBe("found");
    expect(
      result?.graph.entities[0]?.nodes.find((node) => node.name === "validateDates")?.handler?.location.uri,
    ).toBe(POOL_URI);
  });

  it("ignores a pool with the same name in another project", async () => {
    const other = "semanticfs:/Q01_100_user_en/.adt/wbobj2/bo/bdef/z_r_rl_travel/z_r_rl_travel.asbdef";
    const published = diagnosticsFor(other);
    await open(other, "bdef", fixture("z_r_rl_travel.bdef.asbdef"));
    await published;
    const result = await client.sendRequest<FlowMapResult | null>(FLOW_MAP, { uri: other });
    expect(result?.graph.entities[0]?.poolState).toBe("unresolved");
  });

  it("leaves a BDEF alone when a source changes that it does not use", async () => {
    const before = publications;
    await open(`${PROJECT}/classlib/classes/zcl_rl_unrelated/zcl_rl_unrelated.aclass`, "abap", "CLASS x.");
    await open(`${PROJECT}/programs/programs/z_rl_report/z_rl_report.asprog`, "abap", "REPORT z_rl_report.");
    // Longer than the debounce of the server: an analysis would have published by now.
    await new Promise((resolve) => setTimeout(resolve, 400));
    expect(publications).toBe(before);
  });

  it("publishes rule findings after an edit, in the BDEF and in the pool", async () => {
    const bdef = diagnosticsFor(BDEF_URI);
    await client.sendNotification("textDocument/didChange", {
      textDocument: { uri: BDEF_URI, version: 2 },
      contentChanges: [
        { text: fixture("z_r_rl_travel.bdef.asbdef").replace("    validation validateCurrency;\n", "") },
      ],
    });
    expect((await bdef).diagnostics).toMatchObject([
      { code: "RAP001", severity: 3, source: "rap-lens", range: { start: { line: 29, character: 13 } } },
    ]);

    const pool = diagnosticsFor(POOL_URI);
    await client.sendNotification("textDocument/didChange", {
      textDocument: { uri: POOL_URI, version: 2 },
      contentChanges: [
        {
          text: fixture("z_bp_rl_travel.clas.locals_imp.abap").replace(
            "  METHOD validatecurrency.\n",
            "  METHOD validatecurrency.\n    MODIFY ENTITIES OF z_r_rl_travel IN LOCAL MODE ENTITY Travel UPDATE FIELDS ( CurrencyCode ) WITH VALUE #( ).\n",
          ),
        },
      ],
    });
    expect((await pool).diagnostics).toMatchObject([{ code: "RAP003", severity: 1 }]);
    expect((await flowMap())?.findings.map((finding) => finding.ruleId)).toEqual(["RAP001", "RAP003"]);
  });

  it("explains an element on hover", async () => {
    const hover = await client.sendRequest<{ contents: { value: string } } | null>("textDocument/hover", {
      textDocument: { uri: BDEF_URI },
      position: { line: 25, character: 20 },
    });
    expect(hover?.contents.value).toContain("**determination** `setStatusOpen` of `Travel`");
    expect(hover?.contents.value).toContain("- Phase: Interaction phase");
    expect(hover?.contents.value).toContain("- Handler: `lhc_travel` method `setstatusopen`");
    expect(hover?.contents.value).toContain("- Run by: `create` (create)");
    expect(
      await client.sendRequest("textDocument/hover", {
        textDocument: { uri: BDEF_URI },
        position: { line: 0, character: 0 },
      }),
    ).toBeNull();
  });

  it("compares a projection with its base once the projection view is open, and follows the base", async () => {
    const projectionUri = `${PROJECT}/wbobj2/bo/bdef/z_c_rl_travel/z_c_rl_travel.asbdef`;
    const viewUri = `${PROJECT}/ddic/ddl/sources/z_c_rl_travel/z_c_rl_travel.asddls`;
    const map = async () =>
      (await client.sendRequest<FlowMapResult | null>(FLOW_MAP, { uri: projectionUri }))?.graph;
    const notExposed = async () =>
      (await map())?.entities[0]?.base?.notExposed.map((element) => element.label);

    let analyzed = diagnosticsFor(projectionUri);
    await open(projectionUri, "bdef", fixture("../projection/z_c_rl_travel.bdef.asbdef"));
    await analyzed;
    expect(readRequests.slice(-2)).toEqual(
      expect.arrayContaining([
        { type: "DDLS", name: "z_c_rl_travel", near: projectionUri },
        { type: "CLAS", name: "z_bp_c_rl_travel", near: projectionUri },
      ]),
    );
    expect((await map())?.projection).toEqual({ viewFound: false, baseFound: false });

    // The view names the base BDEF, which is open already.
    analyzed = diagnosticsFor(projectionUri);
    await open(viewUri, "abap", fixture("../projection/z_c_rl_travel.ddls.asddls"));
    await analyzed;
    expect((await map())?.projection).toEqual({ viewFound: true, base: "Z_R_RL_TRAVEL", baseFound: true });
    expect(await notExposed()).toEqual(["delete", "action rejectTravel"]);

    analyzed = diagnosticsFor(projectionUri);
    await client.sendNotification("textDocument/didChange", {
      textDocument: { uri: BDEF_URI, version: 3 },
      contentChanges: [{ text: fixture("z_r_rl_travel.bdef.asbdef").replace(/^.*rejectTravel.*$/m, "") }],
    });
    await analyzed;
    expect(await notExposed()).toEqual(["delete"]);
    await client.sendNotification("textDocument/didClose", { textDocument: { uri: projectionUri } });
  });

  describe("with a client that reads what is not open", () => {
    // A project of its own, so that nothing of the tests above is open here.
    const project = "semanticfs:/R01_100_user_en/.adt";
    const bdefUri = `${project}/wbobj2/bo/bdef/z_r_rl_travel/z_r_rl_travel.asbdef`;
    const mainUri = `${project}/classlib/classes/z_bp_rl_travel/z_bp_rl_travel.aclass`;
    const includeUri = `${project}/classlib/classes/z_bp_rl_travel/includes/implementations.acinc`;
    const readUri = "adt://R01_100_user_en/sap/bc/adt/oo/classes/z_bp_rl_travel/includes/implementations";
    const MAIN = [
      "CLASS z_bp_rl_travel DEFINITION PUBLIC ABSTRACT FINAL FOR BEHAVIOR OF z_r_rl_travel.",
      "ENDCLASS.",
      "CLASS z_bp_rl_travel IMPLEMENTATION.",
      "ENDCLASS.",
    ].join("\n");
    const read: SourceFile = { uri: readUri, text: fixture("z_bp_rl_travel.clas.locals_imp.abap") };
    const map = () => client.sendRequest<FlowMapResult | null>(FLOW_MAP, { uri: bdefUri });
    const handlerUri = (result: FlowMapResult | null) =>
      result?.graph.entities[0]?.nodes.find((node) => node.name === "validateDates")?.handler?.location.uri;
    const asked = () => readRequests.filter((request) => request.near === bdefUri).length;

    it("adds what the client reads to a class that is open in part", async () => {
      answer = ({ type }) => (type === "CLAS" ? [read] : []);
      await open(mainUri, "abap", MAIN);
      const published = diagnosticsFor(bdefUri);
      await open(bdefUri, "bdef", fixture("z_r_rl_travel.bdef.asbdef"));
      await published;
      expect(asked()).toBe(1);
      const result = await map();
      expect(result?.graph.entities[0]?.poolState).toBe("resolved");
      expect(handlerUri(result)).toBe(readUri);
    });

    it("asks again when an include opens, and takes the open one", async () => {
      // The client leaves out what is open.
      answer = () => [];
      const published = diagnosticsFor(bdefUri);
      await open(includeUri, "abap", fixture("z_bp_rl_travel.clas.locals_imp.abap"));
      await published;
      expect(asked()).toBe(2);
      const result = await map();
      expect(handlerUri(result)).toBe(includeUri);
      expect(JSON.stringify(result)).not.toContain(readUri);
    });

    it("asks again when the include closes", async () => {
      answer = ({ type }) => (type === "CLAS" ? [read] : []);
      const published = diagnosticsFor(bdefUri);
      await client.sendNotification("textDocument/didClose", { textDocument: { uri: includeUri } });
      await published;
      expect(asked()).toBe(3);
      expect(handlerUri(await map())).toBe(readUri);
    });

    it("ignores what the client sends under the URI of an open document", async () => {
      // A client that reads the files it opens answers with the open include itself. Taken next to the
      // open text, it would list every authorization and feature control handler of the entity twice.
      const text = fixture("z_bp_rl_travel.clas.locals_imp.abap");
      answer = ({ type }) => (type === "CLAS" ? [{ uri: includeUri, text }] : []);
      let published = diagnosticsFor(bdefUri);
      await open(includeUri, "abap", text);
      await published;
      expect(asked()).toBe(4);
      const result = await map();
      const labels = result?.graph.entities[0]?.entityHandlers.map((entry) => entry.label) ?? [];
      expect(labels.length).toBeGreaterThan(0);
      expect(labels).toEqual([...new Set(labels)]);
      expect(handlerUri(result)).toBe(includeUri);

      answer = ({ type }) => (type === "CLAS" ? [read] : []);
      published = diagnosticsFor(bdefUri);
      await client.sendNotification("textDocument/didClose", { textDocument: { uri: includeUri } });
      await published;
    });

    it("drops an answer that was given before a document opened", async () => {
      let release: (sources: SourceFile[]) => void = () => undefined;
      answer = () =>
        new Promise<SourceFile[]>((resolve) => {
          release = resolve;
        });
      const before = asked();
      const refreshed = client.sendRequest<FlowMapResult | null>(FLOW_MAP, { uri: bdefUri, refresh: true });
      await expect.poll(asked).toBe(before + 1);
      // The include opens while the client is still reading it.
      answer = () => [];
      await open(includeUri, "abap", fixture("z_bp_rl_travel.clas.locals_imp.abap"));
      const published = diagnosticsFor(bdefUri);
      release([read]);
      await refreshed;
      await published;
      const result = await map();
      expect(handlerUri(result)).toBe(includeUri);
      expect(JSON.stringify(result)).not.toContain(readUri);
      await client.sendNotification("textDocument/didClose", { textDocument: { uri: bdefUri } });
      answer = () => [];
    });
  });

  it("reads its way from an extension to what it extends", async () => {
    // A project of its own, so that nothing on the way is open.
    const uri = "semanticfs:/S01_100_user_en/.adt/wbobj2/bo/bdef/z_x_rl_travel/z_x_rl_travel.asbdef";
    const sources: Record<string, string> = {
      "CLAS:z_bp_x_rl_travel": "../extension/z_bp_x_rl_travel.clas.locals_imp.abap",
      "BDEF:z_i_rl_travel": "../interface/z_i_rl_travel.bdef.asbdef",
      "DDLS:z_i_rl_travel": "../interface/z_i_rl_travel.ddls.asddls",
      "BDEF:z_r_rl_travel": "z_r_rl_travel.bdef.asbdef",
    };
    answer = ({ type, name }) => {
      const path = sources[`${type}:${name.toLowerCase()}`];
      return path ? [{ uri: `adt://${type}/${name}`, text: fixture(path) }] : [];
    };
    const published = diagnosticsFor(uri);
    await open(uri, "bdef", fixture("../extension/z_x_rl_travel.bdef.asbdef"));
    await published;
    const result = await client.sendRequest<FlowMapResult | null>(FLOW_MAP, { uri });
    expect(result?.graph.extension).toEqual({ interface: "Z_I_RL_TRAVEL" });
    expect(result?.graph.entities[0]?.base?.name).toBe("Z_R_RL_TRAVEL");
    await client.sendNotification("textDocument/didClose", { textDocument: { uri } });
    answer = () => [];
  });

  it("clears diagnostics when the BDEF is closed and answers null for unknown documents", async () => {
    const pool = diagnosticsFor(POOL_URI);
    await client.sendNotification("textDocument/didClose", { textDocument: { uri: BDEF_URI } });
    expect((await pool).diagnostics).toEqual([]);
    expect(await flowMap()).toBeNull();
  });

  it("sends no rapLens/analyzed to a client that does not declare it", () => {
    // Every analysis above was answered before the last flow map, on the same stream.
    expect(analyzedUris).toEqual([]);
  });
});

describe("with a client that declares rapLens/analyzed", () => {
  const toOtherServer = new PassThrough();
  const toOtherClient = new PassThrough();
  startServer(
    createConnection(new StreamMessageReader(toOtherServer), new StreamMessageWriter(toOtherClient)),
  );
  const other = createMessageConnection(
    new StreamMessageReader(toOtherClient),
    new StreamMessageWriter(toOtherServer),
  );
  const events: string[] = [];
  other.onNotification("textDocument/publishDiagnostics", ({ uri }: PublishDiagnosticsParams) => {
    events.push(`diagnostics ${uri}`);
  });
  other.onNotification(ANALYZED, ({ uri }: AnalyzedParams) => {
    events.push(`analyzed ${uri}`);
  });
  other.listen();

  afterAll(() => other.dispose());

  it("tells the client when each analysis of a BDEF has ended, after its diagnostics", async () => {
    await other.sendRequest("initialize", {
      processId: null,
      rootUri: null,
      capabilities: { experimental: { rapLens: { analyzed: true } } },
    });
    const text = fixture("z_r_rl_travel.bdef.asbdef");
    await other.sendNotification("textDocument/didOpen", {
      textDocument: { uri: BDEF_URI, languageId: "bdef", version: 1, text },
    });
    const analysis = [`diagnostics ${BDEF_URI}`, `analyzed ${BDEF_URI}`];
    await expect.poll(() => events, { timeout: 5000 }).toEqual(analysis);

    await other.sendNotification("textDocument/didChange", {
      textDocument: { uri: BDEF_URI, version: 2 },
      contentChanges: [{ text: text.replace("    validation validateCurrency;\n", "") }],
    });
    await expect.poll(() => events, { timeout: 5000 }).toEqual([...analysis, ...analysis]);
  });
});
