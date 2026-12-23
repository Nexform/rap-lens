import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parsePool } from "../src/index";

const fixture = (path: string) => ({
  uri: path.split("/").at(-1) as string,
  text: readFileSync(new URL(`./fixtures/${path}`, import.meta.url), "utf8"),
});
const pool = fixture("travel/z_bp_rl_travel.clas.locals_imp.abap");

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

  it("reads the older declarations of feature control and authorization per instance", () => {
    const text = `CLASS lhc_x DEFINITION INHERITING FROM cl_abap_behavior_handler.
  PRIVATE SECTION.
    METHODS get_features FOR FEATURES IMPORTING keys REQUEST requested_features FOR X RESULT result.
    METHODS get_auth FOR AUTHORIZATION IMPORTING keys REQUEST requested_authorizations FOR X RESULT result.
ENDCLASS.`;
    expect(parsePool({ uri: "x", text }).handlers).toMatchObject([
      { kind: "features", scope: "instance", entity: "X" },
      { kind: "authorization", scope: "instance", entity: "X" },
    ]);
  });

  it("splits an EML MODIFY statement into its entities, with root, operations and fields", () => {
    const text = `CLASS lhc_x DEFINITION INHERITING FROM cl_abap_behavior_handler.
  PRIVATE SECTION.
    METHODS run FOR MODIFY IMPORTING keys FOR ACTION X~run.
ENDCLASS.
CLASS lhc_x IMPLEMENTATION.
  METHOD run.
    MODIFY ENTITIES OF z_x IN LOCAL MODE
      ENTITY X UPDATE FIELDS ( Status Total ) WITH VALUE #( ( %tky = keys[ 1 ]-%tky ) )
               EXECUTE recalc FROM CORRESPONDING #( keys )
      ENTITY Item UPDATE SET FIELDS WITH VALUE #( ( Quantity = 1 ) )
                  DELETE FROM VALUE #( ( %tky = keys[ 1 ]-%tky ) ).
    MODIFY ENTITY IN LOCAL MODE z_x CREATE FIELDS ( Status ) WITH VALUE #( ( Status = 'N' ) ).
    MODIFY ENTITIES OF z_x ENTITY X CREATE BY \\_Item FIELDS ( Quantity ) WITH VALUE #( ).
    MODIFY ENTITIES OPERATIONS operations.
  ENDMETHOD.
ENDCLASS.`;
    const [run] = parsePool({ uri: "x", text }).handlers;
    expect(run?.modifies).toMatchObject([
      { root: "z_x", entity: "X", operations: ["update"], fields: ["Status", "Total"], actions: ["recalc"] },
      { root: "z_x", entity: "Item", operations: ["update", "delete"], fields: [], actions: [] },
      { entity: "z_x", operations: ["create"], fields: [], actions: [] },
      { root: "z_x", entity: "X", operations: [], fields: [], actions: [] },
      { operations: [], fields: [], actions: [] },
    ]);
    expect(run?.modifies[2]).not.toHaveProperty("root");
    expect(run?.modifies[4]).not.toHaveProperty("entity");
    expect(run?.modifies.map((modify) => modify.access)).toEqual([
      "local",
      "local",
      "local",
      undefined,
      undefined,
    ]);
  });

  it("splits an EML READ statement into its entities, with association, fields and access", () => {
    const text = `CLASS lhc_x DEFINITION INHERITING FROM cl_abap_behavior_handler.
  PRIVATE SECTION.
    METHODS check FOR VALIDATE ON SAVE IMPORTING keys FOR X~check.
ENDCLASS.
CLASS lhc_x IMPLEMENTATION.
  METHOD check.
    READ ENTITIES OF z_x IN LOCAL MODE
      ENTITY X FIELDS ( Status Total ) WITH CORRESPONDING #( keys ) RESULT DATA(headers)
      ENTITY X BY \\_Item ALL FIELDS WITH CORRESPONDING #( keys ) RESULT DATA(items).
    READ ENTITIES OF z_y PRIVILEGED ENTITY Y FROM VALUE #( ( id = 1 ) ) RESULT DATA(others).
    READ ENTITY z_x FIELDS ( Status ) WITH CORRESPONDING #( keys ) RESULT DATA(rows).
    READ TABLE rows INTO DATA(row) INDEX 1.
  ENDMETHOD.
ENDCLASS.`;
    const [check] = parsePool({ uri: "x", text }).handlers;
    expect(check?.reads).toMatchObject([
      { root: "z_x", entity: "X", access: "local", fields: ["Status", "Total"] },
      { root: "z_x", entity: "X", access: "local", association: "_Item", fields: [] },
      { root: "z_y", entity: "Y", access: "privileged", fields: [] },
      { entity: "z_x", fields: ["Status"] },
    ]);
    expect(check?.reads[0]).not.toHaveProperty("association");
    expect(check?.reads[3]).not.toHaveProperty("access");
    expect(check?.modifies).toEqual([]);
  });

  it("keeps the statements of every method of the handler and saver classes", () => {
    const text = `CLASS lhc_x DEFINITION INHERITING FROM cl_abap_behavior_handler.
  PRIVATE SECTION.
    METHODS run FOR MODIFY IMPORTING keys FOR ACTION X~run.
    METHODS helper IMPORTING text TYPE string.
ENDCLASS.
CLASS lhc_x IMPLEMENTATION.
  METHOD run.
    " COMMIT WORK in a comment
    DATA(a) = 'COMMIT WORK'.
    DATA(b) = |ROLLBACK { a }|.
    helper( b ).
  ENDMETHOD.
  METHOD helper.
    CLEAR me->last.
  ENDMETHOD.
ENDCLASS.
CLASS lsc_x DEFINITION INHERITING FROM cl_abap_behavior_saver.
  PROTECTED SECTION.
    METHODS save_modified REDEFINITION.
ENDCLASS.
CLASS lsc_x IMPLEMENTATION.
  METHOD save_modified.
    INSERT z_x FROM TABLE @rows.
  ENDMETHOD.
ENDCLASS.
CLASS lcl_other DEFINITION.
  PUBLIC SECTION.
    METHODS help.
ENDCLASS.
CLASS lcl_other IMPLEMENTATION.
  METHOD help.
    CLEAR me->last.
  ENDMETHOD.
ENDCLASS.`;
    const result = parsePool({ uri: "x", text });
    const [run] = result.handlers;
    expect(run?.body.map((statement) => statement.text)).toEqual([
      "DATA(a) = 'COMMIT WORK'.",
      "DATA(b) = |ROLLBACK { a }|.",
      "helper( b ).",
    ]);
    expect(run?.body.map((statement) => statement.code).join()).not.toMatch(/COMMIT|ROLLBACK/);
    expect(run?.body[2]?.range.start).toEqual({ line: 10, character: 4 });
    expect(result.helperMethods).toMatchObject([
      { className: "lhc_x", method: { text: "helper" }, body: [{ text: "CLEAR me->last." }] },
    ]);
    expect(result.saverMethods).toMatchObject([
      { className: "lsc_x", method: { text: "save_modified" }, body: [{ inLoop: false }] },
    ]);
  });

  it("knows which statements stand inside a LOOP AT or a SELECT loop", () => {
    const text = `CLASS lhc_x DEFINITION INHERITING FROM cl_abap_behavior_handler.
  PRIVATE SECTION.
    METHODS run FOR MODIFY IMPORTING keys FOR ACTION X~run.
    METHODS other FOR MODIFY IMPORTING keys FOR ACTION X~other.
ENDCLASS.
CLASS lhc_x IMPLEMENTATION.
  METHOD run.
    a = 0.
    LOOP AT keys INTO DATA(key).
      a = 1.
      SELECT id FROM z_x INTO @DATA(id).
        a = 2.
      ENDSELECT.
      SELECT id FROM z_x INTO TABLE @DATA(ids).
      a = 1.
    ENDLOOP.
    a = 0.
  ENDMETHOD.
  METHOD other.
    a = 0.
  ENDMETHOD.
ENDCLASS.`;
    const assignments = parsePool({ uri: "x", text })
      .handlers.flatMap((handler) => handler.body)
      .filter((statement) => statement.code.startsWith("a ="));
    expect(assignments.map((statement) => [statement.code, statement.inLoop])).toEqual([
      ["a = 0.", false],
      ["a = 1.", true],
      ["a = 2.", true],
      ["a = 1.", true],
      ["a = 0.", false],
      ["a = 0.", false],
    ]);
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

  it("parses an unchanged include once", () => {
    const first = parsePool(pool);
    expect(parsePool({ ...pool })).toBe(first);
    const edited = parsePool({
      uri: pool.uri,
      text: pool.text.replace("METHOD settravelid.", "METHOD other."),
    });
    expect(edited).not.toBe(first);
    expect(edited.handlers[6]?.implementation).toBeUndefined();
    expect(parsePool(pool).handlers[6]?.implementation).toBeDefined();
  });

  it("returns nothing for text that is not ABAP", () => {
    expect(parsePool({ uri: "x", text: "{ not abap ~~ ( " })).toEqual({
      behaviorClasses: [],
      handlers: [],
      saverMethods: [],
      helperMethods: [],
      eventRaises: [],
    });
  });
});
