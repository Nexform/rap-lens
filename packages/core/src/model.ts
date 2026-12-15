import { parsePool, type HandlerMethod, type SaverMethod } from "./abap/pool";
import type { BdefDocument, Element, Entity } from "./bdef/ast";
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
}

/** Returns every available source text of a class; empty if the class is not reachable. */
export type PoolLookup = (className: string) => SourceFile[];

/** A parsed BDEF linked to the handler methods of its behavior pools. */
export interface BusinessObject {
  source: SourceFile;
  document: BdefDocument;
  poolFor(entity: Entity, element?: Element): EntityPool;
  handlerFor(entity: Entity, element: Element): HandlerMethod | undefined;
  /** Feature control, authorization and precheck handlers of an entity. */
  guardsFor(entity: Entity): HandlerMethod[];
}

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

export function buildBusinessObject(source: SourceFile, lookup: PoolLookup): BusinessObject {
  const document = parseBdef(source.text);
  const pools = new Map<string, EntityPool>();

  const poolOf = (className: string | undefined): EntityPool => {
    if (!className) {
      return { state: "none", handlers: [], saverMethods: [] };
    }
    const key = className.toLowerCase();
    let pool = pools.get(key);
    if (!pool) {
      const parsed = lookup(key).map(parsePool);
      const handlers = parsed.flatMap((part) => part.handlers);
      const saverMethods = parsed.flatMap((part) => part.saverMethods);
      const state =
        parsed.length === 0
          ? "unresolved"
          : parsed.some((part) => part.behaviorClasses.length > 0)
            ? "resolved"
            : "partial";
      pool = { className, state, handlers, saverMethods };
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
      const kind =
        element.kind === "action" ? element.flavor : element.kind === "draftAction" ? "action" : element.kind;
      if (!("name" in element)) {
        return undefined;
      }
      return poolFor(entity, element).handlers.find((handler) =>
        handler.targets.some(
          (target) =>
            target.kind === kind &&
            sameName(target.name, element.name.text) &&
            refersTo(entity, target.entity),
        ),
      );
    },
    guardsFor(entity) {
      return poolFor(entity).handlers.filter(
        (handler) =>
          (handler.kind === "features" || handler.kind === "authorization" || handler.kind === "precheck") &&
          handler.entity !== undefined &&
          refersTo(entity, handler.entity),
      );
    },
  };
}
