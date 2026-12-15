import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  analyze,
  identifyDocument,
  implementationClasses,
  isSourceOf,
  parseBdef,
  parsePool,
} from "../src/index";

const fixture = (path: string) => ({
  uri: path.split("/").at(-1) as string,
  text: readFileSync(new URL(`./fixtures/${path}`, import.meta.url), "utf8"),
});
const bdef = fixture("travel/z_r_rl_travel.bdef.asbdef");
const pool = fixture("travel/z_bp_rl_travel.clas.locals_imp.abap");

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
    expect(isSourceOf(include, "CLAS", "Z_BP_RL_TRAVEL")).toBe(true);
    expect(isSourceOf(include, "CLAS", "z_bp_other")).toBe(false);
  });

  it("tells data definitions, classes and BDEFs apart where the name of the file allows it", () => {
    const view = identifyDocument("src/#dmo#c_travel.ddls.asddls");
    expect(view).toEqual({ type: "DDLS", names: ["/dmo/c_travel"], scope: "" });
    expect(identifyDocument("src/zc_travel.ddls.acds")?.type).toBe("DDLS");
    expect(isSourceOf(view, "DDLS", "/DMO/C_Travel")).toBe(true);
    expect(isSourceOf(view, "CLAS", "/dmo/c_travel")).toBe(false);
    expect(isSourceOf(identifyDocument("src/zc_travel.bdef.asbdef"), "BDEF", "zc_travel")).toBe(true);
    expect(isSourceOf(identifyDocument("src/zc_travel.bdef.asbdef"), "DDLS", "zc_travel")).toBe(false);
    // In Eclipse the path of a data definition does not say what it is: its text decides.
    const adt = identifyDocument("semanticfs:/P/.adt/ddic/ddl/sources/zc_travel/zc_travel.asddls");
    expect([isSourceOf(adt, "DDLS", "zc_travel"), isSourceOf(adt, "CLAS", "zc_travel")]).toEqual([
      true,
      true,
    ]);
    expect(isSourceOf(adt, "BDEF", "zc_travel")).toBe(false);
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

describe("analyze on the travel BO", () => {
  const { graph, findings, bo } = analyze(bdef, (type, name) =>
    type === "CLAS" && name === "z_bp_rl_travel" ? [pool] : [],
  );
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
    expect(node("acceptTravel")?.badges).toEqual(["features: instance", "result [1] $self"]);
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
    expect(entity?.entityHandlers.map((handler) => handler.label)).toEqual([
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

describe("analyze on an unmanaged BO", () => {
  const invoice = fixture("unmanaged/z_r_rl_invoice.bdef.asbdef");
  const invoicePool = fixture("unmanaged/z_bp_rl_invoice.clas.locals_imp.abap");
  const { graph, findings } = analyze(invoice, () => [invoicePool]);
  const [header, item] = graph.entities;
  const handlerOf = (entity: typeof header, name: string) =>
    entity?.nodes.find((candidate) => candidate.name === name)?.handler?.method;

  it("links standard operations and creates by association to their handler methods", () => {
    expect(findings).toEqual([]);
    expect(header?.nodes.map((node) => [node.kind, node.name, node.handler?.method])).toEqual([
      ["operation", "create", "create"],
      ["operation", "update", "change"],
      ["operation", "delete", "change"],
      ["action", "post", "post"],
      ["association", "_Item", "cba_item"],
    ]);
    expect(header?.nodes.at(-1)).toMatchObject({ lane: "interaction", badges: ["features: instance"] });
    expect([handlerOf(item, "update"), handlerOf(item, "delete")]).toEqual(["update", "delete"]);
  });

  it("lists the handlers of an entity and the saver methods in the order of the save sequence", () => {
    expect(header?.entityHandlers.map((handler) => handler.label)).toEqual([
      "global authorization",
      "instance features",
      "precheck create",
      "early numbering _Item",
      "lock",
      "read",
      "read _Item",
    ]);
    expect(item?.entityHandlers.map((handler) => handler.label)).toEqual(["read"]);
    expect(header?.saverMethods.map((saver) => saver.method)).toEqual([
      "finalize",
      "check_before_save",
      "adjust_numbers",
      "save",
      "cleanup",
    ]);
    // Saver methods link to their implementation, not to the declaration.
    expect(header?.saverMethods[0]?.location.range.start.line).toBe(98);
  });

  it("reads numbering and the save option", () => {
    expect([header?.numbering, item?.numbering]).toEqual(["late", "early"]);
    expect(header?.save).toBe("managed");
    const withSave = (header: string, entity: string) =>
      analyze(
        { uri: "z_x.bdef.asbdef", text: `${header}\ndefine behavior for Z_X alias X ${entity} { create; }` },
        () => [],
      ).graph.entities[0]?.save;
    expect(withSave("managed;", "with additional save")).toBe("additional");
    expect(withSave("managed with unmanaged save with full data;", "persistent table zx")).toBe("unmanaged");
    expect(withSave("managed with additional save;", "with unmanaged save")).toBe("unmanaged");
  });
});

describe("analyze on a projection BDEF", () => {
  const projection = fixture("projection/z_c_rl_travel.bdef.asbdef");
  const view = fixture("projection/z_c_rl_travel.ddls.asddls");
  const augments = fixture("projection/z_bp_c_rl_travel.clas.locals_imp.abap");
  const sources: Record<string, (typeof view)[]> = {
    "DDLS:z_c_rl_travel": [view],
    "BDEF:z_r_rl_travel": [bdef],
    "CLAS:z_bp_c_rl_travel": [augments],
  };
  const project = (...available: string[]) =>
    analyze(projection, (type, name) => {
      const key = `${type}:${name}`;
      return available.includes(key) ? (sources[key] ?? []) : [];
    });

  it("maps what the projection exposes without any other source", () => {
    const { graph, findings } = project();
    expect(findings).toEqual([]);
    expect(graph).toMatchObject({
      supported: true,
      implementationType: "projection",
      draft: true,
      projection: { viewFound: false, baseFound: false },
      edges: [],
    });
    const [travel] = graph.entities;
    expect(travel?.characteristics).toEqual(["use etag"]);
    expect(travel?.base).toBeUndefined();
    expect(travel?.nodes.map((node) => [node.kind, node.name, node.lane, node.badges])).toEqual([
      ["operation", "create", "interaction", ["augment"]],
      ["operation", "update", "interaction", []],
      ["action", "acceptTravel", "interaction", ["as approve"]],
      // Without the base it cannot be known that this is a determine action.
      ["action", "checkDates", "interaction", []],
      ["draftAction", "Edit", "interaction", []],
      ["draftAction", "Activate", "interaction", []],
      ["draftAction", "Discard", "interaction", []],
      ["draftAction", "Resume", "interaction", []],
      ["prepare", "Prepare", "prepare", []],
    ]);
    expect(travel?.nodes[0]).toMatchObject({ handlerState: "unknown" });
    expect(travel?.fields).toMatchObject([{ name: "TotalPrice", characteristics: ["readonly"] }]);
  });

  it("names the base as soon as the projection view is available", () => {
    expect(project("DDLS:z_c_rl_travel").graph.projection).toEqual({
      viewFound: true,
      base: "Z_R_RL_TRAVEL",
      baseFound: false,
    });
  });

  it("links to the base BDEF, takes over its properties and lists what is not exposed", () => {
    const { graph } = project("DDLS:z_c_rl_travel", "BDEF:z_r_rl_travel", "CLAS:z_bp_c_rl_travel");
    const [travel] = graph.entities;
    const node = (name: string) => travel?.nodes.find((candidate) => candidate.name === name);
    expect(graph.projection).toMatchObject({ baseFound: true });
    expect(travel?.base).toMatchObject({
      name: "Z_R_RL_TRAVEL",
      location: { uri: bdef.uri, range: { start: { line: 4 } } },
      // The internal action recalcTotalPrice cannot be exposed and is not listed.
      notExposed: [{ label: "delete" }, { label: "action rejectTravel", location: { uri: bdef.uri } }],
    });
    expect(node("create")).toMatchObject({
      handlerState: "found",
      handler: { className: "lhc_travel", method: "augment_create" },
      base: { uri: bdef.uri },
    });
    expect(node("acceptTravel")).toMatchObject({
      kind: "action",
      badges: ["as approve", "features: instance", "result [1] $self"],
      base: { uri: bdef.uri, range: { start: { line: 20 } } },
    });
    expect(node("checkDates")?.kind).toBe("determineAction");
    expect(node("Activate")?.badges).toEqual(["optimized"]);
  });

  it("links a used event to the base and does not count unused events as left out", () => {
    const base = {
      uri: "z_r_x.bdef.asbdef",
      text: `managed with additional save;
define behavior for Z_R_X alias X
{
  create;
  internal update;
  event Released;
  event Archived;
}`,
    };
    const { graph } = analyze(
      {
        uri: "z_c_x.bdef.asbdef",
        text: "projection;\ndefine behavior for Z_C_X alias X { use create; use event Released; }",
      },
      (type) =>
        type === "DDLS"
          ? [
              {
                uri: "z_c_x.ddls.asddls",
                text: "define root view entity Z_C_X as projection on Z_R_X { key Id }",
              },
            ]
          : type === "BDEF"
            ? [base]
            : [],
    );
    expect(graph.entities[0]?.nodes).toMatchObject([
      { kind: "operation", name: "create" },
      { kind: "event", name: "Released", lane: "save", base: { uri: base.uri } },
    ]);
    expect(graph.entities[0]?.base?.notExposed).toEqual([]);
  });

  it("reads use statements for associations, functions and events", () => {
    const entity = parseBdef(`projection; define behavior for Z_C_X alias X {
  use association _Item { create ( augment ); with draft; }
  use association _Parent { with draft; }
  use function getTotal;
  use event Released;
  use delete ( precheck );
}`).entities[0];
    expect(entity?.elements).toMatchObject([
      { kind: "use", target: "association", name: { text: "_Item" }, create: true, augment: true },
      { kind: "use", target: "association", name: { text: "_Parent" }, create: false, augment: false },
      { kind: "use", target: "function", name: { text: "getTotal" } },
      { kind: "use", target: "event", name: { text: "Released" } },
      { kind: "use", target: "delete", precheck: true },
    ]);
  });
});

describe("analyze on entity characteristics and fields", () => {
  const { graph } = analyze(bdef, () => [pool]);
  const travel = graph.entities[0];
  const field = (name: string) => travel?.fields.find((candidate) => candidate.name === name);

  it("lists locking, ETags, authorization and tables in source order", () => {
    expect(travel?.characteristics).toEqual([
      "persistent table z_rl_travel",
      "draft table z_rl_travel_d",
      "lock master",
      "total etag LastChangedAt",
      "authorization master (global, instance)",
      "etag master LocalLastChangedAt",
    ]);
    const child = analyze(
      {
        uri: "z_x.bdef.asbdef",
        text: `managed; with collaborative draft;
define behavior for Z_X alias X lock master { }
define behavior for Z_X_ITEM alias Item
lock dependent by _X authorization dependent by _X etag dependent by _X
{ }
define behavior for Z_X_OLD lock dependent ( id = id ) { }`,
      },
      () => [],
    ).graph;
    expect(child).toMatchObject({ draft: true, collaborativeDraft: true });
    expect(child.entities.map((entity) => entity.characteristics)).toEqual([
      ["lock master"],
      ["lock dependent by _X", "authorization dependent by _X", "etag dependent by _X"],
      ["lock dependent"],
    ]);
    expect(graph.collaborativeDraft).toBe(false);
  });

  it("collects per field its characteristics, what it triggers and who writes it", () => {
    expect(travel?.fields.map((candidate) => candidate.name)).toEqual([
      "TravelUUID",
      "TravelID",
      "OverallStatus",
      "TotalPrice",
      "BeginDate",
      "EndDate",
      "CurrencyCode",
      "BookingFee",
    ]);
    expect(field("TravelUUID")).toMatchObject({
      characteristics: ["numbering: managed", "readonly"],
      location: { range: { start: { line: 16 } } },
      triggers: [],
      writtenBy: [],
    });
    expect(field("CurrencyCode")).toMatchObject({
      characteristics: ["mandatory"],
      triggers: ["0:determination:calculatetotalprice", "0:validation:validatecurrency"],
    });
    expect(field("OverallStatus")).toMatchObject({
      characteristics: ["readonly"],
      writtenBy: ["0:determination:setstatusopen", "0:action:accepttravel", "0:action:rejecttravel"],
    });
    // Only named by a trigger: there is no field statement to link to.
    expect(field("BookingFee")).toEqual({
      name: "BookingFee",
      characteristics: [],
      triggers: ["0:determination:calculatetotalprice"],
      writtenBy: [],
    });
  });

  it("shows parameter, result, repeatable and default functions of operations and actions", () => {
    const { graph: details } = analyze(
      {
        uri: "z_x.bdef.asbdef",
        text: `managed;
define behavior for Z_X alias X
{
  create { default function GetDefaultsForCreate; }
  association _Item { create { default function GetDefaultsForItem; } }
  static repeatable action massChange parameter Z_A_CHANGE result [0..*] $self;
  action copy parameter Z_A_COPY { default function GetDefaultsForCopy; }
}`,
      },
      () => [],
    );
    expect(details.entities[0]?.nodes.map((node) => [node.name, node.badges])).toEqual([
      ["create", ["default function GetDefaultsForCreate"]],
      ["_Item", ["default function GetDefaultsForItem"]],
      ["massChange", ["static", "repeatable", "parameter Z_A_CHANGE", "result [0..*] $self"]],
      ["copy", ["parameter Z_A_COPY", "default function GetDefaultsForCopy"]],
    ]);
  });
});

describe("analyze on business events", () => {
  const order = fixture("events/z_r_rl_order.bdef.asbdef");
  const locals = fixture("events/z_bp_rl_order.clas.locals_imp.abap");
  const global = fixture("events/z_bp_rl_order.clas.abap");
  const eventsOf = (sources: (typeof locals)[]) =>
    analyze(order, () => sources).graph.entities[0]?.nodes.filter((node) => node.kind === "event");

  it("puts events into the save step, with their parameter", () => {
    expect(eventsOf([])).toMatchObject([
      { name: "Released", lane: "save", badges: ["parameter Z_A_RL_ORDER_RELEASED"], handlerState: "none" },
      { name: "Cancelled", lane: "save", badges: [], raisedIn: [] },
      { name: "Archived", lane: "save", badges: [], raisedIn: [] },
    ]);
    expect(analyze(order, () => [locals, global]).findings).toEqual([]);
  });

  it("links every RAISE ENTITY EVENT statement, by entity name or alias and in any class of the pool", () => {
    const [released, cancelled, archived] = eventsOf([locals, global]) ?? [];
    expect(released?.raisedIn).toMatchObject([
      { className: "lsc_order", method: "save_modified", location: { range: { start: { line: 27 } } } },
      { className: "z_bp_rl_order", method: "raise_released", location: { uri: "z_bp_rl_order.clas.abap" } },
    ]);
    expect(cancelled?.raisedIn).toMatchObject([{ className: "lsc_order", method: "save_modified" }]);
    expect(archived?.raisedIn).toEqual([]);
  });

  it("reads managed events and ignores a RAISE ENTITY EVENT for another business object", () => {
    const { graph } = analyze(
      {
        uri: "z_x.bdef.asbdef",
        text: `managed implementation in class zbp_x unique;
define behavior for Z_X alias X
{
  managed event Changed parameter Z_A_CHANGED;
}`,
      },
      () => [
        {
          uri: "zbp_x.clas.locals_imp.abap",
          text: `CLASS lsc_x DEFINITION INHERITING FROM cl_abap_behavior_saver.
  PROTECTED SECTION.
    METHODS save_modified REDEFINITION.
ENDCLASS.
CLASS lsc_x IMPLEMENTATION.
  METHOD save_modified.
    RAISE ENTITY EVENT z_other~Changed FROM VALUE #( ).
  ENDMETHOD.
ENDCLASS.`,
        },
      ],
    );
    expect(graph.entities[0]?.nodes).toMatchObject([
      { kind: "event", name: "Changed", badges: ["managed", "parameter Z_A_CHANGED"], raisedIn: [] },
    ]);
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
      ["0:determination:calcnet", "0:validation:checkgross", "on update"],
      ["0:determination:calcgross", "0:validation:checkgross", "writes GrossAmount"],
    ]);
  });

  it("follows the entity, the operation and the BO of each EML MODIFY part", () => {
    const text = `managed implementation in class zbp_x unique;
define behavior for Z_X alias X
{
  update;
  action close;
  action purge;
  action copy;
  determination onStatus on modify { field Status; }
  validation onChange on save { update; }
  validation onDelete on save { delete; }
}
define behavior for Z_X_ITEM alias Item
{
  determination onQuantity on modify { field Quantity; }
}`;
    const handlers = `CLASS lhc_x DEFINITION INHERITING FROM cl_abap_behavior_handler.
  PRIVATE SECTION.
    METHODS close FOR MODIFY IMPORTING keys FOR ACTION X~close.
    METHODS purge FOR MODIFY IMPORTING keys FOR ACTION X~purge.
    METHODS copy FOR MODIFY IMPORTING keys FOR ACTION X~copy.
ENDCLASS.
CLASS lhc_x IMPLEMENTATION.
  METHOD close.
    MODIFY ENTITIES OF z_x IN LOCAL MODE
      ENTITY X UPDATE SET FIELDS WITH VALUE #( ( Status = 'C' ) )
      ENTITY Item UPDATE FIELDS ( Quantity ) WITH VALUE #( ( Quantity = 0 ) ).
  ENDMETHOD.
  METHOD purge.
    MODIFY ENTITIES OF z_x IN LOCAL MODE ENTITY X DELETE FROM CORRESPONDING #( keys ).
  ENDMETHOD.
  METHOD copy.
    MODIFY ENTITIES OF z_other ENTITY X UPDATE FIELDS ( Status ) WITH VALUE #( ( Status = 'N' ) ).
  ENDMETHOD.
ENDCLASS.`;
    const { graph } = analyze({ uri: "z_x.bdef.asbdef", text }, () => [
      { uri: "zbp_x.clas.locals_imp.abap", text: handlers },
    ]);
    expect(
      graph.edges.filter((edge) => edge.kind === "writes").map((edge) => [edge.from, edge.to, edge.label]),
    ).toEqual([
      // The fields of UPDATE SET FIELDS are not known, so only the update trigger is certain.
      ["0:action:close", "0:validation:onchange", "on update"],
      ["0:action:close", "1:determination:onquantity", "writes Quantity"],
      ["0:action:purge", "0:validation:ondelete", "on delete"],
      // "copy" changes another business object.
    ]);
  });

  it("does not map interface, extension and abstract BDEFs", () => {
    const { graph } = analyze(
      { uri: "z_i_x.bdef.asbdef", text: "interface;\ndefine behavior for Z_I_X { use create; }" },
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
