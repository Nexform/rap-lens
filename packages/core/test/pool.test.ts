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
      eventRaises: [],
    });
  });
});
