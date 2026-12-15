import {
  parsePool,
  type EventRaise,
  type HandlerMethod,
  type HandlerTarget,
  type SaverMethod,
} from "./abap/pool";
import type { BdefDocument, BusinessEvent, Element, Entity } from "./bdef/ast";
import { parseBdef } from "./bdef/parser";
import type { SourceFile } from "./source";

/**
 * How much of an implementation class is known:
 * `none` no class is named, `unresolved` its source is not available,
 * `partial` source is available but holds no handler or saver class (for
 * example only the global class or the test classes include), `resolved`
 * handler classes were read.
 */
export type PoolState = "none" | "unresolved" | "partial" | "resolved";

export interface EntityPool {
  className?: string;
  state: PoolState;
  handlers: HandlerMethod[];
  saverMethods: SaverMethod[];
  eventRaises: EventRaise[];
}

/** Returns every available source text of a class; empty if the class is not reachable. */
export type PoolLookup = (className: string) => SourceFile[];

/** A parsed BDEF linked to the handler methods of its behavior pools. */
export interface BusinessObject {
  source: SourceFile;
  document: BdefDocument;
  poolFor(entity: Entity, element?: Element): EntityPool;
  handlerFor(entity: Entity, element: Element): HandlerMethod | undefined;
  /** Handlers of the entity as a whole: feature control, authorization, precheck, numbering, lock and read. */
  entityHandlersFor(entity: Entity): HandlerMethod[];
  /** The `RAISE ENTITY EVENT` statements for an event, in any implementation class of the BDEF. */
  raisesOf(entity: Entity, event: BusinessEvent): EventRaise[];
}

/** Kinds of handlers that belong to an entity as a whole, in the order they are listed. */
const ENTITY_HANDLERS: readonly HandlerMethod["kind"][] = [
  "authorization",
  "features",
  "precheck",
  "numbering",
  "lock",
  "read",
];

export const sameName = (left: string, right: string): boolean => left.toLowerCase() === right.toLowerCase();

/** Handlers address an entity by its alias, or by its name if it has none. */
export const refersTo = (entity: Entity, text: string): boolean =>
  sameName(entity.name.text, text) || (entity.alias !== undefined && sameName(entity.alias.text, text));

export function pick<K extends Element["kind"]>(entity: Entity, kind: K): Extract<Element, { kind: K }>[] {
  return entity.elements.filter((element): element is Extract<Element, { kind: K }> => element.kind === kind);
}

/** Names of the implementation classes a BDEF refers to, in lower case. */
export function implementationClasses(document: BdefDocument): string[] {
  const names = [
    document.implementationClass,
    ...document.entities.flatMap((entity) => [
      entity.implementationClass,
      ...entity.elements.map((element) => element.group?.implementationClass),
    ]),
  ];
  return [...new Set(names.flatMap((name) => (name ? [name.text.toLowerCase()] : [])))];
}

/** How a handler method declaration addresses an element: `FOR ACTION Entity~name`, `FOR CREATE Entity\_Assoc`. */
function targetOf(element: Element): Pick<HandlerTarget, "kind" | "name"> | undefined {
  switch (element.kind) {
    case "operation":
      return { kind: element.operation, name: "" };
    case "association":
      return element.create ? { kind: "create", name: element.name.text } : undefined;
    case "action":
      return { kind: element.flavor, name: element.name.text };
    case "draftAction":
      return { kind: "action", name: element.name.text };
    case "determination":
    case "validation":
      return { kind: element.kind, name: element.name.text };
    default:
      return undefined;
  }
}

export function buildBusinessObject(source: SourceFile, lookup: PoolLookup): BusinessObject {
  const document = parseBdef(source.text);
  const pools = new Map<string, EntityPool>();

  const poolOf = (className: string | undefined): EntityPool => {
    if (!className) {
      return { state: "none", handlers: [], saverMethods: [], eventRaises: [] };
    }
    const key = className.toLowerCase();
    let pool = pools.get(key);
    if (!pool) {
      const parsed = lookup(key).map(parsePool);
      const handlers = parsed.flatMap((part) => part.handlers);
      const saverMethods = parsed.flatMap((part) => part.saverMethods);
      const eventRaises = parsed.flatMap((part) => part.eventRaises);
      const state =
        parsed.length === 0
          ? "unresolved"
          : parsed.some((part) => part.behaviorClasses.length > 0)
            ? "resolved"
            : "partial";
      pool = { className, state, handlers, saverMethods, eventRaises };
      pools.set(key, pool);
    }
    return pool;
  };

  const poolFor = (entity: Entity, element?: Element): EntityPool =>
    poolOf(
      (element?.group?.implementationClass ?? entity.implementationClass ?? document.implementationClass)
        ?.text,
    );

  return {
    source,
    document,
    poolFor,
    handlerFor(entity, element) {
      const wanted = targetOf(element);
      return (
        wanted &&
        poolFor(entity, element).handlers.find((handler) =>
          handler.targets.some(
            (target) =>
              target.kind === wanted.kind &&
              sameName(target.name, wanted.name) &&
              refersTo(entity, target.entity),
          ),
        )
      );
    },
    raisesOf(entity, event) {
      // The statement names the entity of the event; the root is accepted as well.
      const root = document.entities[0];
      return implementationClasses(document)
        .flatMap((className) => poolOf(className).eventRaises)
        .filter(
          (raise) =>
            sameName(raise.event, event.name.text) &&
            (refersTo(entity, raise.entity) || (root !== undefined && refersTo(root, raise.entity))),
        );
    },
    entityHandlersFor(entity) {
      return poolFor(entity)
        .handlers.filter(
          (handler) =>
            ENTITY_HANDLERS.includes(handler.kind) &&
            handler.entity !== undefined &&
            refersTo(entity, handler.entity),
        )
        .sort((left, right) => ENTITY_HANDLERS.indexOf(left.kind) - ENTITY_HANDLERS.indexOf(right.kind));
    },
  };
}
