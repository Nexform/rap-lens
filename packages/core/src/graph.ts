import type { EmlModify, HandlerMethod } from "./abap/pool";
import type {
  Action,
  Association,
  BusinessEvent,
  DetermineAction,
  DraftAction,
  Element,
  Entity,
  ImplementationType,
  Name,
  Numbering,
  Operation,
  Prepare,
  SaveOption,
  SideEffectItem,
  Triggers,
  Use,
} from "./bdef/ast";
import { pick, refersTo, sameName, type BusinessObject, type PoolState } from "./model";
import type { Range } from "./text";

export interface FlowLocation {
  uri: string;
  range: Range;
}

export type FlowNodeKind =
  | "operation"
  /** A create by association, declared as `association _Child { create; }`. */
  | "association"
  | "action"
  | "function"
  | "determination"
  | "validation"
  | "determineAction"
  | "draftAction"
  | "prepare"
  | "event";

/** Where a node runs: during the interaction phase, in draft Prepare, or in a step of the save sequence. */
export type FlowLane = "interaction" | "prepare" | "finalize" | "checkBeforeSave" | "save";

export interface FlowHandler {
  className: string;
  method: string;
  location: FlowLocation;
}

export interface FlowNode {
  id: string;
  kind: FlowNodeKind;
  name: string;
  lane: FlowLane;
  /** Trigger conditions, for example `create` or `field BookingFee`. */
  triggers: string[];
  badges: string[];
  location: FlowLocation;
  /** `unknown` means the behavior pool is not available; `none` means no handler is expected. */
  handlerState: "found" | "missing" | "unknown" | "none";
  handler?: FlowHandler;
  /** Events only: the methods that raise the event, each located at its RAISE ENTITY EVENT statement. */
  raisedIn?: FlowHandler[];
  /** Projections only: the declaration in the base BDEF of what the node exposes. */
  base?: FlowLocation;
}

export interface FlowEdge {
  from: string;
  to: string;
  /** `writes` edges are detected from EML MODIFY statements in handler methods. */
  kind: "triggers" | "executes" | "writes";
  label: string;
}

/** A handler of the entity as a whole, for example `instance features` or `early numbering`. */
export interface FlowEntityHandler {
  label: string;
  handler: FlowHandler;
}

/**
 * A field that the behavior definition or a handler names. The other fields
 * of the entity are in its CDS view, which the flow map does not read.
 */
export interface FlowField {
  name: string;
  /** Field characteristics, for example `readonly` or `mandatory: create`. */
  characteristics: string[];
  /** The first field statement that names the field, if there is one. */
  location?: FlowLocation;
  /** Ids of the determinations and validations that a change of the field triggers. */
  triggers: string[];
  /** Ids of the determinations and actions whose handler writes the field with EML. */
  writtenBy: string[];
}

/** Projections: the base entity of a projection entity and what the projection leaves out of it. */
export interface FlowBase {
  name: string;
  location: FlowLocation;
  /** Operations and actions that the base offers and the projection does not expose. */
  notExposed: { label: string; location: FlowLocation }[];
}

export interface FlowSideEffect {
  when: string;
  then: string;
  location: FlowLocation;
}

export interface FlowEntity {
  name: string;
  alias?: string;
  location: FlowLocation;
  implementationClass?: string;
  poolState: PoolState;
  /** `managed` unless the entity or the header asks for an additional or unmanaged save. */
  save: "managed" | SaveOption;
  numbering?: Numbering;
  /** Locking, ETags, authorization and tables from the entity header. */
  characteristics: string[];
  nodes: FlowNode[];
  fields: FlowField[];
  entityHandlers: FlowEntityHandler[];
  /** Redefined methods of the saver class, in the order of the save sequence. */
  saverMethods: FlowHandler[];
  /** Projections only, and only if the projection view of the entity and the base BDEF are available. */
  base?: FlowBase;
  sideEffects: FlowSideEffect[];
}

export interface FlowGraph {
  schemaVersion: 1;
  uri: string;
  implementationType: ImplementationType;
  draft: boolean;
  collaborativeDraft: boolean;
  strict: boolean;
  /** False for BDEF types without a flow of their own: interface, extension and abstract BDEFs. */
  supported: boolean;
  /** Projections only: whether the root projection view and the base BDEF were available. */
  projection?: { viewFound: boolean; base?: string; baseFound: boolean };
  entities: FlowEntity[];
  edges: FlowEdge[];
}

type Named = Extract<Element, { name: Name }>;

const LANES: Partial<Record<Element["kind"], FlowLane>> = {
  prepare: "prepare",
  validation: "checkBeforeSave",
  event: "save",
};
const UNSUPPORTED: readonly ImplementationType[] = ["interface", "extension", "abstract"];
/** The names of the draft actions are fixed, so a projection can be read without its base. */
const DRAFT_ACTIONS = ["edit", "activate", "discard", "resume"];
const SAVE_SEQUENCE = [
  "finalize",
  "check_before_save",
  "adjust_numbers",
  "save",
  "save_modified",
  "cleanup",
  "cleanup_finalize",
];

export function buildGraph(bo: BusinessObject): FlowGraph {
  const { document, source } = bo;
  const supported = !UNSUPPORTED.includes(document.implementationType);
  const edges: FlowEdge[] = [];
  const ids = new Map<Element, string>();
  const idOf = (entity: Entity, element: Named): string =>
    `${document.entities.indexOf(entity)}:${element.kind}:${element.name.text.toLowerCase()}`;
  const toHandler = (handler: HandlerMethod): FlowHandler => ({
    className: handler.className,
    method: handler.method.text,
    location: { uri: handler.uri, range: handler.implementation ?? handler.method.range },
  });

  const entities = document.entities.map((entity): FlowEntity => {
    const pool = bo.poolFor(entity);
    const baseEntity = bo.base?.entityOf(entity);
    const baseUri = bo.base?.source?.uri ?? "";
    const nodes = entity.elements.flatMap((element): FlowNode[] => {
      const isAssociation =
        element.kind === "association" || (element.kind === "use" && element.target === "association");
      if (!("name" in element) || (isAssociation && !element.create)) {
        return [];
      }
      const id = idOf(entity, element);
      ids.set(element, id);
      const handler = bo.handlerFor(entity, element);
      const expected =
        element.kind === "determination" ||
        element.kind === "validation" ||
        (element.kind === "action" && !element.default) ||
        (element.kind === "draftAction" && element.additionalImplementation) ||
        (element.kind === "use" && element.augment);
      const state = bo.poolFor(entity, element).state;
      const exposed = element.kind === "use" && baseEntity ? baseElementOf(baseEntity, element) : undefined;
      const kind = element.kind === "use" ? kindOfUse(element, exposed) : kindOf(element);
      return [
        {
          id,
          kind,
          name: element.name.text,
          lane:
            element.kind === "determination" && element.timing === "save"
              ? "finalize"
              : kind === "prepare"
                ? "prepare"
                : kind === "event"
                  ? "save"
                  : (LANES[element.kind] ?? "interaction"),
          triggers: "triggers" in element ? describeTriggers(element.triggers) : [],
          badges: [...new Set([...badgesOf(element), ...(exposed ? badgesOf(exposed) : [])])],
          location: { uri: source.uri, range: element.name.range },
          ...(exposed ? { base: { uri: baseUri, range: exposed.name.range } } : {}),
          handlerState: handler ? "found" : !expected ? "none" : state === "resolved" ? "missing" : "unknown",
          ...(handler ? { handler: toHandler(handler) } : {}),
          ...(element.kind === "event"
            ? {
                raisedIn: bo.raisesOf(entity, element).map((raise) => ({
                  className: raise.className,
                  method: raise.method,
                  location: { uri: raise.uri, range: raise.range },
                })),
              }
            : {}),
        },
      ];
    });
    return {
      name: entity.name.text,
      ...(entity.alias ? { alias: entity.alias.text } : {}),
      location: { uri: source.uri, range: entity.name.range },
      ...(pool.className ? { implementationClass: pool.className } : {}),
      poolState: pool.state,
      characteristics: entity.characteristics,
      nodes,
      fields: [],
      save: entity.saveOption ?? document.saveOption ?? "managed",
      ...(entity.numbering ? { numbering: entity.numbering } : {}),
      entityHandlers: bo
        .entityHandlersFor(entity)
        .map((handler) => ({ label: describeEntityHandler(handler), handler: toHandler(handler) })),
      saverMethods: pool.saverMethods
        .map((saver) => ({
          className: saver.className,
          method: saver.method.text,
          location: { uri: saver.uri, range: saver.implementation ?? saver.method.range },
        }))
        .sort((left, right) => sequenceOf(left.method) - sequenceOf(right.method)),
      ...(baseEntity
        ? {
            base: {
              name: baseEntity.name.text,
              location: { uri: baseUri, range: baseEntity.name.range },
              // Events are raised by the base whether or not a projection names them: they are not listed.
              notExposed: exposable(baseEntity)
                .filter(
                  (candidate) =>
                    candidate.kind !== "event" && !pick(entity, "use").some((use) => exposes(use, candidate)),
                )
                .map((candidate) => ({
                  label: describeExposable(candidate),
                  location: { uri: baseUri, range: candidate.name.range },
                })),
            },
          }
        : {}),
      sideEffects: pick(entity, "sideEffects").flatMap((sideEffects) =>
        sideEffects.effects.map((effect) => ({
          when: describeItems(effect.sources),
          then: `${effect.determineAction ? `runs ${effect.determineAction.text}, ` : ""}refreshes ${describeItems(effect.targets)}`,
          location: { uri: source.uri, range: effect.range },
        })),
      ),
    };
  });

  const reactive = (entity: Entity) => [...pick(entity, "determination"), ...pick(entity, "validation")];
  /** The entry of a field in the field list of its entity; fields are told apart without regard to case. */
  const fieldOf = (entity: Entity, name: string): FlowField => {
    const fields = (entities[document.entities.indexOf(entity)] as FlowEntity).fields;
    let field = fields.find((candidate) => sameName(candidate.name, name));
    if (!field) {
      field = { name, characteristics: [], triggers: [], writtenBy: [] };
      fields.push(field);
    }
    return field;
  };
  const addOnce = (list: string[], value: string): void => {
    if (!list.includes(value)) {
      list.push(value);
    }
  };
  for (const entity of document.entities) {
    for (const statement of pick(entity, "field")) {
      for (const name of statement.fields) {
        const field = fieldOf(entity, name.text);
        field.location ??= { uri: source.uri, range: name.range };
        statement.attributes.forEach((attribute) => addOnce(field.characteristics, attribute));
      }
    }
    for (const element of reactive(entity)) {
      for (const trigger of element.triggers.fields) {
        addOnce(fieldOf(entity, trigger.text).triggers, ids.get(element) as string);
      }
    }
  }
  /** The entity of this BO that an EML MODIFY part changes; undefined for other BOs and dynamic EML. */
  const writtenEntity = (modify: EmlModify): Entity | undefined => {
    const root = document.entities[0];
    if (!modify.entity || !root || (modify.root !== undefined && !sameName(modify.root, root.name.text))) {
      return undefined;
    }
    return document.entities.find((candidate) => refersTo(candidate, modify.entity as string));
  };
  for (const entity of document.entities) {
    // Operations trigger determinations and validations of their own entity.
    for (const operation of pick(entity, "operation")) {
      for (const target of reactive(entity).filter((element) => element.triggers[operation.operation])) {
        edges.push({
          from: ids.get(operation) as string,
          to: ids.get(target) as string,
          kind: "triggers",
          label: operation.operation,
        });
      }
    }
    // Determine actions and Prepare execute what they list, also in child entities.
    for (const runner of [...pick(entity, "determineAction"), ...pick(entity, "prepare")]) {
      for (const ref of runner.executes) {
        const owner = ref.entity
          ? document.entities.find((candidate) => refersTo(candidate, ref.entity as string))
          : entity;
        const target =
          owner && pick(owner, ref.kind).find((element) => sameName(element.name.text, ref.name.text));
        if (target) {
          edges.push({
            from: ids.get(runner) as string,
            to: ids.get(target) as string,
            kind: "executes",
            label: ref.always ? "always executes" : "executes",
          });
        }
      }
    }
    // What a handler changes with EML triggers determinations and validations of the changed entity.
    for (const element of [...pick(entity, "determination"), ...pick(entity, "action")]) {
      for (const modify of bo.handlerFor(entity, element)?.modifies ?? []) {
        const written = writtenEntity(modify);
        if (!written) {
          continue;
        }
        for (const field of modify.fields) {
          addOnce(fieldOf(written, field).writtenBy, ids.get(element) as string);
        }
        for (const target of reactive(written)) {
          const fields = modify.fields.filter((field) =>
            target.triggers.fields.some((trigger) => sameName(trigger.text, field)),
          );
          const operation = modify.operations.find((candidate) => target.triggers[candidate]);
          const label =
            fields.length > 0 ? `writes ${fields.join(", ")}` : operation ? `on ${operation}` : "";
          if (label) {
            edges.push({
              from: ids.get(element) as string,
              to: ids.get(target) as string,
              kind: "writes",
              label,
            });
          }
        }
        for (const action of modify.actions) {
          const target = pick(written, "action").find((candidate) => sameName(candidate.name.text, action));
          if (target) {
            edges.push({
              from: ids.get(element) as string,
              to: ids.get(target) as string,
              kind: "executes",
              label: "executes",
            });
          }
        }
      }
    }
  }

  return {
    schemaVersion: 1,
    uri: source.uri,
    implementationType: document.implementationType,
    draft: document.draft,
    collaborativeDraft: document.collaborativeDraft,
    strict: document.strict,
    supported,
    ...(bo.base
      ? {
          projection: {
            viewFound: bo.base.viewFound,
            ...(bo.base.name ? { base: bo.base.name } : {}),
            baseFound: bo.base.document !== undefined,
          },
        }
      : {}),
    entities: supported ? entities : [],
    edges: supported ? dedupe(edges) : [],
  };
}

type NodeElement = Exclude<Named, Use>;

function kindOf(element: NodeElement): FlowNodeKind {
  if (element.kind === "action") {
    return element.flavor;
  }
  // Field statements, side effects and unknown statements carry no name and are no nodes.
  return element.kind as FlowNodeKind;
}

/** What a base entity offers to a projection: everything that is not internal. */
type Exposable = Operation | Association | Action | DetermineAction | DraftAction | Prepare | BusinessEvent;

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

function baseElementOf(base: Entity, use: Use): Exposable | undefined {
  return exposable(base).find((candidate) => exposes(use, candidate));
}

/** The kind of what a `use` statement exposes: from the base if it is known, else from the statement. */
function kindOfUse(use: Use, exposed: Exposable | undefined): FlowNodeKind {
  if (exposed) {
    return kindOf(exposed);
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

function describeExposable(element: Exposable): string {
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
    case "event":
      return `event ${element.name.text}`;
  }
}

function describeTriggers(triggers: Triggers): string[] {
  return [
    ...(["create", "update", "delete"] as const).filter((operation) => triggers[operation]),
    ...triggers.fields.map((field) => `field ${field.text}`),
  ];
}

function describeEntityHandler(handler: HandlerMethod): string {
  const association = handler.association ? ` ${handler.association}` : "";
  switch (handler.kind) {
    case "precheck":
      return `precheck ${[...handler.operations, ...handler.targets.map((target) => target.name)].join(", ")}`;
    case "numbering":
      return `early numbering${association}`;
    case "lock":
      return "lock";
    case "read":
      return `read${association}`;
    default:
      return `${handler.scope} ${handler.kind}`;
  }
}

/** Position of a saver method in the save sequence; unknown methods come last. */
function sequenceOf(method: string): number {
  const index = SAVE_SEQUENCE.indexOf(method.toLowerCase());
  return index < 0 ? SAVE_SEQUENCE.length : index;
}

function describeItems(items: SideEffectItem[]): string {
  return items.map((item) => (item.name ? `${item.kind} ${item.name}` : item.kind)).join(", ");
}

function badgesOf(element: Element): string[] {
  const flags: Record<string, unknown> = { ...element };
  const badges = ["internal", "static", "factory", "repeatable", "precheck", "optimized"].filter(
    (flag) => flags[flag] === true,
  );
  if (typeof flags.features === "string") {
    badges.push(`features: ${flags.features}`);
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
  if ("defaultFunction" in element && element.defaultFunction) {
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
      ...(element.parameter ? [`parameter ${element.parameter.text}`] : []),
    );
  }
  return badges;
}

function dedupe(edges: FlowEdge[]): FlowEdge[] {
  const seen = new Set<string>();
  return edges.filter((edge) => {
    const key = `${edge.from}>${edge.to}>${edge.kind}>${edge.label}`;
    return !seen.has(key) && seen.add(key);
  });
}
