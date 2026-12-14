import type {
  Finding,
  FlowEdge,
  FlowEntity,
  FlowHandler,
  FlowLocation,
  FlowMapResult,
  FlowNode,
} from "@rap-lens/core";
import type { ViewMessage } from "./messages";

type Post = (message: ViewMessage) => void;
type Child = Node | string | false | undefined;

interface Group {
  title: string;
  accepts(node: FlowNode): boolean;
}

interface Lane {
  title: string;
  note: string;
  draftOnly?: boolean;
  groups: Group[];
}

const byKind =
  (...kinds: FlowNode["kind"][]) =>
  (node: FlowNode): boolean =>
    kinds.includes(node.kind) && node.lane !== "finalize";

const LANES: readonly Lane[] = [
  {
    title: "Interaction",
    note: "Runs with each modify request, before anything is saved.",
    groups: [
      { title: "Operations", accepts: byKind("operation") },
      { title: "Actions and functions", accepts: byKind("action", "function", "determineAction") },
      { title: "Determinations on modify", accepts: byKind("determination") },
    ],
  },
  {
    title: "Draft",
    note: "Prepare checks the draft before it is activated.",
    draftOnly: true,
    groups: [
      { title: "Draft actions", accepts: byKind("draftAction") },
      { title: "Prepare", accepts: byKind("prepare") },
    ],
  },
  {
    title: "Save sequence",
    note: "Runs once per save, in this order.",
    groups: [
      { title: "1. Finalize: determinations on save", accepts: (node) => node.lane === "finalize" },
      { title: "2. Check before save: validations", accepts: byKind("validation") },
    ],
  },
];

const KIND_LABELS: Record<FlowNode["kind"], string> = {
  operation: "operation",
  action: "action",
  function: "function",
  determination: "determination",
  validation: "validation",
  determineAction: "determine action",
  draftAction: "draft action",
  prepare: "determine action",
};

function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className: string,
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  element.className = className;
  element.append(
    ...children.filter((child): child is Node | string => child !== false && child !== undefined),
  );
  return element;
}

export function renderMessage(root: HTMLElement, text: string): void {
  root.replaceChildren(h("p", "message", text));
}

/** Renders the flow map into `root`. The view keeps no state besides the pinned card. */
export function renderFlowMap(root: HTMLElement, { graph, findings }: FlowMapResult, post: Post): void {
  if (!graph.supported) {
    renderMessage(
      root,
      `Flow maps cover managed, unmanaged and abstract behavior definitions. This one is of type ${graph.implementationType}.`,
    );
    return;
  }
  if (graph.entities.length === 0) {
    renderMessage(
      root,
      "No entity found yet. The map appears once the behavior definition has a 'define behavior for' block.",
    );
    return;
  }
  const link = (text: string, location: FlowLocation, className = "link"): HTMLButtonElement => {
    const button = h("button", className, text);
    button.type = "button";
    button.title = "Show in editor";
    button.addEventListener("click", (event) => {
      event.stopPropagation();
      post({ type: "reveal", location });
    });
    return button;
  };
  const handlerLink = (handler: FlowHandler): HTMLButtonElement =>
    link(`${handler.className}~${handler.method}`, handler.location, "link handler");
  const names = new Map(
    graph.entities.flatMap((entity) => entity.nodes.map((node) => [node.id, node.name] as const)),
  );
  const findingsOf = (node: FlowNode): Finding[] =>
    findings.filter(
      (finding) =>
        finding.anchor.start.line === node.location.range.start.line &&
        finding.anchor.start.character === node.location.range.start.character,
    );
  const cards = new Map<string, HTMLElement>();
  let pinned: string | undefined;

  const highlight = (id: string | undefined): void => {
    const related = new Map<string, string[]>();
    const note = (other: string, text: string): void =>
      void related.set(other, [...(related.get(other) ?? []), text]);
    for (const edge of id ? graph.edges : []) {
      if (edge.from === id && edge.to !== id) {
        note(edge.to, `\u2190 ${edge.label}`);
      } else if (edge.to === id && edge.from !== id) {
        note(edge.from, `${edge.label} \u2192`);
      }
    }
    for (const [cardId, card] of cards) {
      card.classList.toggle("is-active", cardId === id);
      card.classList.toggle("is-related", related.has(cardId));
      card.classList.toggle("is-dim", id !== undefined && cardId !== id && !related.has(cardId));
      (card.querySelector(".relation") as HTMLElement).textContent = (related.get(cardId) ?? []).join(", ");
    }
  };

  const card = (node: FlowNode): HTMLElement => {
    const outgoing = graph.edges.filter(
      (edge: FlowEdge) => edge.from === node.id && edge.kind !== "triggers",
    );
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
            h("li", `lead lead-${edge.kind}`, `\u2192 ${names.get(edge.to) ?? "?"} (${edge.label})`),
          ),
        ),
      node.handler && handlerLink(node.handler),
      node.handlerState === "missing" && h("div", "handler-missing", "No handler method found"),
      ...findingsOf(node).map((finding) =>
        link(
          `${finding.ruleId}: ${finding.message}`,
          { uri: finding.uri, range: finding.range },
          `link finding severity-${finding.severity}`,
        ),
      ),
    );
    element.tabIndex = 0;
    element.addEventListener("mouseenter", () => highlight(node.id));
    element.addEventListener("mouseleave", () => highlight(pinned));
    element.addEventListener("focusin", () => highlight(node.id));
    element.addEventListener("focusout", () => highlight(pinned));
    element.addEventListener("click", () => {
      pinned = pinned === node.id ? undefined : node.id;
      highlight(pinned);
    });
    cards.set(node.id, element);
    return element;
  };

  const lane = (definition: Lane, entity: FlowEntity): HTMLElement | false => {
    if (definition.draftOnly && !graph.draft) {
      return false;
    }
    const groups = definition.groups.map((group) => {
      const nodes = entity.nodes.filter(group.accepts);
      return h(
        "section",
        "group",
        h("h4", "", group.title),
        ...(nodes.length > 0 ? nodes.map(card) : [h("p", "none", "None")]),
      );
    });
    const save =
      definition.title === "Save sequence" &&
      h(
        "section",
        "group",
        h("h4", "", "3. Save"),
        entity.saverMethods.length > 0
          ? h("div", "chips", ...entity.saverMethods.map(handlerLink))
          : h(
              "p",
              "none",
              graph.implementationType === "managed" ? "Managed save" : "Save by the implementation class",
            ),
      );
    return h(
      "div",
      "lane",
      h("h3", "", definition.title),
      h("p", "lane-note", definition.note),
      ...groups,
      save,
    );
  };

  const entity = (model: FlowEntity): HTMLElement => {
    const pool = model.implementationClass?.toUpperCase();
    const hints: Record<FlowEntity["poolState"], string> = {
      none: "",
      resolved: "",
      unresolved: `Open ${pool} to link handler methods.`,
      partial: `Open the Local Types of ${pool} to link handler methods.`,
    };
    return h(
      "section",
      "entity",
      h(
        "header",
        "entity-head",
        link(model.alias ?? model.name, model.location, "link entity-title"),
        model.alias !== undefined && h("span", "entity-name", model.name),
        pool !== undefined && h("span", `chip pool pool-${model.poolState}`, pool),
        ...model.guards.map((guard) => link(guard.label, guard.handler.location, "link chip guard")),
      ),
      hints[model.poolState] !== "" && h("p", "hint", hints[model.poolState]),
      h("div", "lanes", ...LANES.map((definition) => lane(definition, model))),
      model.sideEffects.length > 0 &&
        h(
          "section",
          "side-effects",
          h("h4", "", "Side effects"),
          ...model.sideEffects.map((effect) =>
            link(`${effect.when} \u2192 ${effect.then}`, effect.location, "link side-effect"),
          ),
        ),
    );
  };

  const refresh = h("button", "refresh", "Refresh");
  refresh.type = "button";
  refresh.addEventListener("click", () => post({ type: "refresh" }));
  const root0 = graph.entities[0] as FlowEntity;
  root.replaceChildren(
    h(
      "header",
      "top",
      h("h1", "", root0.alias ?? root0.name),
      h("span", "chip", graph.implementationType),
      graph.draft && h("span", "chip", "draft"),
      graph.strict && h("span", "chip", "strict"),
      h(
        "span",
        `summary${findings.length > 0 ? " has-findings" : ""}`,
        `${findings.length} finding${findings.length === 1 ? "" : "s"}`,
      ),
      refresh,
    ),
    ...graph.entities.map(entity),
  );
  root.addEventListener("click", (event) => {
    if (event.target === root) {
      pinned = undefined;
      highlight(undefined);
    }
  });
}
