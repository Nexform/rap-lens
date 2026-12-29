// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { analyze } from "@rap-lens/core";
import { beforeEach, describe, expect, it } from "vitest";
import { focusFilterOnSlash } from "../src/filter";
import type { ViewMessage } from "../src/messages";
import { renderFlowMap } from "../src/render";

const fixture = (path: string) => ({
  uri: path.split("/").at(-1) as string,
  text: readFileSync(join(__dirname, "../../core/test/fixtures", path), "utf8"),
});
const bdef = fixture("travel/z_r_rl_travel.bdef.asbdef");
const pool = fixture("travel/z_bp_rl_travel.clas.locals_imp.abap");
/** A business object with two entities; Prepare of the root runs a validation of the child. */
const order = {
  uri: "z_r_order.bdef.asbdef",
  text: `managed implementation in class zbp_order unique;
with draft;
define behavior for Z_R_ORDER alias Order
{
  create;
  validation checkCustomer on save { create; field Customer; }
  draft determine action Prepare { validation checkCustomer; validation Item ~ checkQuantity; }
}
define behavior for Z_R_ORDER_ITEM alias Item
{
  update;
  field ( mandatory ) Quantity;
  validation checkQuantity on save { field Quantity; }
}`,
};

let root: HTMLElement;
let posted: ViewMessage[];
const post = (message: ViewMessage) => void posted.push(message);
const render = (source = bdef) =>
  renderFlowMap(
    root,
    analyze(source, (type) => (type === "CLAS" && source === bdef ? [pool] : [])),
    post,
  );
const one = (selector: string) => root.querySelector(selector) as HTMLElement;
const filterInput = () => one(".filter-input") as HTMLInputElement;
const details = (selector: string) => one(selector) as HTMLDetailsElement;
const card = (name: string) =>
  [...root.querySelectorAll<HTMLElement>(".card")].find(
    (element) => element.querySelector(".card-title")?.textContent === name,
  ) as HTMLElement;
const visibleCards = () =>
  [...root.querySelectorAll<HTMLElement>(".card")]
    .filter((element) => !element.hidden)
    .map((element) => element.querySelector(".card-title")?.textContent);
const type = (text: string) => {
  const input = filterInput();
  input.value = text;
  input.dispatchEvent(new Event("input"));
};
const entities = () => [...root.querySelectorAll<HTMLElement>(".entity")];
const entity = (index: number) => entities()[index] as HTMLElement;
const toggleOf = (index: number) => entity(index).querySelector(".toggle") as HTMLElement;
const isCollapsed = () => entities().map((section) => section.classList.contains("is-collapsed"));
const isFilteredOut = () => entities().map((section) => section.classList.contains("is-filtered-out"));

beforeEach(() => {
  root = document.createElement("div");
  document.body.replaceChildren(root);
  posted = [];
  // jsdom has no layout and does not scroll.
  Element.prototype.scrollIntoView = () => undefined;
});

describe("filter", () => {
  it("shows only what contains every word, and counts it", () => {
    render();
    type("CurrencyCode");
    // The determination and the validation that the field triggers, and what runs or triggers them by name.
    expect(visibleCards()).toEqual(["calculateTotalPrice", "validateCurrency"]);
    expect(one(".filter-count").textContent).toBe("2 of 17");
    expect(
      [...root.querySelectorAll<HTMLElement>(".fields tbody tr")].filter((row) => !row.hidden),
    ).toHaveLength(1);
    expect(one("details.fields summary").textContent).toBe("Fields (1 of 8)");
    type("validation dates");
    expect(visibleCards()).toEqual(["validateDates"]);
    type("");
    expect(visibleCards()).toHaveLength(17);
    expect(one(".filter-count").textContent).toBe("");
    expect(one("details.fields summary").textContent).toBe("Fields (8)");
  });

  it("hides the lanes that have nothing left", () => {
    render();
    const lanes = () =>
      [...root.querySelectorAll(".lane:not(.is-filtered-out) h3")].map((title) => title.textContent);
    type("recalcTotalPrice");
    expect(lanes()).toEqual(["Interaction"]);
    type("");
    expect(lanes()).toEqual(["Interaction", "Draft", "Save sequence"]);
  });

  it("hides the groups and entities that have nothing left, and says when nothing matches", () => {
    render(order);
    type("quantity");
    expect(isFilteredOut()).toEqual([false, false]);
    type("nothing like this");
    expect(isFilteredOut()).toEqual([true, true]);
    expect(root.classList.contains("has-no-match")).toBe(true);
    type("customer");
    expect(isFilteredOut()).toEqual([false, true]);
    expect(root.classList.contains("has-no-match")).toBe(false);
    const groups = [...entity(0).querySelectorAll<HTMLElement>(".group")];
    // What is left: the operation that triggers the validation, Prepare that runs it, and the validation.
    expect(
      groups
        .filter((group) => !group.classList.contains("is-filtered-out"))
        .map((group) => group.querySelector("h4")?.textContent),
    ).toEqual(["Operations", "Prepare", "2. Check before save: validations"]);
  });

  it("is cleared with Esc and reached with the slash key", () => {
    render();
    type("validate");
    const input = filterInput();
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    expect(input.value).toBe("");
    expect(visibleCards()).toHaveLength(17);
    const slash = new KeyboardEvent("keydown", { key: "/", bubbles: true, cancelable: true });
    card("create").dispatchEvent(slash);
    focusFilterOnSlash(root, slash);
    expect(document.activeElement).toBe(input);
    expect(slash.defaultPrevented).toBe(true);
    // A slash typed into the filter is text.
    const typed = new KeyboardEvent("keydown", { key: "/", bubbles: true, cancelable: true });
    input.dispatchEvent(typed);
    focusFilterOnSlash(root, typed);
    expect(typed.defaultPrevented).toBe(false);
  });

  it("gives way when a card it hides is selected through a relation", () => {
    render();
    type("checkDates");
    expect(visibleCards()).toEqual(["checkDates", "validateDates"]);
    // Prepare is hidden; the row of validateDates still names it.
    [...card("validateDates").querySelectorAll<HTMLElement>(".relation-ref")]
      .find((reference) => reference.textContent === "Prepare")
      ?.click();
    expect(filterInput().value).toBe("");
    expect(card("Prepare").hidden).toBe(false);
    expect(card("Prepare").classList.contains("is-active")).toBe(true);
  });
});

describe("collapsing", () => {
  it("folds an entity to its header and back", () => {
    render(order);
    const toggle = toggleOf(0);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    toggle.click();
    expect(isCollapsed()).toEqual([true, false]);
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(toggle.title).toBe("Expand this entity");
    toggle.click();
    expect(isCollapsed()).toEqual([false, false]);
  });

  it("collapses and expands all entities with one button that says what it will do", () => {
    render(order);
    const all = one(".collapse-all");
    expect(all.textContent).toBe("Collapse all");
    all.click();
    expect(isCollapsed()).toEqual([true, true]);
    expect(all.textContent).toBe("Expand all");
    toggleOf(1).click();
    expect(all.textContent).toBe("Collapse all");
    all.click();
    all.click();
    expect(isCollapsed()).toEqual([false, false]);
    // One entity needs no such button.
    render();
    expect(root.querySelector(".collapse-all")).toBeNull();
  });

  it("opens an entity that the jump list or a relation leads into", () => {
    render(order);
    one(".collapse-all").click();
    (root.querySelectorAll(".jump-to")[1] as HTMLElement).click();
    expect(isCollapsed()).toEqual([true, false]);
    // The validation of the item is run by Prepare of the order, which is folded away.
    card("checkQuantity").querySelector<HTMLElement>(".relation-ref")?.click();
    expect(isCollapsed()).toEqual([false, false]);
    expect(card("Prepare").classList.contains("is-active")).toBe(true);
  });

  it("folds the field list and the side effects", () => {
    render();
    const fields = details("details.fields");
    expect(fields.open).toBe(true);
    expect(fields.querySelector("summary")?.textContent).toBe("Fields (8)");
    expect(one("details.side-effects summary").textContent).toBe("Side effects (2)");
    fields.open = false;
    fields.dispatchEvent(new Event("toggle"));
    render();
    expect(details("details.fields").open).toBe(false);
    expect(details("details.side-effects").open).toBe(true);
  });
});

describe("what a view keeps across renders", () => {
  it("keeps filter, folded entities and the pinned card while it shows the same behavior definition", () => {
    render(order);
    type("check");
    toggleOf(1).click();
    card("checkCustomer").click();
    render(order);
    expect(filterInput().value).toBe("check");
    // `create` stays: its row names the validation it triggers.
    expect(visibleCards()).toEqual(["create", "Prepare", "checkCustomer", "checkQuantity"]);
    expect(isCollapsed()).toEqual([false, true]);
    expect(card("checkCustomer").classList.contains("is-active")).toBe(true);
    // Another behavior definition starts fresh.
    render();
    expect(filterInput().value).toBe("");
    expect(root.querySelector(".is-active, .is-collapsed")).toBeNull();
  });

  it("keeps the keyboard focus in the filter and on a card", () => {
    render();
    const input = filterInput();
    input.focus();
    type("valid");
    input.setSelectionRange(2, 2);
    render();
    expect(document.activeElement).toBe(one(".filter-input"));
    expect(filterInput().selectionStart).toBe(2);
    card("validateDates").focus();
    render();
    expect(document.activeElement).toBe(card("validateDates"));
  });
});

describe("top bar", () => {
  it("names the pinned card and lets go of it", () => {
    render();
    const pinned = one(".pinned");
    expect(pinned.hidden).toBe(true);
    card("create").click();
    expect(pinned.hidden).toBe(false);
    expect(pinned.textContent).toBe("create \u00d7");
    expect(card("create").hasAttribute("aria-current")).toBe(true);
    pinned.click();
    expect(pinned.hidden).toBe(true);
    expect(root.querySelector(".is-active, .is-dim")).toBeNull();
    expect(card("create").hasAttribute("aria-current")).toBe(false);
  });

  it("goes from finding to finding", () => {
    const text = `managed implementation in class zbp_x unique;
with draft;
define behavior for Z_X alias X
{
  validation first on save { create; }
  validation second on save { create; }
  draft determine action Prepare { }
}`;
    renderFlowMap(
      root,
      analyze({ uri: "z_x.bdef.asbdef", text }, () => []),
      post,
    );
    const summary = one(".summary");
    expect(summary.textContent).toBe("2 findings");
    summary.click();
    expect(card("first").classList.contains("is-active")).toBe(true);
    summary.click();
    expect(card("second").classList.contains("is-active")).toBe(true);
    summary.click();
    expect(card("first").classList.contains("is-active")).toBe(true);
  });

  it("explains the map on request and remembers that for the next behavior definition", () => {
    render();
    const help = one(".help");
    expect(help.hidden).toBe(true);
    one(".help-toggle").click();
    expect(help.hidden).toBe(false);
    expect(one(".help-toggle").getAttribute("aria-expanded")).toBe("true");
    expect(help.textContent).toContain("run by");
    render(order);
    expect(one(".help").hidden).toBe(false);
    one(".help-toggle").click();
    expect(one(".help").hidden).toBe(true);
  });
});
