import type { EmlModify, HandlerMethod } from "./abap/pool";
import type {
  Element,
  Entity,
  ImplementationType,
  Name,
  Numbering,
  SaveOption,
  SideEffectItem,
  Triggers,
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
  sideEffects: FlowSideEffect[];
}

export interface FlowGraph {
  schemaVersion: 1;
  uri: string;
  implementationType: ImplementationType;
  draft: boolean;
  collaborativeDraft: boolean;
  strict: boolean;
  /** False for BDEF types without a flow of their own: projection, interface, extension and abstract BDEFs. */
  supported: boolean;
  entities: FlowEntity[];
  edges: FlowEdge[];
}

type Named = Extract<Element, { name: Name }>;

const LANES: Partial<Record<Element["kind"], FlowLane>> = {
  prepare: "prepare",
  validation: "checkBeforeSave",
  event: "save",
};
const UNSUPPORTED: readonly ImplementationType[] = ["projection", "interface", "extension", "abstract"];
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
    const nodes = entity.elements.flatMap((element): FlowNode[] => {
      if (!("name" in element) || (element.kind === "association" && !element.create)) {
        return [];
      }
      const id = idOf(entity, element);
      ids.set(element, id);
      const handler = bo.handlerFor(entity, element);
      const expected =
        element.kind === "determination" ||
        element.kind === "validation" ||
        (element.kind === "action" && !element.default) ||
        (element.kind === "draftAction" && element.additionalImplementation);
      const state = bo.poolFor(entity, element).state;
      return [
        {
          id,
          kind: element.kind === "action" ? element.flavor : element.kind,
          name: element.name.text,
          lane:
            element.kind === "determination" && element.timing === "save"
              ? "finalize"
              : (LANES[element.kind] ?? "interaction"),
          triggers: "triggers" in element ? describeTriggers(element.triggers) : [],
          badges: badgesOf(element),
          location: { uri: source.uri, range: element.name.range },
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
    entities: supported ? entities : [],
    edges: supported ? dedupe(edges) : [],
  };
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
