// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { analyze } from "@rap-lens/core";
import { beforeEach, describe, expect, it } from "vitest";
import type { ViewMessage } from "../src/messages";
import { renderFlowMap } from "../src/render";

const fixture = (path: string) => ({
  uri: path.split("/").at(-1) as string,
  text: readFileSync(join(__dirname, "../../core/test/fixtures", path), "utf8"),
});
const bdef = fixture("travel/z_r_rl_travel.bdef.asbdef");
const pool = fixture("travel/z_bp_rl_travel.clas.locals_imp.abap");

let root: HTMLElement;
let posted: ViewMessage[];
const post = (message: ViewMessage) => void posted.push(message);
const card = (name: string) =>
  [...root.querySelectorAll<HTMLElement>(".card")].find(
    (element) => element.querySelector(".card-title")?.textContent === name,
  ) as HTMLElement;

/** The relation rows of a card: per verb, the names it applies to. */
const relations = (name: string) =>
  Object.fromEntries(
    [...card(name).querySelectorAll(".relations dt")].map((verb) => [
      verb.textContent,
      [...(verb.nextElementSibling?.querySelectorAll(".relation") ?? [])].map((item) => item.textContent),
    ]),
  );

beforeEach(() => {
  root = document.createElement("div");
  posted = [];
  // jsdom has no layout and does not scroll.
  Element.prototype.scrollIntoView = () => undefined;
});

describe("renderFlowMap", () => {
  it("renders lanes, cards and handlers for a resolved BO", () => {
    const { graph, findings } = analyze(bdef, () => [pool]);
    renderFlowMap(root, { graph, findings }, post);
    expect(root.querySelector(".top h1")?.textContent).toBe("Travel");
    expect([...root.querySelectorAll(".lane h3")].map((title) => title.textContent)).toEqual([
      "Interaction",
      "Draft",
      "Save sequence",
    ]);
    expect(root.querySelectorAll(".card")).toHaveLength(17);
    expect(card("validateDates").closest(".lane")?.querySelector("h3")?.textContent).toBe("Save sequence");
    expect(card("validateDates").querySelector(".handler")?.textContent).toBe("lhc_travel~validatedates");
    expect(card("validateDates").querySelector(".chips")?.textContent).toBe(
      "oncreatefield BeginDatefield EndDate",
    );
    expect(root.querySelector(".summary")?.textContent).toBe("0 findings");
    expect(root.querySelectorAll(".side-effect")).toHaveLength(2);
    expect(root.querySelector(".hint")).toBeNull();
  });

  it("asks the host to reveal sources and to refresh", () => {
    const { graph, findings } = analyze(bdef, () => [pool]);
    renderFlowMap(root, { graph, findings }, post);
    card("setStatusOpen").querySelector<HTMLElement>(".card-title")?.click();
    card("setStatusOpen").querySelector<HTMLElement>(".handler")?.click();
    root.querySelector<HTMLElement>(".refresh")?.click();
    expect(posted).toMatchObject([
      { type: "reveal", location: { uri: bdef.uri, range: { start: { line: 25, character: 16 } } } },
      { type: "reveal", location: { uri: pool.uri } },
      { type: "refresh" },
    ]);
    // The next result brings the button back.
    expect(root.querySelector(".refresh")?.textContent).toBe("Reading ...");
    renderFlowMap(root, { graph, findings }, post);
    expect(root.querySelector(".refresh")?.textContent).toBe("Refresh");
  });

  it("highlights related cards on hover and keeps a pinned card", () => {
    const { graph, findings } = analyze(bdef, () => [pool]);
    renderFlowMap(root, { graph, findings }, post);
    card("Prepare").dispatchEvent(new MouseEvent("mouseenter"));
    expect(card("Prepare").classList.contains("is-active")).toBe(true);
    expect(card("validateDates").classList.contains("is-related")).toBe(true);
    // The related card shows what relates it: its reference to the card the pointer is on.
    expect(card("validateDates").querySelector(".is-current")?.textContent).toBe("Prepare");
    expect(card("setTravelId").classList.contains("is-dim")).toBe(true);
    card("Prepare").dispatchEvent(new MouseEvent("mouseleave"));
    expect(root.querySelectorAll(".is-dim")).toHaveLength(0);
    card("create").click();
    card("Prepare").dispatchEvent(new MouseEvent("mouseenter"));
    card("Prepare").dispatchEvent(new MouseEvent("mouseleave"));
    expect(card("setStatusOpen").classList.contains("is-related")).toBe(true);
    expect(card("setStatusOpen").querySelector(".chip.is-current")?.textContent).toBe("create");
    expect(card("validateDates").querySelector(".relation-ref.is-current")).toBeNull();
  });

  it("says on each card what it leads to and what leads to it", () => {
    renderFlowMap(
      root,
      analyze(bdef, () => [pool]),
      post,
    );
    // An operation names what it triggers; the triggered card has the operation among its conditions.
    expect(relations("create")).toEqual({
      triggers: ["setTravelId", "setStatusOpen", "calculateTotalPrice", "validateDates", "validateCurrency"],
    });
    expect(relations("setStatusOpen")).toEqual({});
    // Declared in the behavior definition: runs and run by.
    expect(relations("Prepare")).toEqual({ runs: ["validateDates", "validateCurrency"] });
    expect(relations("validateDates")).toEqual({ "run by": ["checkDates", "Prepare"] });
    // Read from the handler: an action executed with EML.
    expect(relations("calculateTotalPrice")).toEqual({ calls: ["recalcTotalPrice"] });
    expect(relations("recalcTotalPrice")).toEqual({ "called by": ["calculateTotalPrice"] });
  });

  it("selects the card that a relation names, without leaving the map", () => {
    renderFlowMap(
      root,
      analyze(bdef, () => [pool]),
      post,
    );
    card("validateDates").querySelector<HTMLElement>(".relation-ref")?.click();
    expect(card("checkDates").classList.contains("is-active")).toBe(true);
    expect(card("validateDates").classList.contains("is-related")).toBe(true);
    expect(posted).toEqual([]);
  });

  it("names what a handler writes when that triggers another element", () => {
    const text = `managed implementation in class zbp_x unique;
define behavior for Z_X alias X
{
  update;
  action setPrice;
  determination calculateTotal on modify { field Price; }
  validation checkTotal on save { update; }
}`;
    const handlers = `CLASS lhc_x DEFINITION INHERITING FROM cl_abap_behavior_handler.
  PRIVATE SECTION.
    METHODS setprice FOR MODIFY IMPORTING keys FOR ACTION X~setPrice.
ENDCLASS.
CLASS lhc_x IMPLEMENTATION.
  METHOD setprice.
    MODIFY ENTITIES OF z_x IN LOCAL MODE
      ENTITY X UPDATE FIELDS ( Price ) WITH VALUE #( ( Price = 1 ) ).
  ENDMETHOD.
ENDCLASS.`;
    renderFlowMap(
      root,
      analyze({ uri: "z_x.bdef.asbdef", text }, () => [
        { uri: "zbp_x.clas.locals_imp.abap", text: handlers },
      ]),
      post,
    );
    expect(relations("setPrice")).toEqual({
      triggers: ["calculateTotal(writes Price)", "checkTotal(on update)"],
    });
    expect(relations("calculateTotal")).toEqual({ "triggered by": ["setPrice(writes Price)"] });
    expect(relations("checkTotal")).toEqual({ "triggered by": ["setPrice(on update)"] });
  });

  it("keeps the pinned card across a refresh of the same behavior definition", () => {
    const result = analyze(bdef, () => [pool]);
    renderFlowMap(root, result, post);
    card("Prepare").focus();
    card("Prepare").dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    renderFlowMap(root, result, post);
    expect(card("Prepare").classList.contains("is-active")).toBe(true);
    expect(card("validateDates").classList.contains("is-related")).toBe(true);
    // Another behavior definition, or one that lost the element, starts without a pin.
    renderFlowMap(root, { ...result, graph: { ...result.graph, uri: "other.bdef.asbdef" } }, post);
    expect(root.querySelectorAll(".is-active, .is-dim")).toHaveLength(0);
    renderFlowMap(root, result, post);
    card("Prepare").click();
    root.click();
    expect(root.querySelectorAll(".is-active, .is-dim")).toHaveLength(0);
  });

  it("offers a jump list for several entities and leaves the draft lane to the root entity", () => {
    const text = `managed implementation in class zbp_x unique;
with draft;
define behavior for Z_X alias Header
{
  draft action Edit;
  draft determine action Prepare { }
}
define behavior for Z_X_ITEM alias Item
{
  update;
}`;
    renderFlowMap(
      root,
      analyze({ uri: "x", text }, () => []),
      post,
    );
    expect([...root.querySelectorAll(".jump-to")].map((entry) => entry.textContent)).toEqual([
      "Header",
      "Item",
    ]);
    const [, item] = [...root.querySelectorAll(".entity")];
    expect(item?.querySelectorAll(".lane")).toHaveLength(3);
    expect(item?.querySelectorAll(".lane")[1]?.textContent).toBe(
      "DraftDraft actions and Prepare are declared on Header.",
    );
    renderFlowMap(
      root,
      analyze(bdef, () => [pool]),
      post,
    );
    expect(root.querySelector(".jump")).toBeNull();
  });

  it("shows findings, missing handlers and a hint for an unresolved pool", () => {
    const broken = { uri: bdef.uri, text: bdef.text.replace("    validation validateCurrency;\n", "") };
    const partialPool = { uri: pool.uri, text: pool.text.replace(/\n {4}METHODS setstatusopen[^.]*\./, "") };
    renderFlowMap(
      root,
      analyze(broken, () => [partialPool]),
      post,
    );
    expect(root.querySelector(".summary")?.textContent).toBe("2 findings");
    expect(card("validateCurrency").querySelector(".finding")?.textContent).toContain("RAP001");
    expect(card("setStatusOpen").querySelector(".handler-missing")).not.toBeNull();

    renderFlowMap(
      root,
      analyze(bdef, () => []),
      post,
    );
    expect(root.querySelector(".hint")?.textContent).toBe("Open Z_BP_RL_TRAVEL to link handler methods.");
  });

  it("shows findings on an entity or its implementation class at the head of the entity", () => {
    const text = `managed implementation in class zbp_x unique;
define behavior for Z_X alias X
{
  action run;
}
define behavior for Z_X_ITEM alias Item
{
  update ( features : instance );
}`;
    const read = (method: string) => `METHOD ${method}.
    LOOP AT keys INTO DATA(key).
      READ ENTITIES OF z_x IN LOCAL MODE ENTITY Item ALL FIELDS WITH VALUE #( ( %tky = key-%tky ) ) RESULT DATA(r).
    ENDLOOP.
  ENDMETHOD.`;
    const handlers = `CLASS lhc_x DEFINITION INHERITING FROM cl_abap_behavior_handler.
  PRIVATE SECTION.
    METHODS run FOR MODIFY IMPORTING keys FOR ACTION X~run.
    METHODS get_instance_features FOR INSTANCE FEATURES IMPORTING keys REQUEST requested_features FOR Item RESULT result.
    METHODS helper IMPORTING keys TYPE ty_keys.
ENDCLASS.
CLASS lhc_x IMPLEMENTATION.
  ${read("run")}
  ${read("get_instance_features")}
  ${read("helper")}
ENDCLASS.`;
    const locals = { uri: "zbp_x.clas.locals_imp.abap", text: handlers };
    renderFlowMap(
      root,
      analyze({ uri: "z_x.bdef.asbdef", text }, () => [locals]),
      post,
    );
    const [header, item] = [...root.querySelectorAll<HTMLElement>(".entity")];
    const beside = (entity: HTMLElement | undefined) =>
      [...(entity?.querySelectorAll(".entity-findings .finding") ?? [])].map(
        (finding) => finding.textContent,
      );
    expect(beside(header)).toEqual([expect.stringContaining("RAP004: EML READ inside a loop of helper")]);
    expect(beside(item)).toEqual([
      expect.stringContaining("RAP004: EML READ inside a loop of get_instance_features"),
    ]);
    expect(card("run").querySelectorAll(".finding")).toHaveLength(1);
    header?.querySelector<HTMLElement>(".entity-findings .finding .link")?.click();
    expect(posted.at(-1)).toMatchObject({ type: "reveal", location: { uri: locals.uri } });

    // The count goes through all of them from top to bottom, and opens an entity that is folded.
    const scrolled: Element[] = [];
    Element.prototype.scrollIntoView = function (this: Element) {
      scrolled.push(this);
    };
    item?.querySelector<HTMLElement>(".toggle")?.click();
    const next = root.querySelector<HTMLElement>(".has-findings");
    [1, 2, 3, 4].forEach(() => next?.click());
    expect(scrolled.map((element) => element.className.split(" ")[0])).toEqual([
      "entity-findings",
      "card",
      "entity-findings",
      "entity-findings",
    ]);
    expect(scrolled[2]?.closest(".entity")).toBe(item);
    expect(item?.classList.contains("is-collapsed")).toBe(false);
  });

  it("says a finding once and links every place that a rule reports with it", () => {
    const statement = "READ ENTITIES OF z_x IN LOCAL MODE ENTITY X ALL FIELDS WITH rows RESULT DATA(r).";
    const handlers = `CLASS lhc_x DEFINITION INHERITING FROM cl_abap_behavior_handler.
  PRIVATE SECTION.
    METHODS run FOR MODIFY IMPORTING keys FOR ACTION X~run.
ENDCLASS.
CLASS lhc_x IMPLEMENTATION.
  METHOD run.
    LOOP AT keys INTO DATA(key).
      ${statement}
      ${statement}
      MODIFY ENTITIES OF z_x IN LOCAL MODE ENTITY X EXECUTE run FROM rows.
      ${statement}
    ENDLOOP.
  ENDMETHOD.
ENDCLASS.`;
    const text = `managed implementation in class zbp_x unique;
define behavior for Z_X alias X { action run; }`;
    const locals = { uri: "zbp_x.clas.locals_imp.abap", text: handlers };
    renderFlowMap(
      root,
      analyze({ uri: "z_x.bdef.asbdef", text }, () => [locals]),
      post,
    );
    expect(root.querySelector(".summary")?.textContent).toBe("4 findings");
    const [reads, modify] = [...card("run").querySelectorAll<HTMLElement>(".finding")];
    expect(reads?.querySelector(".finding-places")?.textContent).toBe("Also in lines 9, 11");
    expect(modify?.querySelector(".finding-places")).toBeNull();
    const places = [...(reads?.querySelectorAll<HTMLElement>(".link") ?? [])].map((link) => {
      link.click();
      const message = posted.at(-1);
      return message?.type === "reveal" ? message.location.range.start.line + 1 : undefined;
    });
    expect(places).toEqual([8, 9, 11]);
  });

  it("shows operation handlers, entity handlers and the save steps of an unmanaged BO", () => {
    const invoice = fixture("unmanaged/z_r_rl_invoice.bdef.asbdef");
    const invoicePool = fixture("unmanaged/z_bp_rl_invoice.clas.locals_imp.abap");
    renderFlowMap(
      root,
      analyze(invoice, () => [invoicePool]),
      post,
    );
    const [header, item] = [...root.querySelectorAll<HTMLElement>(".entity")];
    expect(card("_Item").querySelector(".kind")?.textContent).toBe("create by association");
    expect(card("_Item").querySelector(".handler")?.textContent).toBe("lhc_invoice~cba_item");
    expect(card("create").querySelector(".handler")?.textContent).toBe("lhc_invoice~create");
    expect([...(header?.querySelectorAll(".entity-handler") ?? [])].map((chip) => chip.textContent)).toEqual([
      "global authorization",
      "instance features",
      "precheck create",
      "early numbering _Item",
      "lock",
      "read",
      "read _Item",
    ]);
    const steps = (entity: HTMLElement | undefined) =>
      [...(entity?.querySelectorAll(".lane:last-child h4") ?? [])].map((title) => title.textContent);
    expect(steps(header)).toEqual([
      "1. Finalize: determinations on save",
      "2. Check before save: validations",
      "3. Adjust numbers",
      "4. Save",
      "5. Cleanup",
    ]);
    const saverLinks = [...(header?.querySelectorAll(".lane:last-child .group") ?? [])].map((group) =>
      [...group.querySelectorAll(".saver")].map((saver) => saver.textContent),
    );
    expect(saverLinks).toEqual([
      ["finalize"],
      ["check_before_save"],
      ["adjust_numbers"],
      ["save"],
      ["cleanup"],
    ]);
    expect(header?.querySelector(".lane:last-child")?.textContent).toContain("Late numbering");
    expect(header?.querySelector(".lane:last-child")?.textContent).toContain("Save by the saver class");
    // Without late numbering the item still shows adjust_numbers, because the saver class redefines it.
    expect(steps(item)).toHaveLength(5);
    expect(item?.querySelector(".lane:last-child")?.textContent).not.toContain("Late numbering");
    // The item has "early numbering" in the BDEF, and no numbering handler of its own to link.
    expect(item?.querySelector(".entity-head .badge")?.textContent).toBe("early numbering");
  });

  it("names the save option and writes elements of other entities as Entity~name", () => {
    const text = `managed with additional save implementation in class zbp_x unique;
with draft;
define behavior for Z_X alias X
{
  validation check on save { create; }
  draft determine action Prepare { validation check; validation Item ~ check; }
}
define behavior for Z_X_ITEM alias Item with unmanaged save
{
  validation check on save { create; }
}`;
    renderFlowMap(
      root,
      analyze({ uri: "x", text }, () => []),
      post,
    );
    expect(relations("Prepare")).toEqual({ runs: ["check", "Item~check"] });
    const [, itemCheck] = root.querySelectorAll(".card.kind-validation");
    expect(itemCheck?.querySelector(".relations")?.textContent).toBe("run byX~Prepare");
    const saves = [...root.querySelectorAll(".lane:last-child .group:last-child p")];
    expect(saves.map((save) => save.textContent)).toEqual([
      "Managed save, then the additional save in save_modified",
      "Unmanaged save in save_modified",
    ]);
  });

  it("lists the characteristics of the entity and a row per field", () => {
    renderFlowMap(
      root,
      analyze(bdef, () => [pool]),
      post,
    );
    expect(root.querySelector(".characteristics")?.textContent).toBe(
      [
        "data definition Z_R_RL_TRAVEL",
        "persistent table z_rl_travel",
        "draft table z_rl_travel_d",
        "lock master",
        "total etag LastChangedAt",
        "authorization master (global, instance)",
        "etag master LocalLastChangedAt",
      ].join(" \u00b7 "),
    );
    // A characteristic that names an object says so: the host opens the table, or shows where the BDEF names it.
    const [view, table] = root.querySelectorAll<HTMLElement>(".characteristic");
    expect([view?.title, table?.title]).toEqual(["Open Z_R_RL_TRAVEL", "Open Z_RL_TRAVEL"]);
    table?.click();
    expect(posted.at(-1)).toEqual({
      type: "reveal",
      location: {
        uri: bdef.uri,
        range: { start: { line: 5, character: 17 }, end: { line: 5, character: 28 } },
        object: { type: "TABL", name: "z_rl_travel" },
      },
    });
    // The same for the implementation class in the header of the entity.
    root.querySelector<HTMLElement>(".entity-head .pool")?.click();
    expect(posted.at(-1)).toMatchObject({
      type: "reveal",
      location: { uri: bdef.uri, object: { type: "CLAS", name: "z_bp_rl_travel" } },
    });
    expect(root.querySelector<HTMLElement>(".characteristics .characteristic:nth-of-type(4)")?.title).toBe(
      "Show in editor",
    );
    const rows = [...root.querySelectorAll(".fields tbody tr")].map((row) =>
      [...row.querySelectorAll("td")].map((cell) =>
        [...cell.childNodes].map((child) => child.textContent).join("|"),
      ),
    );
    expect(rows[0]).toEqual(["TravelUUID", "numbering: managed|readonly", "", ""]);
    expect(rows[2]).toEqual(["OverallStatus", "readonly", "", "setStatusOpen|acceptTravel|rejectTravel"]);
    expect(rows[6]).toEqual(["CurrencyCode", "mandatory", "calculateTotalPrice|validateCurrency", ""]);
    expect(rows[7]).toEqual(["BookingFee", "", "calculateTotalPrice", ""]);
    // A field with a field statement opens it; a reference pins the card it names.
    root.querySelector<HTMLElement>(".field-name")?.click();
    expect(posted.at(-1)).toMatchObject({ type: "reveal", location: { range: { start: { line: 16 } } } });
    [...root.querySelectorAll<HTMLElement>(".field-ref")]
      .find((reference) => reference.textContent === "validateCurrency")
      ?.click();
    expect(card("validateCurrency").classList.contains("is-active")).toBe(true);
    expect([...card("acceptTravel").querySelectorAll(".badge")].map((badge) => badge.textContent)).toEqual([
      "features: instance",
      "authorization: update",
      "result [1] $self",
    ]);
  });

  it("names a collaborative draft and omits empty field lists", () => {
    const text = "managed; with collaborative draft;\ndefine behavior for Z_X alias X { create; }";
    renderFlowMap(
      root,
      analyze({ uri: "x", text }, () => []),
      post,
    );
    expect([...root.querySelectorAll(".top > .chip")].map((chip) => chip.textContent)).toEqual([
      "managed",
      "collaborative draft",
    ]);
    expect(root.querySelector(".fields")).toBeNull();
    expect(root.querySelector(".characteristics")?.textContent).toBe("data definition Z_X");
  });

  it("shows events in the save step with the methods that raise them", () => {
    const order = fixture("events/z_r_rl_order.bdef.asbdef");
    const locals = fixture("events/z_bp_rl_order.clas.locals_imp.abap");
    renderFlowMap(
      root,
      analyze(order, () => [locals]),
      post,
    );
    const save = [...root.querySelectorAll(".lane:last-child .group")].at(-1);
    expect(save?.querySelector("h4")?.textContent).toBe("3. Save");
    expect([...(save?.querySelectorAll(".card-title") ?? [])].map((title) => title.textContent)).toEqual([
      "Released",
      "Cancelled",
      "Archived",
    ]);
    expect(card("Released").querySelector(".kind")?.textContent).toBe("event");
    expect(card("Released").querySelector(".badge")?.textContent).toBe("parameter Z_A_RL_ORDER_RELEASED");
    const raise = card("Released").querySelector<HTMLElement>(".handler");
    expect(raise?.textContent).toBe("raised in lsc_order~save_modified");
    raise?.click();
    expect(posted.at(-1)).toMatchObject({
      type: "reveal",
      location: { uri: locals.uri, range: { start: { line: 27 } } },
    });
    expect(card("Archived").querySelector(".not-raised")?.textContent).toBe(
      "No RAISE ENTITY EVENT found in the sources read",
    );
    // Without the pool nothing is said about raising.
    renderFlowMap(
      root,
      analyze(order, () => []),
      post,
    );
    expect(root.querySelector(".not-raised")).toBeNull();
  });

  it("maps a projection: what it exposes, its base and what it leaves out", () => {
    const projection = fixture("projection/z_c_rl_travel.bdef.asbdef");
    const view = fixture("projection/z_c_rl_travel.ddls.asddls");
    const augments = fixture("projection/z_bp_c_rl_travel.clas.locals_imp.abap");
    const sources: Record<string, (typeof view)[]> = { DDLS: [view], BDEF: [bdef], CLAS: [augments] };
    renderFlowMap(
      root,
      analyze(projection, (type) => sources[type] ?? []),
      post,
    );
    expect([...root.querySelectorAll(".top > .chip")].map((chip) => chip.textContent)).toEqual([
      "projection",
      "draft",
      "strict(2)",
    ]);
    expect(root.querySelector(".base")?.textContent).toBe(
      "Projection ofZ_R_RL_TRAVELNot exposed:deleteaction rejectTravel",
    );
    root.querySelector<HTMLElement>(".not-exposed")?.click();
    expect(posted.at(-1)).toMatchObject({ type: "reveal", location: { uri: bdef.uri } });
    expect([...card("acceptTravel").querySelectorAll(".badge")].map((badge) => badge.textContent)).toEqual([
      "as approve",
      "features: instance",
      "authorization: update",
      "result [1] $self",
    ]);
    expect(card("create").querySelector(".handler")?.textContent).toBe("lhc_travel~augment_create");
    expect(card("checkDates").querySelector(".kind")?.textContent).toBe("determine action");
    // No save sequence of its own: no lane for it, a line instead. And no empty groups.
    expect([...root.querySelectorAll(".lane h3")].map((title) => title.textContent)).toEqual([
      "Interaction",
      "Draft",
    ]);
    expect(root.querySelector(".lanes")?.classList.contains("lanes-2")).toBe(true);
    expect(root.querySelector(".lanes + .lane-note")?.textContent).toBe(
      "The save sequence runs in the base business object.",
    );
    expect([...root.querySelectorAll(".lane h4")].map((title) => title.textContent)).toEqual([
      "Operations",
      "Actions and functions",
      "Draft actions",
      "Prepare",
    ]);
    expect(root.querySelector(".none")).toBeNull();
  });

  it("maps an interface like a projection", () => {
    const released = fixture("interface/z_i_rl_travel.bdef.asbdef");
    const view = fixture("interface/z_i_rl_travel.ddls.asddls");
    renderFlowMap(
      root,
      analyze(released, (type) => (type === "DDLS" ? [view] : [bdef])),
      post,
    );
    expect([...root.querySelectorAll(".top > .chip")].map((chip) => chip.textContent)).toEqual([
      "interface",
      "draft",
    ]);
    expect(root.querySelector(".base")?.textContent).toBe(
      "Interface ofZ_R_RL_TRAVELNot exposed:action rejectTravel",
    );
    expect(root.querySelectorAll(".lane")).toHaveLength(2);
    renderFlowMap(
      root,
      analyze(released, () => []),
      post,
    );
    expect(root.querySelector(".hint")?.textContent).toBe(
      "Open the data definition Z_I_RL_TRAVEL to compare this interface with its base.",
    );
  });

  it("maps an extension: only what it adds, and what it extends", () => {
    const extension = fixture("extension/z_x_rl_travel.bdef.asbdef");
    const locals = fixture("extension/z_bp_x_rl_travel.clas.locals_imp.abap");
    const released = fixture("interface/z_i_rl_travel.bdef.asbdef");
    const view = fixture("interface/z_i_rl_travel.ddls.asddls");
    renderFlowMap(
      root,
      analyze(extension, (type, name) =>
        type === "CLAS"
          ? [locals]
          : type === "DDLS"
            ? [view]
            : name === "z_i_rl_travel"
              ? [released]
              : [bdef],
      ),
      post,
    );
    expect([...root.querySelectorAll(".top > .chip")].map((chip) => chip.textContent)).toEqual([
      "extension",
      "draft",
    ]);
    const [travel, note] = [...root.querySelectorAll<HTMLElement>(".entity")];
    const groups = (entity: HTMLElement | undefined) =>
      [...(entity?.querySelectorAll(".lane h4") ?? [])].map((title) => title.textContent);
    // The entity belongs to the base: its other operations and steps are not said to be missing.
    expect(travel?.querySelector(".base")?.textContent).toBe("ExtendsZ_R_RL_TRAVEL");
    expect(travel?.querySelector(".characteristics")).toBeNull();
    expect(groups(travel)).toEqual([
      "Operations",
      "Actions and functions",
      "Determinations on modify",
      "Prepare",
      "Check before save: validations",
      "Save",
    ]);
    expect(travel?.textContent).not.toContain("Managed save");
    expect(travel?.textContent).not.toContain("None");
    // A new entity is declared here, so it is shown in full.
    expect(note?.querySelector(".base")).toBeNull();
    expect(groups(note).slice(-3)).toEqual([
      "1. Finalize: determinations on save",
      "2. Check before save: validations",
      "3. Save",
    ]);
    expect(note?.textContent).toContain("Managed save");
    expect(note?.textContent).toContain("Draft actions and Prepare are declared on Travel.");
  });

  it("says why it is not known what an extension extends", () => {
    const show = (text: string) => {
      renderFlowMap(
        root,
        analyze({ uri: "z_x.bdef.asbdef", text }, () => []),
        post,
      );
      return root.querySelector(".entity")?.textContent;
    };
    expect(show("extension using interface Z_I_X;\nextend behavior for X { event Done; }")).toContain(
      "Open the behavior definition Z_I_X to find what is extended.",
    );
    expect(show("extension;\nextend behavior for X { extend mapping for z_x { A = a; } }")).toContain(
      "The source does not name the behavior definition that it extends." +
        "The extension adds nothing here that runs.",
    );
    const projection = show("extension for projection;\nextend behavior for X { use action accept; }");
    expect(root.querySelector(".top > .chip")?.textContent).toBe("extension for projection");
    expect(projection).toContain("The save sequence runs in the base business object.");
    expect(root.querySelectorAll(".lane")).toHaveLength(1);
  });

  it("says what to open when the base of a projection is not known", () => {
    const projection = fixture("projection/z_c_rl_travel.bdef.asbdef");
    const view = fixture("projection/z_c_rl_travel.ddls.asddls");
    renderFlowMap(
      root,
      analyze(projection, () => []),
      post,
    );
    expect([...root.querySelectorAll(".entity .hint")].at(-1)?.textContent).toBe(
      "Open the data definition Z_C_RL_TRAVEL to compare this projection with its base.",
    );
    renderFlowMap(
      root,
      analyze(projection, (type) => (type === "DDLS" ? [view] : [])),
      post,
    );
    expect([...root.querySelectorAll(".entity .hint")].at(-1)?.textContent).toBe(
      "Open the behavior definition Z_R_RL_TRAVEL to see what this projection does not expose.",
    );
  });

  it("shows an abstract behavior definition as the structure it describes", () => {
    const text = `abstract;
with hierarchy;
define behavior for Z_D_ORDER alias Order with control
{
  field ( mandatory : execute ) CustomerID;
  association ( mandatory : execute ) _Item;
}
define behavior for Z_D_ITEM alias Item with control { }`;
    renderFlowMap(
      root,
      analyze({ uri: "z_d_order.bdef.asbdef", text }, () => []),
      post,
    );
    expect([...root.querySelectorAll(".top > .chip")].map((chip) => chip.textContent)).toEqual([
      "abstract",
      "with hierarchy",
    ]);
    const [order, item] = [...root.querySelectorAll<HTMLElement>(".entity")];
    expect(root.querySelectorAll(".lane")).toHaveLength(0);
    expect(order?.querySelector(".lane-note")?.textContent).toContain("Nothing runs here.");
    expect(order?.querySelector(".base")?.textContent).toBe("Consists of_Item (mandatory: execute)");
    expect(order?.querySelector(".fields table")?.textContent).toBe(
      "FieldCharacteristicsCustomerIDmandatory: execute",
    );
    expect(item?.querySelector(".lane-note")).toBeNull();
    expect(item?.querySelector(".base")).toBeNull();
  });

  it("explains an empty behavior definition", () => {
    renderFlowMap(
      root,
      analyze({ uri: "x", text: "managed;" }, () => []),
      post,
    );
    expect(root.textContent).toContain("No entity found yet");
  });
});
