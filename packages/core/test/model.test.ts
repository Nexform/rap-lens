import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  analyze,
  identifyDocument,
  implementationClasses,
  isSourceOfClass,
  parseBdef,
  parsePool,
} from "../src/index";

const read = (name: string) => ({
  uri: name,
  text: readFileSync(new URL(`./fixtures/travel/${name}`, import.meta.url), "utf8"),
});
const bdef = read("z_r_rl_travel.bdef.asbdef");
const pool = read("z_bp_rl_travel.clas.locals_imp.abap");

describe("identifyDocument", () => {
  it("reads abapGit and ABAP file format names", () => {
    expect(identifyDocument("src/zr_travel.bdef.asbdef")).toEqual({
      type: "BDEF",
      names: ["zr_travel"],
      scope: "",
    });
    expect(identifyDocument("src/#dmo#r_travel_d.bdef.asbdef")?.names).toEqual(["/dmo/r_travel_d"]);
    expect(identifyDocument("adt://dest/pkg/(dmo)r_travel_d.bdef.abdl")?.names).toEqual(["/dmo/r_travel_d"]);
    expect(identifyDocument("C:\\repo\\src\\zbp_travel.clas.locals_imp.abap")).toEqual({
      type: "CLAS",
      names: ["zbp_travel"],
      scope: "",
    });
    expect(identifyDocument("src/zcl_x.clas.testclasses.abap")?.type).toBe("CLAS");
    expect(identifyDocument("README.md")).toBeUndefined();
  });

  it("reads ADT for Eclipse paths, also namespaced and double-encoded ones", () => {
    const uri = "semanticfs:/P01_100_user_en/.adt/wbobj2/bo/bdef/z_r_rl_travel/z_r_rl_travel.asbdef";
    expect(identifyDocument(uri)).toEqual({
      type: "BDEF",
      names: ["z_r_rl_travel"],
      scope: "semanticfs:/p01_100_user_en",
    });
    const cloud =
      "semanticfs:/TRL_EN/.adt/wbobj2/bo/bdef/%252fdmo%252fr_travel_d/%252fdmo%252fr_travel_d.apbdef";
    expect(identifyDocument(cloud)?.names).toEqual(["/dmo/r_travel_d"]);
    const include = identifyDocument(
      "semanticfs:/P01_100_user_en/.adt/classlib/classes/z_bp_rl_travel/includes/implementations.acinc",
    );
    expect(include?.type).toBe("ABAP");
    expect(isSourceOfClass(include, "Z_BP_RL_TRAVEL")).toBe(true);
    expect(isSourceOfClass(include, "z_bp_other")).toBe(false);
  });
});

describe("parsePool", () => {
  const parsed = parsePool(pool);

  it("reads handler declarations with their targets", () => {
    expect(parsed.handlers.map((handler) => [handler.method.text, handler.kind])).toEqual([
      ["get_global_authorizations", "authorization"],
      ["get_instance_authorizations", "authorization"],
      ["get_instance_features", "features"],
      ["accepttravel", "action"],
      ["rejecttravel", "action"],
      ["recalctotalprice", "action"],
      ["settravelid", "determination"],
      ["setstatusopen", "determination"],
      ["calculatetotalprice", "determination"],
      ["validatedates", "validation"],
      ["validatecurrency", "validation"],
    ]);
    expect(parsed.handlers[0]).toMatchObject({ scope: "global", entity: "Travel", className: "lhc_travel" });
    expect(parsed.handlers[6]?.targets).toEqual([
      { kind: "determination", entity: "Travel", name: "setTravelId" },
    ]);
    expect(parsed.handlers[6]?.method.range.start).toEqual({ line: 14, character: 12 });
  });

  it("links implementations and EML MODIFY statements, ignoring comments", () => {
    const recalc = parsed.handlers[5];
    expect(recalc?.implementation?.start.line).toBe(51);
    expect(recalc?.modifies).toMatchObject([{ entity: "Travel", fields: ["TotalPrice"], actions: [] }]);
    expect(parsed.handlers[8]?.modifies).toMatchObject([{ fields: [], actions: ["recalcTotalPrice"] }]);
    expect(parsed.handlers[9]?.modifies).toEqual([]);
  });

  it("reads chained declarations, prechecks, functions and saver methods", () => {
    const text = `CLASS ltc_x DEFINITION DEFERRED FOR TESTING.
CLASS lhc_x DEFINITION
  INHERITING FROM cl_abap_behavior_handler FINAL.
  PRIVATE SECTION.
    METHODS validatename FOR VALIDATE ON SAVE IMPORTING keys FOR /dmo/agency~/dmo/validatename.
    METHODS: precheck_update FOR PRECHECK IMPORTING entities FOR UPDATE Item,
      get_total FOR READ IMPORTING keys FOR FUNCTION Item~getTotal RESULT result,
      helper IMPORTING value TYPE i.
ENDCLASS.
CLASS lsc_x DEFINITION INHERITING FROM cl_abap_behavior_saver.
  PROTECTED SECTION.
    METHODS save_modified REDEFINITION.
ENDCLASS.`;
    const result = parsePool({ uri: "x", text });
    expect(result.handlers).toMatchObject([
      {
        className: "lhc_x",
        targets: [{ kind: "validation", entity: "/dmo/agency", name: "/dmo/validatename" }],
      },
      { kind: "precheck", entity: "Item", operations: ["update"] },
      { kind: "function", targets: [{ kind: "function", entity: "Item", name: "getTotal" }] },
    ]);
    expect(result.saverMethods).toMatchObject([{ className: "lsc_x", method: { text: "save_modified" } }]);
  });

  it("counts only classes that inherit from the RAP handler or saver class", () => {
    const text = `CLASS lcl_base DEFINITION INHERITING FROM cl_abap_behavior_handler ABSTRACT.
ENDCLASS.
CLASS lhc_x DEFINITION INHERITING FROM lcl_base.
  PRIVATE SECTION.
    METHODS check FOR VALIDATE ON SAVE IMPORTING keys FOR X~check.
ENDCLASS.
CLASS lcl_listener DEFINITION.
  PUBLIC SECTION.
    METHODS on_done FOR EVENT done OF cl_gui_alv_grid.
    METHODS save_modified REDEFINITION.
ENDCLASS.
CLASS ltc_x DEFINITION FOR TESTING.
  PRIVATE SECTION.
    METHODS first FOR TESTING.
ENDCLASS.`;
    const result = parsePool({ uri: "x", text });
    expect(result.behaviorClasses).toEqual(["lcl_base", "lhc_x"]);
    expect(result.handlers.map((handler) => handler.method.text)).toEqual(["check"]);
    expect(result.saverMethods).toEqual([]);
  });

  it("returns nothing for text that is not ABAP", () => {
    expect(parsePool({ uri: "x", text: "{ not abap ~~ ( " })).toEqual({
      behaviorClasses: [],
      handlers: [],
      saverMethods: [],
    });
  });
});

describe("analyze on the travel BO", () => {
  const { graph, findings, bo } = analyze(bdef, (name) => (name === "z_bp_rl_travel" ? [pool] : []));
  const entity = graph.entities[0];
  const node = (name: string) => entity?.nodes.find((candidate) => candidate.name === name);

  it("has no findings and a resolved pool", () => {
    expect(findings).toEqual([]);
    expect(implementationClasses(bo.document)).toEqual(["z_bp_rl_travel"]);
    expect(entity).toMatchObject({ name: "Z_R_RL_TRAVEL", alias: "Travel", poolState: "resolved" });
    expect(graph).toMatchObject({
      schemaVersion: 1,
      implementationType: "managed",
      draft: true,
      strict: true,
      supported: true,
    });
  });

  it("places nodes in lanes with triggers and handlers", () => {
    expect(node("setStatusOpen")).toMatchObject({
      kind: "determination",
      lane: "interaction",
      triggers: ["create"],
    });
    expect(node("setTravelId")).toMatchObject({ lane: "finalize", handlerState: "found" });
    expect(node("validateDates")).toMatchObject({
      lane: "checkBeforeSave",
      triggers: ["create", "field BeginDate", "field EndDate"],
      handler: { className: "lhc_travel", method: "validatedates" },
    });
    expect(node("Prepare")).toMatchObject({ kind: "prepare", lane: "prepare", handlerState: "none" });
    expect(node("acceptTravel")?.badges).toEqual(["features: instance"]);
    expect(node("create")).toMatchObject({ kind: "operation", handlerState: "none" });
  });

  it("links triggers, executions and detected writes", () => {
    const edge = (from: string, to: string) =>
      graph.edges.find((candidate) => candidate.from === node(from)?.id && candidate.to === node(to)?.id);
    expect(edge("create", "setStatusOpen")).toMatchObject({ kind: "triggers", label: "create" });
    expect(edge("Prepare", "validateCurrency")?.kind).toBe("executes");
    expect(edge("checkDates", "validateDates")?.kind).toBe("executes");
    expect(edge("calculateTotalPrice", "recalcTotalPrice")?.kind).toBe("executes");
    expect(edge("update", "setStatusOpen")).toBeUndefined();
  });

  it("lists guards and side effects", () => {
    expect(entity?.guards.map((guard) => guard.label)).toEqual([
      "global authorization",
      "instance authorization",
      "instance features",
    ]);
    expect(entity?.sideEffects).toMatchObject([
      { when: "field BookingFee", then: "refreshes field TotalPrice" },
      { when: "field BeginDate, field EndDate", then: "runs checkDates, refreshes messages" },
    ]);
  });

  it("marks handlers as unknown when the pool is not available", () => {
    const alone = analyze(bdef, () => []).graph.entities[0];
    expect(alone?.poolState).toBe("unresolved");
    expect(alone?.nodes.find((candidate) => candidate.name === "validateDates")?.handlerState).toBe(
      "unknown",
    );
  });
});

describe("analyze with parts of a behavior pool", () => {
  const bdef = {
    uri: "z_x.bdef.asbdef",
    text: `managed implementation in class zbp_x unique;
define behavior for Z_X alias X
{
  determination init on modify { create; }
  determine action run { determination ( always ) init; }
}`,
  };
  const tests = `CLASS ltc_x DEFINITION FOR TESTING.
  PRIVATE SECTION.
    METHODS first FOR TESTING.
ENDCLASS.`;

  it("does not take a test classes include for the handler classes", () => {
    const { graph, findings } = analyze(bdef, () => [{ uri: "zbp_x.clas.testclasses.abap", text: tests }]);
    expect(graph.entities[0]).toMatchObject({ poolState: "partial" });
    expect(graph.entities[0]?.nodes[0]).toMatchObject({ name: "init", handlerState: "unknown" });
    expect(findings).toEqual([]);
  });

  it("labels executions with the always flag", () => {
    expect(analyze(bdef, () => []).graph.edges).toMatchObject([
      { kind: "executes", label: "always executes" },
    ]);
  });
});

describe("analyze on detected writes", () => {
  it("links a determination to the determinations its handler triggers", () => {
    const source = `managed implementation in class zbp_x unique;
define behavior for Z_X alias X {
  update;
  determination calcNet on modify { field Quantity; }
  determination calcGross on modify { field NetAmount; }
  validation checkGross on save { field GrossAmount; update; }
}`;
    const handlers = `CLASS lhc_x DEFINITION INHERITING FROM cl_abap_behavior_handler.
  PRIVATE SECTION.
    METHODS calcnet FOR DETERMINE ON MODIFY IMPORTING keys FOR X~calcNet.
    METHODS calcgross FOR DETERMINE ON MODIFY IMPORTING keys FOR X~calcGross.
    METHODS checkgross FOR VALIDATE ON SAVE IMPORTING keys FOR X~checkGross.
ENDCLASS.
CLASS lhc_x IMPLEMENTATION.
  METHOD calcnet.
    MODIFY ENTITIES OF z_x IN LOCAL MODE ENTITY X UPDATE FIELDS ( NetAmount ) WITH VALUE #( ).
  ENDMETHOD.
  METHOD calcgross.
    MODIFY ENTITIES OF z_x IN LOCAL MODE ENTITY X UPDATE FIELDS ( GrossAmount ) WITH VALUE #( ).
  ENDMETHOD.
  METHOD checkgross.
  ENDMETHOD.
ENDCLASS.`;
    const { graph } = analyze({ uri: "z_x.bdef.asbdef", text: source }, () => [
      { uri: "zbp_x.clas.locals_imp.abap", text: handlers },
    ]);
    expect(
      graph.edges.filter((edge) => edge.kind === "writes").map((edge) => [edge.from, edge.to, edge.label]),
    ).toEqual([
      ["0:determination:calcnet", "0:determination:calcgross", "writes NetAmount"],
      ["0:determination:calcnet", "0:validation:checkgross", "update"],
      ["0:determination:calcgross", "0:validation:checkgross", "writes GrossAmount"],
    ]);
  });

  it("does not map projection BDEFs", () => {
    const { graph } = analyze(
      { uri: "z_c_x.bdef.asbdef", text: "projection;\ndefine behavior for Z_C_X { use create; }" },
      () => [],
    );
    expect(graph).toMatchObject({ supported: false, entities: [], edges: [] });
    expect(parseBdef("interface;").implementationType).toBe("interface");
    const extension = analyze(
      { uri: "z_x_ext.bdef.asbdef", text: "extension using interface z_i_x;\nextend behavior for X { }" },
      () => [],
    );
    expect(extension.graph).toMatchObject({ supported: false, implementationType: "extension" });
  });
});
