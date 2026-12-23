import type { FlowEntity, FlowNode } from "@rap-lens/core";
import { card } from "./card";
import { h, type Child } from "./dom";
import type { View } from "./view";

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

const isDraft = (node: FlowNode): boolean => node.kind === "draftAction" || node.kind === "prepare";
const isEvent = (node: FlowNode): boolean => node.kind === "event";

/** The lanes of one entity: interaction, draft and the save sequence, each with its cards. */
export function lanes(view: View, entity: FlowEntity): HTMLElement {
  const parts = LANES.map((definition) => lane(view, definition, entity)).filter((part) => part !== false);
  // The style sheet lays out as many columns as there are lanes, and one column where they do not fit.
  return h("div", `lanes lanes-${parts.length}`, ...parts);
}

function lane(view: View, definition: Lane, entity: FlowEntity): HTMLElement | false {
  const { graph, rootEntity } = view;
  if (definition.draftOnly && !graph.draft) {
    return false;
  }
  if (definition.draftOnly && entity !== rootEntity && !entity.nodes.some((node) => isDraft(node))) {
    return h(
      "div",
      "lane",
      h("h3", "", definition.title),
      h(
        "p",
        "lane-note",
        `Draft actions and Prepare are declared on ${rootEntity.alias ?? rootEntity.name}.`,
      ),
    );
  }
  const cardsOf = (accepts: Group["accepts"]): Child[] =>
    entity.nodes.filter(accepts).map((node) => card(view, node, entity));
  const groups = definition.groups.map((group): Section => ({
    title: group.title,
    children: cardsOf(group.accepts),
  }));
  if (graph.projection) {
    // A projection or an interface shows only what it exposes. It has no save sequence of its own: of
    // that lane only the events are left, if it exposes any.
    const exposed = (
      definition.saveSequence ? [{ title: "Events", children: cardsOf(isEvent) }] : groups
    ).filter(({ children }) => children.length > 0);
    if (definition.saveSequence && exposed.length === 0) {
      return false;
    }
    return h(
      "div",
      "lane",
      h("h3", "", definition.title),
      h("p", "lane-note", definition.saveSequence ? "Runs in the base business object." : definition.note),
      ...exposed.map(({ title, children }) => h("section", "group", h("h4", "", title), ...children)),
    );
  }
  const sections = definition.saveSequence ? saveSequence(view, groups, entity) : groups;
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
}

/** Completes the save lane: numbered steps, each with the saver methods that run in it. */
function saveSequence(view: View, groups: Section[], entity: FlowEntity): Section[] {
  const savers = (step: SaveStep): Child[] => {
    const methods = entity.saverMethods.filter(
      (saver) => (SAVER_METHODS[saver.method.toLowerCase()] ?? "save") === step,
    );
    return methods.length > 0
      ? [
          h(
            "div",
            "chips",
            ...methods.map((saver) => view.link(saver.method, saver.location, "link chip saver")),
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
    view.graph.implementationType === "unmanaged" ? "Save by the saver class" : SAVE_OPTIONS[entity.save];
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
        ...entity.nodes.filter((node) => node.lane === "save").map((node) => card(view, node, entity)),
      ],
    },
    ...(cleanup.length > 0 ? [{ title: "Cleanup", children: cleanup }] : []),
  ];
  return steps.map((step, index) => ({ ...step, title: `${index + 1}. ${step.title}` }));
}
