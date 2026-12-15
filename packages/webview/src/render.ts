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
  accepts: (node: FlowNode) => boolean;
}

interface Section {
  title: string;
  children: Child[];
}

interface Lane {
  title: string;
  note: string;
  draftOnly?: boolean;
  /** The groups are the steps of the save sequence: they are numbered, and the save itself follows. */
  saveSequence?: boolean;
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
      { title: "Operations", accepts: byKind("operation", "association") },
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
    saveSequence: true,
    groups: [
      { title: "Finalize: determinations on save", accepts: (node) => node.lane === "finalize" },
      { title: "Check before save: validations", accepts: byKind("validation") },
    ],
  },
];

const SAVE_OPTIONS: Record<FlowEntity["save"], string> = {
  managed: "Managed save",
  additional: "Managed save, then the additional save in save_modified",
  unmanaged: "Unmanaged save in save_modified",
};

type SaveStep = "finalize" | "checkBeforeSave" | "adjustNumbers" | "save" | "cleanup";

/** The step of the save sequence in which each method of the saver class runs. */
const SAVER_METHODS: Record<string, SaveStep> = {
  finalize: "finalize",
  check_before_save: "checkBeforeSave",
  adjust_numbers: "adjustNumbers",
  save: "save",
  save_modified: "save",
  cleanup: "cleanup",
  cleanup_finalize: "cleanup",
};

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

/** The pinned card of each view. It is the only state of a view and survives a refresh of the same BDEF. */
const pins = new WeakMap<HTMLElement, { uri: string; id: string }>();

/** Renders the flow map into `root`. */
export function renderFlowMap(root: HTMLElement, { graph, findings }: FlowMapResult, post: Post): void {
  if (!graph.supported) {
    renderMessage(
      root,
      `Flow maps cover managed, unmanaged and projection behavior definitions. This one is of type ${graph.implementationType}.`,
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
  const root0 = graph.entities[0] as FlowEntity;
  const isDraft = (node: FlowNode): boolean => node.kind === "draftAction" || node.kind === "prepare";
  const isEvent = (node: FlowNode): boolean => node.kind === "event";
  const projection = graph.projection;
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
  const owners = new Map(
    graph.entities.flatMap((entity) => entity.nodes.map((node) => [node.id, { entity, node }] as const)),
  );
  /** The name of a node as the BDEF writes it from another entity: `Child~name`. */
  const nameFrom = (id: string, from: FlowEntity): string => {
    const target = owners.get(id);
    if (!target) {
      return "?";
    }
    return target.entity === from
      ? target.node.name
      : `${target.entity.alias ?? target.entity.name}~${target.node.name}`;
  };
  const findingsOf = (node: FlowNode): Finding[] =>
    findings.filter(
      (finding) =>
        finding.anchor.start.line === node.location.range.start.line &&
        finding.anchor.start.character === node.location.range.start.character,
    );
  const cards = new Map<string, HTMLElement>();
  const pin = pins.get(root);
  let pinned = pin?.uri === graph.uri ? pin.id : undefined;
  const setPinned = (id: string | undefined): void => {
    pinned = id;
    if (id === undefined) {
      pins.delete(root);
    } else {
      pins.set(root, { uri: graph.uri, id });
    }
    highlight(pinned);
  };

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

  const card = (node: FlowNode, owner: FlowEntity): HTMLElement => {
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
            h("li", `lead lead-${edge.kind}`, `\u2192 ${nameFrom(edge.to, owner)} (${edge.label})`),
          ),
        ),
      node.handler && handlerLink(node.handler),
      node.handlerState === "missing" && h("div", "handler-missing", "No handler method found"),
      node.base && link("declared in the base BDEF", node.base, "link handler"),
      ...(node.raisedIn ?? []).map((raise) =>
        link(`raised in ${raise.className}~${raise.method}`, raise.location, "link handler"),
      ),
      // Only a statement about what was read: another include of the class may raise the event.
      node.raisedIn?.length === 0 &&
        owner.poolState === "resolved" &&
        h("div", "not-raised", "No RAISE ENTITY EVENT found in the sources read"),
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
    const togglePin = (): void => setPinned(pinned === node.id ? undefined : node.id);
    element.addEventListener("click", togglePin);
    element.addEventListener("keydown", (event) => {
      if (event.target === element && (event.key === "Enter" || event.key === " ")) {
        event.preventDefault();
        togglePin();
      }
    });
    cards.set(node.id, element);
    return element;
  };

  const lane = (definition: Lane, entity: FlowEntity): HTMLElement | false => {
    if (definition.draftOnly && !graph.draft) {
      return false;
    }
    if (definition.draftOnly && entity !== root0 && !entity.nodes.some((node) => isDraft(node))) {
      return h(
        "div",
        "lane",
        h("h3", "", definition.title),
        h("p", "lane-note", `Draft actions and Prepare are declared on ${root0.alias ?? root0.name}.`),
      );
    }
    const groups = definition.groups.map((group): Section => ({
      title: group.title,
      children: entity.nodes.filter(group.accepts).map((node) => card(node, entity)),
    }));
    if (projection) {
      // A projection has no save sequence of its own and shows only what it exposes.
      const exposed = definition.saveSequence
        ? [{ title: "Events", children: entity.nodes.filter(isEvent).map((node) => card(node, entity)) }]
        : groups;
      return h(
        "div",
        "lane",
        h("h3", "", definition.title),
        h("p", "lane-note", definition.saveSequence ? "Runs in the base business object." : definition.note),
        ...exposed
          .filter(({ children }) => children.length > 0)
          .map(({ title, children }) => h("section", "group", h("h4", "", title), ...children)),
      );
    }
    const sections = definition.saveSequence ? saveSequence(groups, entity) : groups;
    return h(
      "div",
      "lane",
      h("h3", "", definition.title),
      h("p", "lane-note", definition.note),
      ...sections.map(({ title, children }) =>
        h(
          "section",
          "group",
          h("h4", "", title),
          ...(children.length > 0 ? children : [h("p", "none", "None")]),
        ),
      ),
    );
  };

  /** Completes the save lane: numbered steps, each with the saver methods that run in it. */
  const saveSequence = (groups: Section[], entity: FlowEntity): Section[] => {
    const savers = (step: SaveStep): Child[] => {
      const methods = entity.saverMethods.filter(
        (saver) => (SAVER_METHODS[saver.method.toLowerCase()] ?? "save") === step,
      );
      return methods.length > 0
        ? [
            h(
              "div",
              "chips",
              ...methods.map((saver) => link(saver.method, saver.location, "link chip saver")),
            ),
          ]
        : [];
    };
    const [finalize, checkBeforeSave] = groups as [Section, Section];
    const adjustNumbers = [
      ...(entity.numbering === "late"
        ? [h("p", "none", "Late numbering: the final keys are assigned here.")]
        : []),
      ...savers("adjustNumbers"),
    ];
    const save =
      graph.implementationType === "unmanaged" ? "Save by the saver class" : SAVE_OPTIONS[entity.save];
    const cleanup = savers("cleanup");
    const steps: Section[] = [
      { title: finalize.title, children: [...finalize.children, ...savers("finalize")] },
      { title: checkBeforeSave.title, children: [...checkBeforeSave.children, ...savers("checkBeforeSave")] },
      ...(adjustNumbers.length > 0 ? [{ title: "Adjust numbers", children: adjustNumbers }] : []),
      {
        title: "Save",
        children: [
          h("p", "none", save),
          ...savers("save"),
          ...entity.nodes.filter((node) => node.lane === "save").map((node) => card(node, entity)),
        ],
      },
      ...(cleanup.length > 0 ? [{ title: "Cleanup", children: cleanup }] : []),
    ];
    return steps.map((step, index) => ({ ...step, title: `${index + 1}. ${step.title}` }));
  };

  /** Projections: the base entity and what is left out of it, or what to open to find out. */
  const baseOf = (model: FlowEntity): HTMLElement | false => {
    if (model.base) {
      const { name, location, notExposed } = model.base;
      return h(
        "div",
        "base",
        h("span", "base-label", "Projection of"),
        link(name, location, "link base-entity"),
        h("span", "base-label", notExposed.length > 0 ? "Not exposed:" : "Everything it offers is exposed."),
        ...notExposed.map((element) => link(element.label, element.location, "link chip not-exposed")),
      );
    }
    // The base is found through the projection views, then in the base BDEF. Say which one is missing.
    const isRoot = model === root0;
    const hint = !projection?.viewFound
      ? isRoot && `Open the data definition ${model.name} to compare this projection with its base.`
      : !projection.baseFound
        ? isRoot &&
          `Open the behavior definition ${projection.base} to see what this projection does not expose.`
        : !isRoot && `Open the data definition ${model.name} to compare this entity with its base.`;
    return hint ? h("p", "hint", hint) : false;
  };

  /** The fields the BDEF and the handlers name: what each one triggers and which handlers write it. */
  const fieldTable = (model: FlowEntity): HTMLElement => {
    const references = (ids: string[]): Child[] =>
      ids.map((id) =>
        button("link field-ref", nameFrom(id, model), "Show this element on the map", () => {
          setPinned(id);
          show(cards.get(id));
        }),
      );
    const cell = (...children: Child[]): HTMLElement => h("td", "", ...children);
    return h(
      "section",
      "fields",
      h("h4", "", "Fields"),
      h("p", "lane-note", "Fields that the behavior definition or a handler method names."),
      h(
        "table",
        "",
        h(
          "thead",
          "",
          h(
            "tr",
            "",
            ...["Field", "Characteristics", "Triggers", "Written by"].map((title) => h("th", "", title)),
          ),
        ),
        h(
          "tbody",
          "",
          ...model.fields.map((field) =>
            h(
              "tr",
              "",
              cell(field.location ? link(field.name, field.location, "link field-name") : field.name),
              cell(...field.characteristics.map((characteristic) => h("span", "chip badge", characteristic))),
              cell(...references(field.triggers)),
              cell(...references(field.writtenBy)),
            ),
          ),
        ),
      ),
    );
  };

  const sections = new Map<FlowEntity, HTMLElement>();
  const entity = (model: FlowEntity): HTMLElement => {
    const pool = model.implementationClass?.toUpperCase();
    const hints: Record<FlowEntity["poolState"], string> = {
      none: "",
      resolved: "",
      unresolved: `Open ${pool} to link handler methods.`,
      partial: `Open the Local Types of ${pool} to link handler methods.`,
    };
    const section = h(
      "section",
      "entity",
      h(
        "header",
        "entity-head",
        link(model.alias ?? model.name, model.location, "link entity-title"),
        model.alias !== undefined && h("span", "entity-name", model.name),
        pool !== undefined && h("span", `chip pool pool-${model.poolState}`, pool),
        // The handler link below says the same once the pool is known.
        model.numbering === "early" &&
          !model.entityHandlers.some((handler) => handler.label.startsWith("early numbering")) &&
          h("span", "chip badge", "early numbering"),
        ...model.entityHandlers.map((handler) =>
          link(handler.label, handler.handler.location, "link chip entity-handler"),
        ),
      ),
      model.characteristics.length > 0 && h("p", "characteristics", model.characteristics.join(" \u00b7 ")),
      hints[model.poolState] !== "" && h("p", "hint", hints[model.poolState]),
      projection !== undefined && baseOf(model),
      h("div", "lanes", ...LANES.map((definition) => lane(definition, model))),
      model.fields.length > 0 && fieldTable(model),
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
    sections.set(model, section);
    return section;
  };

  const button = (className: string, text: string, title: string, onClick: () => void): HTMLButtonElement => {
    const element = h("button", className, text);
    element.type = "button";
    element.title = title;
    element.addEventListener("click", onClick);
    return element;
  };
  const show = (element: Element | null | undefined): void =>
    element?.scrollIntoView({ block: "start", behavior: "smooth" });
  const entities = graph.entities.map(entity);
  const count = `${findings.length} finding${findings.length === 1 ? "" : "s"}`;
  root.replaceChildren(
    h(
      "header",
      "top",
      h("h1", "", root0.alias ?? root0.name),
      h("span", "chip", graph.implementationType),
      graph.draft && h("span", "chip", graph.collaborativeDraft ? "collaborative draft" : "draft"),
      graph.strict && h("span", "chip", "strict"),
      graph.entities.length > 1 &&
        h(
          "nav",
          "jump",
          ...graph.entities.map((model) =>
            button("link jump-to", model.alias ?? model.name, "Scroll to this entity", () =>
              show(sections.get(model)),
            ),
          ),
        ),
      findings.length > 0
        ? button("link summary has-findings", count, "Scroll to the first finding", () =>
            show(root.querySelector(".finding")?.closest(".card")),
          )
        : h("span", "summary", count),
      button("refresh", "Refresh", "Analyze again and read the behavior pool again", () =>
        post({ type: "refresh" }),
      ),
    ),
    ...entities,
  );
  if (pinned !== undefined && !cards.has(pinned)) {
    setPinned(undefined);
  }
  highlight(pinned);
  // Assigned, not added: every render replaces the handler of the one before.
  root.onclick = (event) => {
    if (event.target === root) {
      setPinned(undefined);
    }
  };
}
