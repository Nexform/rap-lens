import { readFileSync } from "node:fs";
import { PassThrough } from "node:stream";
import { afterAll, describe, expect, it } from "vitest";
import {
  createConnection,
  createMessageConnection,
  StreamMessageReader,
  StreamMessageWriter,
  type PublishDiagnosticsParams,
} from "vscode-languageserver/node";
import { FLOW_MAP, READ_OBJECT, type FlowMapResult, type ReadObjectParams } from "../src/protocol";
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
const waiting: { uri: string; resolve: (params: PublishDiagnosticsParams) => void }[] = [];
client.onRequest(READ_OBJECT, (params: ReadObjectParams) => {
  readRequests.push(params);
  return [];
});
let publications = 0;
client.onNotification("textDocument/publishDiagnostics", (params: PublishDiagnosticsParams) => {
  publications++;
  const at = waiting.findIndex((entry) => entry.uri === params.uri);
  if (at >= 0) {
    waiting.splice(at, 1)[0]?.resolve(params);
  }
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
    expect((await pool).diagnostics).toMatchObject([{ code: "RAP003", severity: 2 }]);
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

  it("clears diagnostics when the BDEF is closed and answers null for unknown documents", async () => {
    const pool = diagnosticsFor(POOL_URI);
    await client.sendNotification("textDocument/didClose", { textDocument: { uri: BDEF_URI } });
    expect((await pool).diagnostics).toEqual([]);
    expect(await flowMap()).toBeNull();
  });
});
