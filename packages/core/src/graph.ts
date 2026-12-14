import type { HandlerMethod } from "./abap/pool";
import type { Element, Entity, ImplementationType, Name, SideEffectItem, Triggers } from "./bdef/ast";
import { pick, refersTo, sameName, type BusinessObject, type PoolState } from "./model";
import type { Range } from "./text";

export interface FlowLocation {
  uri: string;
  range: Range;
}

export type FlowNodeKind =
  | "operation"
  | "action"
  | "function"
  | "determination"
  | "validation"
  | "determineAction"
  | "draftAction"
  | "prepare";

/** Where a node runs: during the interaction phase, in draft Prepare, or in the save sequence. */
export type FlowLane = "interaction" | "prepare" | "finalize" | "checkBeforeSave";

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
}

export interface FlowEdge {
  from: string;
  to: string;
  /** `writes` edges are detected from EML MODIFY statements in handler methods. */
  kind: "triggers" | "executes" | "writes";
  label: string;
}

export interface FlowGuard {
  label: string;
  handler: FlowHandler;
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
  nodes: FlowNode[];
  guards: FlowGuard[];
  saverMethods: FlowHandler[];
  sideEffects: FlowSideEffect[];
}

export interface FlowGraph {
  schemaVersion: 1;
  uri: string;
  implementationType: ImplementationType;
  draft: boolean;
  strict: boolean;
  /** False for BDEF types the flow map does not cover (projection and interface BDEFs). */
  supported: boolean;
  entities: FlowEntity[];
  edges: FlowEdge[];
}

type Named = Extract<Element, { name: Name }>;

const LANES: Partial<Record<Element["kind"], FlowLane>> = {
  prepare: "prepare",
  validation: "checkBeforeSave",
};

export function buildGraph(bo: BusinessObject): FlowGraph {
  const { document, source } = bo;
  const supported =
    document.implementationType !== "projection" && document.implementationType !== "interface";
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
      if (!("name" in element) || element.kind === "association") {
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
        },
      ];
    });
    return {
      name: entity.name.text,
      ...(entity.alias ? { alias: entity.alias.text } : {}),
      location: { uri: source.uri, range: entity.name.range },
      ...(pool.className ? { implementationClass: pool.className } : {}),
      poolState: pool.state,
      nodes,
      guards: bo.guardsFor(entity).map((handler) => ({
        label:
          handler.kind === "precheck"
            ? `precheck ${[...handler.operations, ...handler.targets.map((target) => target.name)].join(", ")}`
            : `${handler.scope} ${handler.kind}`,
        handler: toHandler(handler),
      })),
      saverMethods: pool.saverMethods.map((saver) => ({
        className: saver.className,
        method: saver.method.text,
        location: { uri: saver.uri, range: saver.method.range },
      })),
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
            label: "executes",
          });
        }
      }
    }
    // Fields written by a handler trigger determinations and validations on those fields.
    for (const element of [...pick(entity, "determination"), ...pick(entity, "action")]) {
      for (const modify of bo.handlerFor(entity, element)?.modifies ?? []) {
        const written = modify.entity
          ? (document.entities.find((candidate) => refersTo(candidate, modify.entity as string)) ?? entity)
          : entity;
        for (const target of reactive(written)) {
          const fields = modify.fields.filter((field) =>
            target.triggers.fields.some((trigger) => sameName(trigger.text, field)),
          );
          const label =
            fields.length > 0
              ? `writes ${fields.join(", ")}`
              : target.triggers.update && modify.fields.length > 0
                ? "update"
                : "";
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

function describeItems(items: SideEffectItem[]): string {
  return items.map((item) => (item.name ? `${item.kind} ${item.name}` : item.kind)).join(", ");
}

function badgesOf(element: Element): string[] {
  const flags: Record<string, unknown> = { ...element };
  const badges = ["internal", "static", "factory", "precheck", "optimized"].filter(
    (flag) => flags[flag] === true,
  );
  if (typeof flags.features === "string") {
    badges.push(`features: ${flags.features}`);
  }
  if (element.kind === "determination") {
    badges.push(`on ${element.timing}`);
  }
  if (element.kind === "draftAction" && element.additionalImplementation) {
    badges.push("additional implementation");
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
