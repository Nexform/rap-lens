import type { FlowNode } from "@rap-lens/core";
import { h } from "./dom";

const KINDS: [FlowNode["kind"], string][] = [
  ["operation", "operation"],
  ["action", "action, function"],
  ["determination", "determination"],
  ["validation", "validation"],
  ["prepare", "draft"],
  ["event", "event"],
];

/** How to read the map. Short, because the map should explain itself; this is for the first visit. */
export function helpPanel(): HTMLElement {
  const row = (term: string, ...text: (Node | string)[]): HTMLElement[] => [
    h("dt", "", term),
    h("dd", "", ...text),
  ];
  return h(
    "section",
    "help",
    h(
      "dl",
      "",
      ...row(
        "Lanes",
        "An entity is read from left to right: what runs with each modify request, what the draft ",
        "determine action Prepare checks, and the save sequence in its order.",
      ),
      ...row(
        "Cards",
        ...KINDS.map(([kind, label]) => h("span", `legend kind-${kind}`, label)),
        "The name opens the declaration in the behavior definition, the gray line below the handler method.",
      ),
      ...row("on", "The trigger conditions: operations and fields, as the behavior definition lists them."),
      ...row(
        "runs",
        "What a determine action or Prepare executes, as the behavior definition lists it. The other card says ",
        h("em", "", "run by"),
        ".",
      ),
      ...row(
        "triggers",
        "An operation meets a trigger condition, or a handler method writes a trigger field with EML; the ",
        "row then names the field. The other card says ",
        h("em", "", "triggered by"),
        ".",
      ),
      ...row(
        "calls",
        "A handler method executes an action with EML. The other card says ",
        h("em", "", "called by"),
        ". What comes from handler methods is known only where the behavior pool was read, and only for ",
        "static EML.",
      ),
      ...row(
        "Select",
        "Point at a card to light up what it is related to. Click it to keep that; click it again, or ",
        "the empty background, to let go. A name in a row selects that card.",
      ),
      ...row("Filter", "Press / and type: the map shows only what contains every word. Esc clears."),
    ),
  );
}
