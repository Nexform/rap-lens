import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { analyze, implementationClasses, parseBdef } from "../src/index";

const fixture = (path: string) => ({
  uri: path.split("/").at(-1) as string,
  text: readFileSync(new URL(`./fixtures/${path}`, import.meta.url), "utf8"),
});
const bdef = fixture("travel/z_r_rl_travel.bdef.asbdef");
const pool = fixture("travel/z_bp_rl_travel.clas.locals_imp.abap");

describe("analyze on the travel BO", () => {
  const { graph, findings, bo } = analyze(bdef, (type, name) =>
    type === "CLAS" && name === "z_bp_rl_travel" ? [pool] : [],
  );
  const entity = graph.entities[0];
  const node = (name: string) => entity?.nodes.find((candidate) => candidate.name === name);

  it("has no findings and a resolved pool", () => {
    expect(findings).toEqual([]);
    expect([...implementationClasses(bo.document).keys()]).toEqual(["z_bp_rl_travel"]);
    expect(entity).toMatchObject({ name: "Z_R_RL_TRAVEL", alias: "Travel", poolState: "resolved" });
    expect(graph).toMatchObject({
      schemaVersion: 2,
      implementationType: "managed",
      draft: true,
      strict: true,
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
    expect(node("acceptTravel")?.badges).toEqual([
      "features: instance",
      "authorization: update",
      "result [1] $self",
    ]);
    expect(node("checkDates")?.badges).toEqual(["authorization: update"]);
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
      implementationType: "projection",
      draft: true,
      projection: { viewFound: false, baseFound: false },
      edges: [],
    });
    const [travel] = graph.entities;
    expect(travel?.characteristics.map(({ text }) => text)).toEqual([
      "data definition Z_C_RL_TRAVEL",
      "use etag",
    ]);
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
      badges: ["as approve", "features: instance", "authorization: update", "result [1] $self"],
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

describe("analyze on an interface BDEF", () => {
  const released = fixture("interface/z_i_rl_travel.bdef.asbdef");
  const view = fixture("interface/z_i_rl_travel.ddls.asddls");

  it("maps it like a projection: what it exposes, and what it leaves out of its base", () => {
    const { graph, findings } = analyze(released, (type) => (type === "DDLS" ? [view] : [bdef]));
    expect(findings).toEqual([]);
    expect(graph).toMatchObject({
      implementationType: "interface",
      draft: true,
      projection: { viewFound: true, base: "Z_R_RL_TRAVEL", baseFound: true },
      edges: [],
    });
    const [travel] = graph.entities;
    expect(travel).toMatchObject({
      poolState: "none",
      base: { name: "Z_R_RL_TRAVEL", notExposed: [{ label: "action rejectTravel" }] },
    });
    expect(travel?.nodes.map((node) => [node.kind, node.name]).slice(2, 6)).toEqual([
      ["operation", "delete"],
      ["action", "acceptTravel"],
      ["determineAction", "checkDates"],
      ["draftAction", "Edit"],
    ]);
  });

  it("is the base of a projection that is built on it", () => {
    const projection = {
      uri: "z_c_x.bdef.asbdef",
      text: `projection;
use draft;
define behavior for Z_C_X alias X
{
  use create;
  use action confirm;
  use action Edit;
  use association _Item { create; with draft; }
}`,
    };
    const base = {
      uri: "z_i_x.bdef.asbdef",
      text: `interface;
use draft;
define behavior for Z_I_X alias X
{
  use create;
  use update;
  use action accept as confirm;
  use action reject as decline;
  use action Edit;
  use function getTotal;
  use event Released;
  use association _Item { create; with draft; }
  use association _Text { create; with draft; }
  use association _Parent { with draft; }
}`,
    };
    const text = "define root view entity Z_C_X as projection on Z_I_X { key Id }";
    const { graph } = analyze(projection, (type) =>
      type === "DDLS" ? [{ uri: "z_c_x.ddls.asddls", text }] : type === "BDEF" ? [base] : [],
    );
    const [entity] = graph.entities;
    expect(entity?.nodes).toMatchObject([
      { kind: "operation", name: "create", base: { uri: base.uri } },
      // The interface has given it this name.
      { kind: "action", name: "confirm", base: { uri: base.uri, range: { start: { line: 6 } } } },
      { kind: "draftAction", name: "Edit" },
      { kind: "association", name: "_Item", base: { uri: base.uri } },
    ]);
    expect(entity?.base?.notExposed.map(({ label }) => label)).toEqual([
      "update",
      "action decline",
      "function getTotal",
      "create by _Text",
    ]);
  });
});

describe("analyze on an extension BDEF", () => {
  const extension = fixture("extension/z_x_rl_travel.bdef.asbdef");
  const sources: Record<string, typeof extension> = {
    "CLAS:z_bp_x_rl_travel": fixture("extension/z_bp_x_rl_travel.clas.locals_imp.abap"),
    "BDEF:z_i_rl_travel": fixture("interface/z_i_rl_travel.bdef.asbdef"),
    "DDLS:z_i_rl_travel": fixture("interface/z_i_rl_travel.ddls.asddls"),
    "BDEF:z_r_rl_travel": bdef,
  };
  const all = Object.keys(sources);
  const extend = (...available: string[]) =>
    analyze(extension, (type, name) => {
      const source = sources[`${type}:${name}`];
      return source && available.includes(`${type}:${name}`) ? [source] : [];
    });

  it("maps what is added, linked to its handlers and to what is extended", () => {
    const { graph, findings } = extend(...all);
    expect(findings).toEqual([]);
    expect(graph).toMatchObject({
      implementationType: "extension",
      draft: true,
      extension: { interface: "Z_I_RL_TRAVEL" },
    });
    expect(graph.extension).not.toHaveProperty("missing");
    expect(graph).not.toHaveProperty("projection");
    const [travel, note] = graph.entities;
    expect(travel).toMatchObject({
      name: "Travel",
      extended: true,
      characteristics: [],
      base: { name: "Z_R_RL_TRAVEL", location: { uri: bdef.uri }, notExposed: [] },
    });
    expect(travel?.nodes.map((node) => [node.kind, node.name, node.handlerState])).toEqual([
      ["action", "zzRate", "found"],
      ["determination", "zzSetRegion", "found"],
      ["validation", "zzCheckRegion", "found"],
      ["event", "zzRated", "none"],
      ["event", "zzRatedNotification", "none"],
      ["association", "ZZ_Note", "none"],
      ["prepare", "Prepare", "none"],
    ]);
    // It adds to an element of the base, and says where that is.
    expect(travel?.nodes.at(-1)).toMatchObject({ badges: ["extend"], base: { uri: bdef.uri } });
    expect(note).toMatchObject({ name: "Z_R_RL_TRAVELNOTE", alias: "Note", extended: false });
    expect(note?.base).toBeUndefined();
    expect(note?.characteristics.map(({ text }) => text).slice(0, 2)).toEqual([
      "data definition Z_R_RL_TRAVELNOTE",
      "interface view Z_I_RL_TRAVELNOTE",
    ]);
  });

  it("follows EML and events that name the business object by its interface", () => {
    const { graph } = extend(...all);
    expect(graph.edges.map((edge) => [edge.from, edge.to, edge.label])).toEqual([
      ["0:prepare:prepare", "0:validation:zzcheckregion", "executes"],
      ["0:prepare:prepare", "1:validation:zzchecktext", "executes"],
      ["0:determination:zzsetregion", "0:validation:zzcheckregion", "writes ZZRegion"],
      ["0:action:zzrate", "0:determination:zzsetregion", "writes CurrencyCode"],
    ]);
    const [rated, notification] = graph.entities[0]?.nodes.filter((node) => node.kind === "event") ?? [];
    expect(rated?.raisedIn).toMatchObject([{ className: "lsc_travel", method: "save_modified" }]);
    // The framework raises it with zzRated, so no statement is expected.
    expect(notification?.badges).toEqual(["managed", "on zzRated", "parameter Z_A_RL_RATED"]);
    expect(notification).not.toHaveProperty("raisedIn");
  });

  it("names the first object that is missing on the way to what is extended", () => {
    const missing = (...available: string[]) => extend(...available).graph.extension?.missing;
    expect(missing()).toEqual({ type: "BDEF", name: "Z_I_RL_TRAVEL" });
    expect(missing("BDEF:z_i_rl_travel")).toEqual({ type: "DDLS", name: "Z_I_RL_TRAVEL" });
    expect(missing("BDEF:z_i_rl_travel", "DDLS:z_i_rl_travel")).toEqual({
      type: "BDEF",
      name: "Z_R_RL_TRAVEL",
    });
    // Prepare is extended, so there is a draft, whatever is known about the base.
    expect(extend().graph.draft).toBe(true);
  });

  it("maps an extension of a projection without a base, because its source does not name one", () => {
    const text = `extension for projection;
extend behavior for Travel { use action zzRate; use association ZZ_Note { create; with draft; } }
define behavior for Z_C_RL_TRAVELNOTE alias Note { use update; }`;
    const { graph, findings } = analyze({ uri: "z_x_c_rl_travel.bdef.asbdef", text }, () => []);
    expect(findings).toEqual([]);
    expect(graph.extension).toEqual({ of: "projection" });
    expect(graph.entities.map(({ nodes }) => nodes.map(({ kind, name }) => `${kind} ${name}`))).toEqual([
      ["action zzRate", "association ZZ_Note"],
      ["operation update"],
    ]);
  });
});

describe("analyze on entity characteristics and fields", () => {
  const { graph } = analyze(bdef, () => [pool]);
  const travel = graph.entities[0];
  const field = (name: string) => travel?.fields.find((candidate) => candidate.name === name);

  it("lists the data definition, then locking, ETags, authorization and tables in source order", () => {
    expect(travel?.characteristics.map(({ text }) => text)).toEqual([
      "data definition Z_R_RL_TRAVEL",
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
    expect(child.entities.map((entity) => entity.characteristics.slice(1).map(({ text }) => text))).toEqual([
      ["lock master"],
      ["lock dependent by _X", "authorization dependent by _X", "etag dependent by _X"],
      ["lock dependent"],
    ]);
    expect(graph.collaborativeDraft).toBe(false);
  });

  it("locates each characteristic at the name it refers to, or at its keywords", () => {
    const at = (text: string) =>
      travel?.characteristics.find((characteristic) => characteristic.text.startsWith(text))?.location;
    // The table name alone, so that the editor's own navigation can open the table from there.
    expect(at("persistent table")).toEqual({
      uri: bdef.uri,
      range: { start: { line: 5, character: 17 }, end: { line: 5, character: 28 } },
      object: { type: "TABL", name: "z_rl_travel" },
    });
    expect(at("draft table")).toEqual({
      uri: bdef.uri,
      range: { start: { line: 6, character: 12 }, end: { line: 6, character: 25 } },
      object: { type: "TABL", name: "z_rl_travel_d" },
    });
    expect(at("total etag")?.object).toBeUndefined();
    expect(at("total etag")?.range.start).toEqual({ line: 8, character: 11 });
    // No name: the keywords, and for the authorization master everything up to the closing parenthesis.
    expect(at("lock master")?.range).toEqual({
      start: { line: 7, character: 0 },
      end: { line: 7, character: 11 },
    });
    expect(at("authorization master")?.range).toEqual({
      start: { line: 9, character: 0 },
      end: { line: 9, character: 41 },
    });
  });

  it("names the objects behind the entity, its tables and its implementation class", () => {
    // A host that can open objects opens these; any other host shows where the BDEF names them.
    expect(travel?.characteristics[0]?.location).toEqual({
      uri: bdef.uri,
      range: travel?.location.range,
      object: { type: "DDLS", name: "Z_R_RL_TRAVEL" },
    });
    expect(travel?.implementationClassLocation).toMatchObject({
      uri: bdef.uri,
      range: { start: { line: 0, character: 32 } },
      object: { type: "CLAS", name: "z_bp_rl_travel" },
    });
    const perEntity = analyze(
      {
        uri: "z_x.bdef.asbdef",
        text: `managed;
define behavior for Z_X implementation in class zbp_x unique lock master { }
define behavior for Z_Y lock dependent by _X { }`,
      },
      () => [],
    ).graph;
    expect(perEntity.entities.map((entity) => entity.implementationClassLocation?.object?.name)).toEqual([
      "zbp_x",
      undefined,
    ]);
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

  it("names the strict mode and shows the authorization of an element as a badge", () => {
    const { graph } = analyze(
      {
        uri: "z_x.bdef.asbdef",
        text: `managed; strict ( 2 );
define behavior for Z_X alias X
{
  create ( authorization : update );
  action ( features : instance, authorization : none ) release;
}`,
      },
      () => [],
    );
    expect(graph).toMatchObject({ strict: true, strictMode: 2 });
    expect(graph.entities[0]?.nodes.map((node) => node.badges)).toEqual([
      ["authorization: update"],
      ["features: instance", "authorization: none"],
    ]);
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
});

describe("analyze on an abstract BDEF", () => {
  const structure = {
    uri: "z_d_rl_order.bdef.asbdef",
    text: `abstract;
strict ( 2 );
with hierarchy;

define behavior for Z_D_RL_ORDER alias Order with control
{
  field ( mandatory : execute ) CustomerID;
  field ( suppress ) Plant;
  association ( mandatory : execute ) _Item with hierarchy;
  association _Note;
}
define behavior for Z_D_RL_ORDERITEM with control { }
scalar entity Z_D_RL_ORDERNOTE field Text;`,
  };

  it("lists the nodes of the structure, their fields and associations, and no flow", () => {
    const { graph, findings } = analyze(structure, () => []);
    expect(findings).toEqual([]);
    expect(graph).toMatchObject({ implementationType: "abstract", strict: true, hierarchy: true, edges: [] });
    const [order, item, note] = graph.entities;
    expect(order).toMatchObject({
      alias: "Order",
      nodes: [],
      fields: [
        { name: "CustomerID", characteristics: ["mandatory: execute"] },
        { name: "Plant", characteristics: ["suppress"] },
      ],
      associations: [
        { name: "_Item", attributes: ["mandatory: execute"], location: { range: { start: { line: 8 } } } },
        { name: "_Note", attributes: [] },
      ],
    });
    expect(item).toMatchObject({ name: "Z_D_RL_ORDERITEM", associations: [] });
    expect([order, item, note].map((entity) => entity?.characteristics.map(({ text }) => text))).toEqual([
      ["data definition Z_D_RL_ORDER", "with control"],
      ["data definition Z_D_RL_ORDERITEM", "with control"],
      ["data definition Z_D_RL_ORDERNOTE", "scalar field Text"],
    ]);
  });

  it("maps an extension of an abstract BDEF as a structure too", () => {
    const text = "extension for abstract;\nextend behavior for Order { association ZZ_Text; }";
    const { graph } = analyze({ uri: "z_x_d_rl_order.bdef.asbdef", text }, () => []);
    expect(graph.entities).toMatchObject([{ extended: true, associations: [{ name: "ZZ_Text" }] }]);
  });

  it("does not list associations of other BDEFs as a structure", () => {
    const { graph } = analyze(bdef, () => [pool]);
    expect(graph.entities[0]).not.toHaveProperty("associations");
    expect(graph).not.toHaveProperty("hierarchy");
  });
});
