import type { EmlPart } from "./abap/eml";
import {
  parsePool,
  type EventRaise,
  type HandlerKind,
  type HandlerMethod,
  type HandlerTarget,
  type PoolMethod,
} from "./abap/pool";
import type {
  BdefDocument,
  BusinessEvent,
  Determination,
  Element,
  Entity,
  ExecutionRef,
  ImplementationType,
  Name,
  Validation,
} from "./bdef/ast";
import { parseBdef } from "./bdef/parser";
import type { SourceFile, SourceLookup } from "./source";
import type { Range } from "./text";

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
  saverMethods: PoolMethod[];
  helperMethods: PoolMethod[];
  eventRaises: EventRaise[];
}

/** A method of a handler or saver class, with the part of the BDEF that it belongs to. */
export interface BehaviorMethod {
  method: PoolMethod;
  /** `saver`: a redefined method of the saver class. `helper`: any other method, called by the rest. */
  kind: HandlerKind | "saver" | "helper";
  entity?: Entity;
  /** The element that the method implements. Not set for a method that serves its entity, such as feature control. */
  element?: Named;
  /** The name of the element, else of the entity, else of the class in the BDEF. */
  anchor: Range;
}

/**
 * Projection and interface BDEFs: the business object behind them, as far as
 * its sources are available. An interface is defined on projection views too.
 */
export interface ProjectionBase {
  /** False if the projection view of the root entity is not available: the base is then unknown. */
  viewFound: boolean;
  /** Name of the base BDEF, from `as projection on` in the projection view of the root entity. */
  name?: string;
  source?: SourceFile;
  document?: BdefDocument;
  /** The base entity of a projection entity; undefined if its projection view or the base BDEF is missing. */
  entityOf(entity: Entity): Entity | undefined;
}

/** A parsed BDEF linked to the handler methods of its behavior pools. */
export interface BusinessObject {
  source: SourceFile;
  document: BdefDocument;
  poolFor(entity: Entity, element?: Element): EntityPool;
  handlerFor(entity: Entity, element: Element): HandlerMethod | undefined;
  /** Handlers of the entity as a whole: feature control, authorization, precheck, numbering, lock and read. */
  entityHandlersFor(entity: Entity): HandlerMethod[];
  /** Every method of the handler and saver classes, each of them once. */
  methods(): BehaviorMethod[];
  /** The entity that a part of an EML statement addresses; undefined for another BO and for dynamic EML. */
  entityOf(eml: EmlPart): Entity | undefined;
  /** The `RAISE ENTITY EVENT` statements for an event, in any implementation class of the BDEF. */
  raisesOf(entity: Entity, event: BusinessEvent): EventRaise[];
  /** Set for projection and interface BDEFs only. */
  base?: ProjectionBase;
}

/** BDEFs that declare no behavior of their own and expose with `use` what their base has. */
const EXPOSING: readonly ImplementationType[] = ["projection", "interface"];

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

/** Elements with a name. Field statements, side effects and unknown statements have none. */
export type Named = Extract<Element, { name: Name }>;

export const isNamed = (element: Element): element is Named => "name" in element;

export function pick<K extends Element["kind"]>(entity: Entity, kind: K): Extract<Element, { kind: K }>[] {
  return entity.elements.filter((element): element is Extract<Element, { kind: K }> => element.kind === kind);
}

/** The fields for which the BDEF declares a characteristic, such as `readonly` or `numbering: managed`. */
export const fieldsWith = (entity: Entity, characteristic: RegExp): string[] =>
  pick(entity, "field")
    .filter(({ attributes }) => attributes.some((attribute) => characteristic.test(attribute)))
    .flatMap(({ fields }) => fields.map((field) => field.text));

/** The determination or validation that a determine action or Prepare of `owner` lists. */
export function executed(
  { entities }: BdefDocument,
  owner: Entity,
  { kind, entity: name, name: { text } }: ExecutionRef,
): Determination | Validation | undefined {
  const entity = name === undefined ? owner : entities.find((candidate) => refersTo(candidate, name));
  return entity && pick(entity, kind).find((element) => sameName(element.name.text, text));
}

/** The saver methods in which the save can still be rejected. */
const EARLY_SAVE = ["finalize", "check_before_save"];

/** Whether the method runs before the late save phase. Not known for a helper method, which any other may call. */
export const runsBeforeTheSave = ({ kind, method }: BehaviorMethod): boolean =>
  kind === "saver" ? EARLY_SAVE.includes(method.method.text.toLowerCase()) : kind !== "helper";

/** The implementation classes a BDEF refers to: by name in lower case, with the first place that names each. */
export function implementationClasses(document: BdefDocument): Map<string, Name> {
  const classes = new Map<string, Name>();
  for (const name of [
    document.implementationClass,
    ...document.entities.flatMap((entity) => [
      entity.implementationClass,
      ...entity.elements.map((element) => element.group?.implementationClass),
    ]),
  ]) {
    if (name && !classes.has(name.text.toLowerCase())) {
      classes.set(name.text.toLowerCase(), name);
    }
  }
  return classes;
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
    case "use":
      // Only standard operations are implemented in a projection: by its augment methods.
      if (element.target === "association") {
        return element.create ? { kind: "create", name: element.name.text } : undefined;
      }
      return element.target === "create" || element.target === "update" || element.target === "delete"
        ? { kind: element.target, name: "" }
        : undefined;
    case "determination":
    case "validation":
      return { kind: element.kind, name: element.name.text };
    default:
      return undefined;
  }
}

const PROJECTION_ON = /\bas\s+projection\s+on\s+([\w/]+)/i;

/** Follows `as projection on` in the projection views to the base BDEF and its entities. */
function resolveBase(document: BdefDocument, lookup: SourceLookup): ProjectionBase {
  // A data definition names its base; other sources of the same name, such as metadata extensions, do not.
  const baseOf = (entity: Entity | undefined): string | undefined =>
    entity &&
    lookup("DDLS", entity.name.text.toLowerCase())
      .map((view) => PROJECTION_ON.exec(view.text)?.[1])
      .find((name) => name !== undefined);
  const name = baseOf(document.entities[0]);
  const source = name === undefined ? undefined : lookup("BDEF", name.toLowerCase())[0];
  const base = source && parseBdef(source.text);
  return {
    viewFound: name !== undefined,
    ...(name ? { name } : {}),
    ...(source && base ? { source, document: base } : {}),
    entityOf(entity) {
      const target = base && baseOf(entity);
      return target ? base.entities.find((candidate) => sameName(candidate.name.text, target)) : undefined;
    },
  };
}

export function buildBusinessObject(source: SourceFile, lookup: SourceLookup): BusinessObject {
  const document = parseBdef(source.text);
  const pools = new Map<string, EntityPool>();

  const poolOf = (className: string | undefined): EntityPool => {
    if (!className) {
      return { state: "none", handlers: [], saverMethods: [], helperMethods: [], eventRaises: [] };
    }
    const key = className.toLowerCase();
    let pool = pools.get(key);
    if (!pool) {
      const parsed = lookup("CLAS", key).map(parsePool);
      const handlers = parsed.flatMap((part) => part.handlers);
      const saverMethods = parsed.flatMap((part) => part.saverMethods);
      const helperMethods = parsed.flatMap((part) => part.helperMethods);
      const eventRaises = parsed.flatMap((part) => part.eventRaises);
      const state =
        parsed.length === 0
          ? "unresolved"
          : parsed.some((part) => part.behaviorClasses.length > 0)
            ? "resolved"
            : "partial";
      pool = { className, state, handlers, saverMethods, helperMethods, eventRaises };
      pools.set(key, pool);
    }
    return pool;
  };

  const poolFor = (entity: Entity, element?: Element): EntityPool =>
    poolOf(
      (element?.group?.implementationClass ?? entity.implementationClass ?? document.implementationClass)
        ?.text,
    );

  const handlerFor = (entity: Entity, element: Element): HandlerMethod | undefined => {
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
  };

  const entityHandlersFor = (entity: Entity): HandlerMethod[] =>
    // An implementation group has a class of its own, with its own feature control and authorization.
    [...new Set([poolFor(entity), ...entity.elements.map((element) => poolFor(entity, element))])]
      .flatMap(({ handlers }) => handlers)
      .filter(
        (handler) =>
          ENTITY_HANDLERS.includes(handler.kind) &&
          handler.entity !== undefined &&
          refersTo(entity, handler.entity),
      )
      .sort((left, right) => ENTITY_HANDLERS.indexOf(left.kind) - ENTITY_HANDLERS.indexOf(right.kind));

  const readMethods = (): BehaviorMethod[] => {
    // A method that implements several elements belongs to the first of them.
    const owners = new Map<PoolMethod, { entity: Entity; element?: Named; anchor: Range }>();
    const own = (handler: HandlerMethod | undefined, entity: Entity, element?: Named): void => {
      if (handler && !owners.has(handler)) {
        const anchor = (element ?? entity).name.range;
        owners.set(handler, { entity, ...(element ? { element } : {}), anchor });
      }
    };
    for (const entity of document.entities) {
      entity.elements.filter(isNamed).forEach((element) => own(handlerFor(entity, element), entity, element));
      entityHandlersFor(entity).forEach((handler) => own(handler, entity));
    }
    return [...implementationClasses(document).values()].flatMap(({ text, range: anchor }) => {
      const { handlers, saverMethods, helperMethods } = poolOf(text);
      return [
        ...handlers.map((method) => ({ method, kind: method.kind, anchor, ...owners.get(method) })),
        ...saverMethods.map((method) => ({ method, kind: "saver" as const, anchor })),
        ...helperMethods.map((method) => ({ method, kind: "helper" as const, anchor })),
      ];
    });
  };
  let methods: BehaviorMethod[] | undefined;

  return {
    source,
    document,
    ...(EXPOSING.includes(document.implementationType) ? { base: resolveBase(document, lookup) } : {}),
    poolFor,
    handlerFor,
    entityHandlersFor,
    methods: () => (methods ??= readMethods()),
    entityOf({ root, entity: name }) {
      const own = document.entities[0];
      return name !== undefined && own && (root === undefined || sameName(root, own.name.text))
        ? document.entities.find((entity) => refersTo(entity, name))
        : undefined;
    },
    raisesOf(entity, event) {
      // The statement names the entity of the event; the root is accepted as well.
      const root = document.entities[0];
      return [...implementationClasses(document).keys()]
        .flatMap((className) => poolOf(className).eventRaises)
        .filter(
          (raise) =>
            sameName(raise.event, event.name.text) &&
            (refersTo(entity, raise.entity) || (root !== undefined && refersTo(root, raise.entity))),
        );
    },
  };
}
