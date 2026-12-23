import type { HandlerMethod } from "../abap/pool";
import type { Element, Entity, ImplementationType, SideEffectItem } from "../bdef/ast";
import { writesOf, type Write } from "../effects";
import { pick, type BusinessObject } from "../model";
import { edgesOf, type IdOf } from "./edges";
import { fieldsOf } from "./fields";
import { isNode, nodeId, nodeOf, toHandler, type BaseContext } from "./nodes";
import { baseOf } from "./projection";
import type { FlowEntity, FlowGraph } from "./types";

export type * from "./types";

/** BDEF types without a flow of their own. */
const UNSUPPORTED: readonly ImplementationType[] = ["abstract"];
const SAVE_SEQUENCE = [
  "finalize",
  "check_before_save",
  "adjust_numbers",
  "save",
  "save_modified",
  "cleanup",
  "cleanup_finalize",
];

/** Turns a business object into what the flow map shows: nodes per entity, and the edges between them. */
export function buildGraph(bo: BusinessObject): FlowGraph {
  const { document, source } = bo;
  const supported = !UNSUPPORTED.includes(document.implementationType);
  const ids = new Map<Element, string>();
  document.entities.forEach((entity, index) =>
    entity.elements.filter(isNode).forEach((element) => ids.set(element, nodeId(index, element))),
  );
  // Edges and field references only name elements that are nodes.
  const idOf: IdOf = (element) => ids.get(element) as string;
  const writes = writesOf(bo);
  return {
    schemaVersion: 1,
    uri: source.uri,
    implementationType: document.implementationType,
    draft: bo.draft,
    collaborativeDraft: document.collaborativeDraft,
    strict: document.strict,
    ...(document.strictMode === undefined ? {} : { strictMode: document.strictMode }),
    supported,
    ...describeBase(bo),
    entities: supported ? document.entities.map((entity) => toEntity(bo, entity, writes, idOf)) : [],
    edges: supported ? edgesOf(bo, writes, idOf) : [],
  };
}

function describeBase({ document: { extension }, base }: BusinessObject): Partial<FlowGraph> {
  if (extension) {
    return {
      extension: {
        ...(extension.of ? { of: extension.of } : {}),
        ...(extension.interface ? { interface: extension.interface.text } : {}),
        ...(base?.missing ? { missing: base.missing } : {}),
      },
    };
  }
  return base
    ? {
        projection: {
          viewFound: base.name !== undefined,
          ...(base.name ? { base: base.name } : {}),
          baseFound: base.document !== undefined,
        },
      }
    : {};
}

function toEntity(bo: BusinessObject, entity: Entity, writes: Write[], idOf: IdOf): FlowEntity {
  const { document, source } = bo;
  const pool = bo.poolFor(entity);
  const declaredClass = entity.implementationClass ?? document.implementationClass;
  const base: BaseContext = { uri: bo.base?.source?.uri ?? "", entity: bo.base?.entityOf(entity) };
  return {
    name: entity.name.text,
    extended: entity.extends,
    ...(entity.alias ? { alias: entity.alias.text } : {}),
    location: { uri: source.uri, range: entity.name.range },
    ...(pool.className ? { implementationClass: pool.className } : {}),
    ...(declaredClass
      ? {
          implementationClassLocation: {
            uri: source.uri,
            range: declaredClass.range,
            object: { type: "CLAS", name: declaredClass.text },
          },
        }
      : {}),
    poolState: pool.state,
    characteristics: [
      // An extended entity is named by its alias in the BDEF that declares it.
      ...(entity.extends
        ? []
        : [
            {
              text: `data definition ${entity.name.text}`,
              location: {
                uri: source.uri,
                range: entity.name.range,
                object: { type: "DDLS" as const, name: entity.name.text },
              },
            },
          ]),
      ...entity.characteristics.map(({ text, range, object }) => ({
        text,
        location: { uri: source.uri, range, ...(object ? { object } : {}) },
      })),
    ],
    nodes: entity.elements.filter(isNode).map((element) => nodeOf(bo, entity, element, idOf(element), base)),
    fields: fieldsOf(bo, entity, writes, idOf),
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
    ...(base.entity ? { base: baseOf(entity, base.entity, base.uri) } : {}),
    sideEffects: pick(entity, "sideEffects").flatMap((sideEffects) =>
      sideEffects.effects.map((effect) => ({
        when: describeItems(effect.sources),
        then: `${effect.determineAction ? `runs ${effect.determineAction.text}, ` : ""}refreshes ${describeItems(effect.targets)}`,
        location: { uri: source.uri, range: effect.range },
      })),
    ),
  };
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
