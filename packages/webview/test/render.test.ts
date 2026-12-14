// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { analyze } from "@rap-lens/core";
import { beforeEach, describe, expect, it } from "vitest";
import type { ViewMessage } from "../src/messages";
import { renderFlowMap } from "../src/render";

const fixture = (name: string) => ({
  uri: name,
  text: readFileSync(join(__dirname, "../../core/test/fixtures/travel", name), "utf8"),
});
const bdef = fixture("z_r_rl_travel.bdef.asbdef");
const pool = fixture("z_bp_rl_travel.clas.locals_imp.abap");

let root: HTMLElement;
let posted: ViewMessage[];
const post = (message: ViewMessage) => void posted.push(message);
const card = (name: string) =>
  [...root.querySelectorAll<HTMLElement>(".card")].find(
    (element) => element.querySelector(".card-title")?.textContent === name,
  ) as HTMLElement;

beforeEach(() => {
  root = document.createElement("div");
  posted = [];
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
    expect(card("Prepare").querySelector(".leads")?.textContent).toContain("validateCurrency (executes)");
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
  });

  it("highlights related cards on hover and keeps a pinned card", () => {
    const { graph, findings } = analyze(bdef, () => [pool]);
    renderFlowMap(root, { graph, findings }, post);
    card("Prepare").dispatchEvent(new MouseEvent("mouseenter"));
    expect(card("Prepare").classList.contains("is-active")).toBe(true);
    expect(card("validateDates").classList.contains("is-related")).toBe(true);
    expect(card("validateDates").querySelector(".relation")?.textContent).toBe("\u2190 executes");
    expect(card("setTravelId").classList.contains("is-dim")).toBe(true);
    card("Prepare").dispatchEvent(new MouseEvent("mouseleave"));
    expect(root.querySelectorAll(".is-dim")).toHaveLength(0);
    card("create").click();
    card("Prepare").dispatchEvent(new MouseEvent("mouseenter"));
    card("Prepare").dispatchEvent(new MouseEvent("mouseleave"));
    expect(card("setStatusOpen").querySelector(".relation")?.textContent).toBe("\u2190 create");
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

  it("explains unsupported and empty behavior definitions", () => {
    renderFlowMap(
      root,
      analyze({ uri: "x", text: "projection;\ndefine behavior for Z_C { use create; }" }, () => []),
      post,
    );
    expect(root.textContent).toContain("of type projection");
    renderFlowMap(
      root,
      analyze({ uri: "x", text: "managed;" }, () => []),
      post,
    );
    expect(root.textContent).toContain("No entity found yet");
  });
});
