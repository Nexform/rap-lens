import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseBdef } from "../src/index";
import type { Element, Entity } from "../src/index";

const travel = readFileSync(new URL("./fixtures/travel/z_r_rl_travel.bdef.asbdef", import.meta.url), "utf8");

function pick<K extends Element["kind"]>(entity: Entity, kind: K): Extract<Element, { kind: K }>[] {
  return entity.elements.filter((element): element is Extract<Element, { kind: K }> => element.kind === kind);
}

function only(source: string): Entity {
  const document = parseBdef(source);
  expect(document.entities).toHaveLength(1);
  return document.entities[0] as Entity;
}

describe("parseBdef on a complete BDEF", () => {
  const document = parseBdef(travel);
  const entity = document.entities[0] as Entity;

  it("reads the header", () => {
    expect(document.issues).toEqual([]);
    expect(document.implementationType).toBe("managed");
    expect(document.implementationClass?.text).toBe("z_bp_rl_travel");
    expect(document.strict).toBe(true);
    expect(document.draft).toBe(true);
  });

  it("reads the entity header", () => {
    expect(entity.name.text).toBe("Z_R_RL_TRAVEL");
    expect(entity.alias?.text).toBe("Travel");
    expect(entity.persistentTable?.text).toBe("z_rl_travel");
    expect(entity.draftTable?.text).toBe("z_rl_travel_d");
    expect(entity.authorizationMaster).toEqual(["global", "instance"]);
    expect(entity.name.range).toEqual({ start: { line: 4, character: 20 }, end: { line: 4, character: 33 } });
  });

  it("reads operations, fields and actions", () => {
    expect(pick(entity, "operation").map((operation) => operation.operation)).toEqual([
      "create",
      "update",
      "delete",
    ]);
    expect(pick(entity, "field")[0]).toMatchObject({ attributes: ["numbering: managed", "readonly"] });
    const actions = pick(entity, "action");
    expect(actions.map((action) => action.name.text)).toEqual([
      "acceptTravel",
      "rejectTravel",
      "recalcTotalPrice",
    ]);
    expect(actions[0]).toMatchObject({ features: "instance", internal: false, result: "[ 1 ] $self" });
    expect(actions[2]).toMatchObject({ internal: true });
  });

  it("reads determinations and validations with triggers and positions", () => {
    const determinations = pick(entity, "determination");
    expect(determinations.map((determination) => [determination.name.text, determination.timing])).toEqual([
      ["setTravelId", "save"],
      ["setStatusOpen", "modify"],
      ["calculateTotalPrice", "modify"],
    ]);
    expect(determinations[2]?.triggers.create).toBe(true);
    expect(determinations[2]?.triggers.fields.map((field) => field.text)).toEqual([
      "BookingFee",
      "CurrencyCode",
    ]);
    expect(determinations[0]?.name.range.start).toEqual({ line: 24, character: 16 });
    expect(pick(entity, "validation").map((validation) => validation.name.text)).toEqual([
      "validateDates",
      "validateCurrency",
    ]);
  });

  it("reads determine actions, draft actions and Prepare", () => {
    expect(pick(entity, "determineAction")[0]).toMatchObject({
      name: { text: "checkDates" },
      internal: false,
      executes: [{ kind: "validation", name: { text: "validateDates" }, always: false }],
    });
    expect(pick(entity, "draftAction").map((action) => [action.name.text, action.optimized])).toEqual([
      ["Edit", false],
      ["Activate", true],
      ["Discard", false],
      ["Resume", false],
    ]);
    expect(pick(entity, "prepare")[0]?.executes.map((ref) => ref.name.text)).toEqual([
      "validateDates",
      "validateCurrency",
    ]);
  });

  it("reads side effects", () => {
    expect(pick(entity, "sideEffects")[0]?.effects).toMatchObject([
      { sources: [{ kind: "field", name: "BookingFee" }], targets: [{ kind: "field", name: "TotalPrice" }] },
      {
        determineAction: { text: "checkDates" },
        sources: [
          { kind: "field", name: "BeginDate" },
          { kind: "field", name: "EndDate" },
        ],
        targets: [{ kind: "messages" }],
      },
    ]);
  });

  it("keeps statements it does not model", () => {
    expect(pick(entity, "unknown").map((element) => element.keyword)).toEqual(["mapping"]);
  });
});

describe("parseBdef on special syntax", () => {
  it("ignores an implementation class that is only named in a comment", () => {
    const document = parseBdef(
      "implementation abstract ; // implementation in class bp_x unique;\ndefine behavior for I_X alias X { create; }",
    );
    expect(document.implementationType).toBe("abstract");
    expect(document.implementationClass).toBeUndefined();
    expect(document.comments).toHaveLength(1);
  });

  it("reads namespaces, child references and per-entity classes", () => {
    const document = parseBdef(`managed; with draft;
define behavior for /DMO/R_Travel_D alias Travel implementation in class /dmo/bp_travel_d unique
{
  draft determine action Prepare { validation validateDates; validation Booking~validateStatus; validation Booking ~ validateDate; }
}
define behavior for /DMO/R_Booking_D alias Booking implementation in class /dmo/bp_booking_d unique
{
  validation validateStatus on save { create; field BookingStatus; }
}`);
    expect(document.implementationClass).toBeUndefined();
    expect(document.entities.map((entity) => entity.implementationClass?.text)).toEqual([
      "/dmo/bp_travel_d",
      "/dmo/bp_booking_d",
    ]);
    const prepare = pick(document.entities[0] as Entity, "prepare")[0];
    expect(prepare?.executes[0]?.entity).toBeUndefined();
    expect(prepare?.executes[1]).toMatchObject({ entity: "Booking", name: { text: "validateStatus" } });
    expect(prepare?.executes[2]).toMatchObject({ entity: "Booking", name: { text: "validateDate" } });
  });

  it("reads the always flag and internal determine actions", () => {
    const entity = only(`managed; with draft;
define behavior for Z_R_X alias X
{
  internal determine action recalculate { determination ( always ) setTotal; validation Item ~ checkItem; }
  draft determine action Prepare { validation (always) checkHeader; validation ( always ) Item~checkItem; }
}`);
    expect(pick(entity, "determineAction")).toMatchObject([
      {
        name: { text: "recalculate" },
        internal: true,
        executes: [
          { kind: "determination", name: { text: "setTotal" }, always: true },
          { kind: "validation", entity: "Item", name: { text: "checkItem" }, always: false },
        ],
      },
    ]);
    expect(pick(entity, "prepare")[0]?.executes).toMatchObject([
      { name: { text: "checkHeader" }, always: true },
      { entity: "Item", name: { text: "checkItem" }, always: true },
    ]);
  });

  it("tells extensions from interface behavior definitions", () => {
    const header = (source: string) => parseBdef(source).implementationType;
    expect(header("extension using interface z_i_x implementation in class zbp_x_ext unique;")).toBe(
      "extension",
    );
    expect(header("extension for projection;")).toBe("extension");
    expect(header("interface;")).toBe("interface");
    expect(header("managed with additional save implementation in class zbp_x unique;")).toBe("managed");
  });

  it("reads what an extension extends, and what it adds", () => {
    const { implementationType, implementationClass, extension, entities, issues } = parseBdef(
      `extension using interface /DMO/I_X implementation in class zbp_x_ext unique;
extend behavior for /DMO/X
{
  extend draft determine action Prepare { validation Text~check; }
  extend mapping for /dmo/x corresponding { ZZField = zz_field; }
  extend draft action Activate with additional implementation;
  validation check on save { create; }
}
define behavior for /DMO/R_X_TEXT alias Text using /DMO/I_X_TEXT
persistent table /dmo/x_text
{
  update;
}`,
    );
    expect(issues).toEqual([]);
    expect(implementationType).toBe("extension");
    expect(implementationClass?.text).toBe("zbp_x_ext");
    expect(extension).toMatchObject({ interface: { text: "/DMO/I_X" } });
    expect(entities.map((entity) => [entity.name.text, entity.extends])).toEqual([
      ["/DMO/X", true],
      ["/DMO/R_X_TEXT", false],
    ]);
    expect(entities[0]?.elements.map((element) => [element.kind, element.extend ?? false])).toEqual([
      ["prepare", true],
      ["unknown", true],
      ["draftAction", true],
      ["validation", false],
    ]);
    expect(entities[1]?.characteristics).toMatchObject([
      { text: "interface view /DMO/I_X_TEXT", object: { type: "DDLS", name: "/DMO/I_X_TEXT" } },
      { text: "persistent table /dmo/x_text", object: { type: "TABL", name: "/dmo/x_text" } },
    ]);
  });

  it("reads extensions of projections, of abstract BDEFs, and without an interface", () => {
    const extensionOf = (header: string) => parseBdef(`${header} extend behavior for X { }`).extension;
    expect(extensionOf("extension for projection;")).toEqual({ of: "projection" });
    expect(extensionOf("extension for abstract;")).toEqual({ of: "abstract" });
    expect(extensionOf("extension implementation in class zbp_x unique;")).toEqual({});
    expect(parseBdef("managed;").extension).toBeUndefined();
  });

  it("reads the structure that an abstract BDEF describes", () => {
    const { hierarchy, entities, issues } = parseBdef(`abstract;
with hierarchy;
define behavior for Z_D_X alias X with control
{
  association ( mandatory : execute ) _Child with hierarchy;
  association _Text;
  field ( mandatory : execute ) Id;
}
scalar entity Z_D_TEXT field Text;`);
    expect(issues).toEqual([]);
    expect(hierarchy).toBe(true);
    expect(
      entities.map((entity) => [entity.name.text, entity.characteristics.map(({ text }) => text)]),
    ).toEqual([
      ["Z_D_X", ["with control"]],
      ["Z_D_TEXT", ["scalar field Text"]],
    ]);
    expect(entities[0]?.elements).toMatchObject([
      { kind: "association", name: { text: "_Child" }, attributes: ["mandatory: execute"], create: false },
      { kind: "association", name: { text: "_Text" }, attributes: [] },
      { kind: "field", attributes: ["mandatory: execute"] },
    ]);
  });

  it("recovers at the next entity of an extension", () => {
    const { entities } = parseBdef(
      "extension; extend behavior for A { validation v on save { create; extend behavior for B { update; }",
    );
    expect(entities.map((entity) => [entity.name.text, entity.elements.length])).toEqual([
      ["A", 1],
      ["B", 1],
    ]);
  });

  it("reads business events", () => {
    const entity = only(`managed; define behavior for Z_X {
  event Created parameter Z_A_CREATED;
  event Deleted;
  managed event Changed parameter Z_A_CHANGED;
}`);
    expect(pick(entity, "event")).toMatchObject([
      { name: { text: "Created" }, managed: false, parameter: { text: "Z_A_CREATED" } },
      { name: { text: "Deleted" }, managed: false },
      { name: { text: "Changed" }, managed: true, parameter: { text: "Z_A_CHANGED" } },
    ]);
    expect(pick(entity, "unknown")).toEqual([]);
  });

  it("flattens implementation groups", () => {
    const entity = only(`managed; define behavior for Z_X {
  group checks implementation in class zbp_x_checks unique { validation v1 on save { create; } }
}`);
    expect(pick(entity, "validation")[0]?.group).toMatchObject({
      name: { text: "checks" },
      implementationClass: { text: "zbp_x_checks" },
    });
  });

  it("reads the strict mode and the authorization of operations, actions and creates by association", () => {
    const source = (strict: string) => `managed; ${strict}
define behavior for Z_X {
  create ( features : instance, authorization : update );
  delete;
  action ( authorization : none ) release;
  association _Item { create ( authorization : update ); }
}`;
    const document = parseBdef(source("strict ( 2 );"));
    expect(document).toMatchObject({ strict: true, strictMode: 2 });
    expect(parseBdef(source("strict;"))).toMatchObject({ strict: true });
    expect(parseBdef(source("strict;"))).not.toHaveProperty("strictMode");
    expect(parseBdef(source(""))).toMatchObject({ strict: false });
    const entity = document.entities[0] as Entity;
    const [create, remove] = pick(entity, "operation");
    expect(create).toMatchObject({ features: "instance", authorization: "update" });
    expect(remove).not.toHaveProperty("authorization");
    expect(pick(entity, "action")[0]).toMatchObject({ authorization: "none" });
    expect(pick(entity, "association")[0]).toMatchObject({ create: true, authorization: "update" });
  });

  it("reads static factory actions, functions, prechecks and associations", () => {
    const entity = only(`managed; define behavior for Z_X {
  create ( precheck, features : global );
  static factory action ( precheck ) copy parameter Z_A_COPY [1];
  function getTotal result [1] Z_A_TOTAL;
  association _Item { create ( features : instance ); with draft; }
  association _Note { internal create; }
  association _Parent { with draft; }
}`);
    expect(pick(entity, "operation")[0]).toMatchObject({ precheck: true, features: "global" });
    const [copy, getTotal] = pick(entity, "action");
    expect(copy).toMatchObject({
      static: true,
      factory: true,
      precheck: true,
      parameter: { text: "Z_A_COPY" },
    });
    expect(getTotal).toMatchObject({ flavor: "function", result: "[ 1 ] Z_A_TOTAL" });
    expect(pick(entity, "association")[0]).toMatchObject({
      create: true,
      internal: false,
      features: "instance",
      withDraft: true,
    });
    expect(
      pick(entity, "association").map((association) => [association.create, association.internal]),
    ).toEqual([
      [true, false],
      [true, true],
      [false, false],
    ]);
  });
});

describe("parseBdef on broken input", () => {
  it("never throws and returns no entities for empty or random text", () => {
    for (const source of [
      "",
      "   \n",
      "}}}{;;(",
      "define behavior for",
      "'unterminated",
      "/* open comment",
    ]) {
      expect(parseBdef(source).entities).toEqual([]);
    }
  });

  it("keeps earlier elements when the file ends inside a block", () => {
    const entity = only(
      "managed;\ndefine behavior for Z_X alias X {\n  create;\n  validation v1 on save { create; field A",
    );
    expect(pick(entity, "operation")).toHaveLength(1);
    expect(pick(entity, "validation")[0]?.triggers.fields.map((field) => field.text)).toEqual(["A"]);
  });

  it("recovers at the next entity when a closing brace is missing", () => {
    const document = parseBdef(`managed;
define behavior for Z_A alias A {
  determination d1 on modify { create;
define behavior for Z_B alias B {
  validation v1 on save { create; }
}`);
    expect(document.entities.map((entity) => entity.alias?.text)).toEqual(["A", "B"]);
    expect(pick(document.entities[0] as Entity, "determination")).toHaveLength(1);
    expect(pick(document.entities[1] as Entity, "validation")).toHaveLength(1);
    expect(document.issues.length).toBeGreaterThan(0);
  });

  it("keeps the following statements when a name is missing", () => {
    const entity = only(
      "managed; define behavior for Z_X { validation on save { create; } determination d1 on save { create; } }",
    );
    expect(pick(entity, "determination")).toHaveLength(1);
  });
});
