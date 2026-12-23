import type { Finding, FlowEdge, FlowEntity, FlowNode } from "@rap-lens/core";
import { button, h } from "./dom";
import type { View } from "./view";

const KIND_LABELS: Record<FlowNode["kind"], string> = {
  operation: "operation",
  association: "create by association",
  action: "action",
  function: "function",
  determination: "determination",
  validation: "validation",
  determineAction: "determine action",
  draftAction: "draft action",
  prepare: "determine action",
  event: "event",
};

/**
 * How two cards are related, in the words of the card that leads and of the
 * card that follows.
 * - runs: a determine action or Prepare lists the element in the behavior definition.
 * - calls: the handler executes an action with EML.
 * - triggers: an operation meets a trigger condition, or the handler writes a trigger field with EML.
 */
const VERBS = {
  runs: ["runs", "run by"],
  calls: ["calls", "called by"],
  triggers: ["triggers", "triggered by"],
} as const;
/** The rows of a card: first what it leads to, then what leads to it. */
const VERB_ORDER: readonly string[] = [
  ...Object.values(VERBS).map(([leading]) => leading),
  ...Object.values(VERBS).map(([, following]) => following),
];
/** Their executions are declared in the behavior definition; those of other elements are read from the handler. */
const DECLARING: readonly FlowNode["kind"][] = ["prepare", "determineAction"];

interface Relation {
  verb: string;
  /** The node on the other side. */
  id: string;
  /** What the relation depends on, for example `writes BookingFee`. */
  note: string;
}

/** One element of the behavior definition: what it is, when it runs, what it leads to and where its code is. */
export function card(view: View, node: FlowNode, owner: FlowEntity): HTMLElement {
  const { link } = view;
  const relations = relationsOf(view, node);
  const element = h(
    "article",
    `card kind-${node.kind}`,
    h(
      "header",
      "card-head",
      link(node.name, node.location, "link card-title"),
      h("span", "kind", KIND_LABELS[node.kind]),
    ),
    node.triggers.length > 0 &&
      h("div", "chips", h("span", "chips-label", "on"), ...node.triggers.map(triggerChip)),
    node.badges.length > 0 &&
      h("div", "chips", ...node.badges.map((badge) => h("span", "chip badge", badge))),
    relations.length > 0 && relationList(view, relations, owner),
    node.handler &&
      link(`${node.handler.className}~${node.handler.method}`, node.handler.location, "link handler"),
    node.handlerState === "missing" && h("div", "handler-missing", "No handler method found"),
    node.base && link("Declared in the base BDEF", node.base, "link source-note"),
    ...(node.raisedIn ?? []).map((raise) =>
      link(`raised in ${raise.className}~${raise.method}`, raise.location, "link handler"),
    ),
    // Only a statement about what was read: another include of the class may raise the event.
    node.raisedIn?.length === 0 &&
      owner.poolState === "resolved" &&
      h("div", "not-raised", "No RAISE ENTITY EVENT found in the sources read"),
    ...findingLinks(view, view.findingsOf(node)),
  );
  view.selection.attach(node.id, element);
  return element;
}

/**
 * Findings as links to what they report. What a rule finds at several places of one source, as the
 * statements of a loop, is said once, with a link to each of the other places.
 */
export function findingLinks(view: View, findings: Finding[]): HTMLElement[] {
  const groups = new Map<string, [Finding, ...Finding[]]>();
  for (const finding of findings) {
    const key = [finding.ruleId, finding.message, finding.uri].join("\n");
    const group = groups.get(key);
    if (group) {
      group.push(finding);
    } else {
      groups.set(key, [finding]);
    }
  }
  return [...groups.values()].map(([first, ...others]) => findingBlock(view, first, others));
}

function findingBlock(view: View, first: Finding, others: Finding[]): HTMLElement {
  const place = (text: string, { uri, range }: Finding) => view.link(text, { uri, range });
  return h(
    "div",
    `finding severity-${first.severity}`,
    place(`${first.ruleId}: ${first.message}`, first),
    others.length > 0 &&
      h(
        "div",
        "finding-places",
        others.length === 1 ? "Also in line " : "Also in lines ",
        ...others.flatMap((other, index) => [
          index > 0 && ", ",
          place(String(other.range.start.line + 1), other),
        ]),
      ),
  );
}

/** A trigger condition. Operations are marked, so the card can show which one made it light up. */
function triggerChip(trigger: string): HTMLElement {
  const chip = h("span", "chip", trigger);
  if (!trigger.includes(" ")) {
    chip.dataset.trigger = trigger;
  }
  return chip;
}

/**
 * What the node leads to and what leads to it. That an operation triggers a
 * determination or validation is said once, on the card of the operation: the
 * other card has the operation among its trigger conditions.
 */
function relationsOf(view: View, node: FlowNode): Relation[] {
  const { edges } = view.graph;
  const relation = (edge: FlowEdge, source: FlowNode, leading: boolean): Relation => ({
    verb: VERBS[verbOf(edge, source)][leading ? 0 : 1],
    id: leading ? edge.to : edge.from,
    note: edge.kind === "writes" ? edge.label : edge.label.startsWith("always") ? "always" : "",
  });
  const leading = edges.filter((edge) => edge.from === node.id).map((edge) => relation(edge, node, true));
  const following = edges
    .filter((edge) => edge.to === node.id && edge.from !== node.id && edge.kind !== "triggers")
    .flatMap((edge) => {
      const source = view.nodeOf(edge.from);
      return source ? [relation(edge, source, false)] : [];
    });
  return [...leading, ...following];
}

function verbOf(edge: FlowEdge, source: FlowNode): keyof typeof VERBS {
  if (edge.kind !== "executes") {
    return "triggers";
  }
  return DECLARING.includes(source.kind) ? "runs" : "calls";
}

/** The relations as rows: a verb, and the names it applies to. A name selects the card it names. */
function relationList(view: View, relations: Relation[], owner: FlowEntity): HTMLElement {
  const item = ({ id, note }: Relation): HTMLElement => {
    const name = button(
      "link relation-ref",
      view.nameFrom(id, owner),
      "Show this element on the map",
      (event) => {
        event.stopPropagation();
        view.selection.select(id);
      },
    );
    name.dataset.ref = id;
    // `Entity~name` may wrap behind the tilde, not in the middle of a word.
    const [entity, own] = name.textContent.split("~");
    if (own !== undefined) {
      name.replaceChildren(`${entity}~`, document.createElement("wbr"), own);
    }
    return h("span", "relation", name, note !== "" && h("span", "relation-note", `(${note})`));
  };
  return h(
    "dl",
    "relations",
    ...VERB_ORDER.flatMap((verb) => {
      const items = relations.filter((candidate) => candidate.verb === verb);
      return items.length > 0 ? [h("dt", "", verb), h("dd", "", ...items.map(item))] : [];
    }),
  );
}
