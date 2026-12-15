import type { FlowEntity, FlowNode } from "@rap-lens/core";
import { h } from "./dom";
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

/** One element of the behavior definition: what it is, when it runs, what it leads to and where its code is. */
export function card(view: View, node: FlowNode, owner: FlowEntity): HTMLElement {
  const { graph, link } = view;
  const outgoing = graph.edges.filter((edge) => edge.from === node.id && edge.kind !== "triggers");
  const element = h(
    "article",
    `card kind-${node.kind}`,
    h(
      "header",
      "card-head",
      link(node.name, node.location, "link card-title"),
      h("span", "kind", KIND_LABELS[node.kind]),
      h("span", "relation"),
    ),
    node.triggers.length > 0 &&
      h("div", "chips", ...node.triggers.map((trigger) => h("span", "chip", trigger))),
    node.badges.length > 0 &&
      h("div", "chips", ...node.badges.map((badge) => h("span", "chip badge", badge))),
    outgoing.length > 0 &&
      h(
        "ul",
        "leads",
        ...outgoing.map((edge) =>
          h("li", `lead lead-${edge.kind}`, `\u2192 ${view.nameFrom(edge.to, owner)} (${edge.label})`),
        ),
      ),
    node.handler &&
      link(`${node.handler.className}~${node.handler.method}`, node.handler.location, "link handler"),
    node.handlerState === "missing" && h("div", "handler-missing", "No handler method found"),
    node.base && link("declared in the base BDEF", node.base, "link handler"),
    ...(node.raisedIn ?? []).map((raise) =>
      link(`raised in ${raise.className}~${raise.method}`, raise.location, "link handler"),
    ),
    // Only a statement about what was read: another include of the class may raise the event.
    node.raisedIn?.length === 0 &&
      owner.poolState === "resolved" &&
      h("div", "not-raised", "No RAISE ENTITY EVENT found in the sources read"),
    ...view
      .findingsOf(node)
      .map((finding) =>
        link(
          `${finding.ruleId}: ${finding.message}`,
          { uri: finding.uri, range: finding.range },
          `link finding severity-${finding.severity}`,
        ),
      ),
  );
  view.selection.attach(node.id, element);
  return element;
}
