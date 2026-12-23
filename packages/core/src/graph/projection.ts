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
import { isNamed, pick, sameName, type Named } from "../model";
import type { FlowBase } from "./types";

/**
 * What a base entity offers to a projection or an interface: everything that
 * is not internal. If the base is itself an interface, that is what it exposes.
 */
export type Exposable =
  Operation | Association | Action | DetermineAction | DraftAction | Prepare | BusinessEvent | Use;

function exposable(entity: Entity): Exposable[] {
  return entity.elements.filter((element): element is Exposable => {
    switch (element.kind) {
      case "operation":
      case "action":
      case "determineAction":
        return !element.internal;
      case "association":
        return element.create && !element.internal;
      case "use":
        return element.create || element.target !== "association";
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
  if (candidate.kind === "use") {
    const name = candidate.alias ?? candidate.name;
    return (
      candidate.target === use.target &&
      sameName(use.name.text, name.text) &&
      (use.target !== "association" || use.create)
    );
  }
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

/** The element of the base entity that an `extend` statement adds to. */
export function extendedElementOf(base: Entity, element: Named): Named | undefined {
  return base.elements
    .filter(isNamed)
    .find((candidate) => candidate.kind === element.kind && sameName(candidate.name.text, element.name.text));
}

const isEvent = (element: Exposable): boolean =>
  element.kind === "event" || (element.kind === "use" && element.target === "event");

function describe(element: Exclude<Exposable, BusinessEvent>): string {
  switch (element.kind) {
    case "use": {
      const name = (element.alias ?? element.name).text;
      return element.target === "association"
        ? `create by ${name}`
        : element.target === "action" || element.target === "function"
          ? `${element.target} ${name}`
          : element.target;
    }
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

/** The base entity of an entity. A projection or an interface leaves parts of it out; an extension only adds. */
export function baseOf(entity: Entity, base: Entity, baseUri: string): FlowBase {
  const uses = pick(entity, "use");
  return {
    name: base.name.text,
    location: { uri: baseUri, range: base.name.range },
    notExposed: (entity.extends ? [] : exposable(base))
      // Events are raised by the base whether or not a projection names them: they are not listed.
      .filter((candidate): candidate is Exclude<Exposable, BusinessEvent> => !isEvent(candidate))
      .filter((candidate) => !uses.some((use) => exposes(use, candidate)))
      .map((candidate) => ({
        label: describe(candidate),
        location: { uri: baseUri, range: candidate.name.range },
      })),
  };
}
