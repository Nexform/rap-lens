import type { HandlerMethod } from "../abap/pool";
import type { Element, Entity, Triggers, Use } from "../bdef/ast";
import { isNamed, type BusinessObject, type Named } from "../model";
import { baseElementOf, extendedElementOf, type Exposable } from "./projection";
import type { FlowHandler, FlowLane, FlowNode, FlowNodeKind } from "./types";

/** Boolean properties of elements that are shown as a badge of the same name. */
const FLAGS = ["extend", "internal", "static", "factory", "repeatable", "precheck", "optimized"];
/** The names of the draft actions are fixed, so a projection can be read without its base. */
const DRAFT_ACTIONS = ["edit", "activate", "discard", "resume"];

/** True for what the map shows as a card: every named element, and associations only for their create. */
export function isNode(element: Element): element is Named {
  const isAssociation =
    element.kind === "association" || (element.kind === "use" && element.target === "association");
  return isNamed(element) && !(isAssociation && !element.create);
}

/** Stable as long as the element keeps its entity, its kind and its name. */
export function nodeId(entityIndex: number, element: Named): string {
  return `${entityIndex}:${element.kind}:${element.name.text.toLowerCase()}`;
}

export function toHandler(handler: HandlerMethod): FlowHandler {
  return {
    className: handler.className,
    method: handler.method.text,
    location: { uri: handler.uri, range: handler.implementation ?? handler.method.range },
  };
}

/** The base BDEF and the base entity of an entity, as far as it has one and it is known. */
export interface BaseContext {
  uri: string;
  entity: Entity | undefined;
}

export function nodeOf(
  bo: BusinessObject,
  entity: Entity,
  element: Named,
  id: string,
  base: BaseContext,
): FlowNode {
  const handler = bo.handlerFor(entity, element);
  const expected =
    element.kind === "determination" ||
    element.kind === "validation" ||
    (element.kind === "action" && !element.default) ||
    (element.kind === "draftAction" && element.additionalImplementation) ||
    (element.kind === "use" && element.augment);
  const state = bo.poolFor(entity, element).state;
  const exposed = element.kind === "use" && base.entity ? baseElementOf(base.entity, element) : undefined;
  const extended = element.extend && base.entity ? extendedElementOf(base.entity, element) : undefined;
  const inBase = exposed ?? extended;
  const kind = element.kind === "use" ? kindOfUse(element, exposed) : kindOf(element);
  return {
    id,
    kind,
    name: element.name.text,
    lane: laneOf(element, kind),
    triggers: "triggers" in element ? describeTriggers(element.triggers) : [],
    badges: [...new Set([...badgesOf(element), ...(inBase ? badgesOf(inBase) : [])])],
    location: { uri: bo.source.uri, range: element.name.range },
    ...(inBase ? { base: { uri: base.uri, range: inBase.name.range } } : {}),
    handlerState: handler ? "found" : !expected ? "none" : state === "resolved" ? "missing" : "unknown",
    ...(handler ? { handler: toHandler(handler) } : {}),
    // A managed event is raised by the framework, together with the event it is declared on.
    ...(element.kind === "event" && !element.on
      ? {
          raisedIn: bo.raisesOf(entity, element).map((raise) => ({
            className: raise.className,
            method: raise.method,
            location: { uri: raise.uri, range: raise.range },
          })),
        }
      : {}),
  };
}

function kindOf(element: Exclude<Named, Use>): FlowNodeKind {
  return element.kind === "action" ? element.flavor : element.kind;
}

/** The kind of what a `use` statement exposes: from the base if it is known, else from the statement. */
function kindOfUse(use: Use, exposed: Exposable | undefined): FlowNodeKind {
  if (exposed) {
    return exposed.kind === "use" ? kindOfUse(exposed, undefined) : kindOf(exposed);
  }
  switch (use.target) {
    case "create":
    case "update":
    case "delete":
      return "operation";
    case "action": {
      const name = use.name.text.toLowerCase();
      return DRAFT_ACTIONS.includes(name) ? "draftAction" : name === "prepare" ? "prepare" : "action";
    }
    default:
      return use.target;
  }
}

function laneOf(element: Named, kind: FlowNodeKind): FlowLane {
  if (element.kind === "determination") {
    return element.timing === "save" ? "finalize" : "interaction";
  }
  switch (kind) {
    case "prepare":
      return "prepare";
    case "validation":
      return "checkBeforeSave";
    case "event":
      return "save";
    default:
      return "interaction";
  }
}

function describeTriggers(triggers: Triggers): string[] {
  return [
    ...(["create", "update", "delete"] as const).filter((operation) => triggers[operation]),
    ...triggers.fields.map((field) => `field ${field.text}`),
  ];
}

function badgesOf(element: Named): string[] {
  const properties: Record<string, unknown> = { ...element };
  const badges = FLAGS.filter((flag) => properties[flag] === true);
  for (const control of ["features", "authorization"]) {
    if (typeof properties[control] === "string") {
      badges.push(`${control}: ${properties[control]}`);
    }
  }
  if (element.kind === "draftAction" && element.additionalImplementation) {
    badges.push("additional implementation");
  }
  if (element.kind === "action") {
    badges.push(
      ...(element.parameter ? [`parameter ${element.parameter.text}`] : []),
      // `[ 0.. * ] $self` as the BDEF writes it: `[0..*] $self`.
      ...(element.result
        ? [
            `result ${element.result.replace(/\[([^\]]*)\]/, (_, inner: string) => `[${inner.replace(/\s+/g, "")}]`)}`,
          ]
        : []),
    );
  }
  if ("defaultFunction" in element) {
    badges.push(`default function ${element.defaultFunction.text}`);
  }
  if (element.kind === "use") {
    badges.push(
      ...(element.augment ? ["augment"] : []),
      ...(element.alias ? [`as ${element.alias.text}`] : []),
    );
  }
  if (element.kind === "event") {
    badges.push(
      ...(element.managed ? ["managed"] : []),
      ...(element.on ? [`on ${element.on.text}`] : []),
      ...(element.parameter ? [`parameter ${element.parameter.text}`] : []),
    );
  }
  return badges;
}
