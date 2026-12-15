import type {
  Action,
  Association,
  BusinessEvent,
  DetermineAction,
  DraftAction,
  Entity,
  Operation,
  Prepare,
  Use,
} from "../bdef/ast";
import { pick, sameName } from "../model";
import type { FlowBase } from "./types";

/** What a base entity offers to a projection: everything that is not internal. */
export type Exposable =
  Operation | Association | Action | DetermineAction | DraftAction | Prepare | BusinessEvent;

function exposable(entity: Entity): Exposable[] {
  return entity.elements.filter((element): element is Exposable => {
    switch (element.kind) {
      case "operation":
      case "action":
      case "determineAction":
        return !element.internal;
      case "association":
        return element.create && !element.internal;
      case "draftAction":
      case "prepare":
      case "event":
        return true;
      default:
        return false;
    }
  });
}

/** True if the `use` statement exposes the base element. */
function exposes(use: Use, candidate: Exposable): boolean {
  const named = sameName(use.name.text, candidate.name.text);
  switch (use.target) {
    case "create":
    case "update":
    case "delete":
      return candidate.kind === "operation" && candidate.operation === use.target;
    case "association":
      return candidate.kind === "association" && use.create && named;
    case "function":
      return candidate.kind === "action" && candidate.flavor === "function" && named;
    case "event":
      return candidate.kind === "event" && named;
    case "action":
      // Determine actions and draft actions are exposed with `use action` as well.
      return (
        named &&
        (candidate.kind === "determineAction" ||
          candidate.kind === "draftAction" ||
          candidate.kind === "prepare" ||
          (candidate.kind === "action" && candidate.flavor === "action"))
      );
  }
}

/** The element of the base entity that a `use` statement exposes, if the base offers it. */
export function baseElementOf(base: Entity, use: Use): Exposable | undefined {
  return exposable(base).find((candidate) => exposes(use, candidate));
}

function describe(element: Exclude<Exposable, BusinessEvent>): string {
  switch (element.kind) {
    case "operation":
      return element.operation;
    case "association":
      return `create by ${element.name.text}`;
    case "action":
      return `${element.flavor} ${element.name.text}`;
    case "determineAction":
      return `determine action ${element.name.text}`;
    case "draftAction":
      return `draft action ${element.name.text}`;
    case "prepare":
      return `draft determine action ${element.name.text}`;
  }
}

/** The base entity of a projection entity, with the operations and actions the projection leaves out. */
export function baseOf(entity: Entity, base: Entity, baseUri: string): FlowBase {
  const uses = pick(entity, "use");
  return {
    name: base.name.text,
    location: { uri: baseUri, range: base.name.range },
    notExposed: exposable(base)
      // Events are raised by the base whether or not a projection names them: they are not listed.
      .filter((candidate): candidate is Exclude<Exposable, BusinessEvent> => candidate.kind !== "event")
      .filter((candidate) => !uses.some((use) => exposes(use, candidate)))
      .map((candidate) => ({
        label: describe(candidate),
        location: { uri: baseUri, range: candidate.name.range },
      })),
  };
}
