import type { EmlModify } from "../abap/pool";
import type { Action, Determination, Element, Entity } from "../bdef/ast";
import { pick, refersTo, sameName, type BusinessObject } from "../model";
import type { FlowEdge } from "./types";

/** Gives the node id of an element that is on the map. */
export type IdOf = (element: Element) => string;

/** One `ENTITY ...` part of an EML MODIFY in the handler of `element`, changing `written` of the same BO. */
export interface Write {
  entity: Entity;
  element: Determination | Action;
  modify: EmlModify;
  written: Entity;
}

/** What reacts to changes of an entity: its determinations and validations. */
const reactive = (entity: Entity) => [...pick(entity, "determination"), ...pick(entity, "validation")];

/**
 * The EML MODIFY statements in the handlers of determinations and actions, as
 * far as they change this business object. Statements on other business
 * objects and dynamic EML are left out.
 */
export function writesOf(bo: BusinessObject): Write[] {
  const { entities } = bo.document;
  const root = entities[0];
  const writtenBy = (modify: EmlModify): Entity | undefined => {
    const name = modify.entity;
    if (!name || !root || (modify.root !== undefined && !sameName(modify.root, root.name.text))) {
      return undefined;
    }
    return entities.find((candidate) => refersTo(candidate, name));
  };
  return entities.flatMap((entity) =>
    [...pick(entity, "determination"), ...pick(entity, "action")].flatMap((element) =>
      (bo.handlerFor(entity, element)?.modifies ?? []).flatMap((modify) => {
        const written = writtenBy(modify);
        return written ? [{ entity, element, modify, written }] : [];
      }),
    ),
  );
}

export function edgesOf(bo: BusinessObject, writes: Write[], idOf: IdOf): FlowEdge[] {
  const { entities } = bo.document;
  return dedupe(
    entities.flatMap((entity) => [
      ...triggerEdges(entity, idOf),
      ...executionEdges(entities, entity, idOf),
      ...writes.filter((write) => write.entity === entity).flatMap((write) => writeEdges(write, idOf)),
    ]),
  );
}

/** Operations trigger determinations and validations of their own entity. */
function triggerEdges(entity: Entity, idOf: IdOf): FlowEdge[] {
  return pick(entity, "operation").flatMap((operation) =>
    reactive(entity)
      .filter((element) => element.triggers[operation.operation])
      .map((target) => ({
        from: idOf(operation),
        to: idOf(target),
        kind: "triggers" as const,
        label: operation.operation,
      })),
  );
}

/** Determine actions and Prepare execute what they list, also in child entities. */
function executionEdges(entities: Entity[], entity: Entity, idOf: IdOf): FlowEdge[] {
  return [...pick(entity, "determineAction"), ...pick(entity, "prepare")].flatMap((runner) =>
    runner.executes.flatMap((ref) => {
      const name = ref.entity;
      const owner = name ? entities.find((candidate) => refersTo(candidate, name)) : entity;
      const target =
        owner && pick(owner, ref.kind).find((element) => sameName(element.name.text, ref.name.text));
      return target
        ? [
            {
              from: idOf(runner),
              to: idOf(target),
              kind: "executes" as const,
              label: ref.always ? "always executes" : "executes",
            },
          ]
        : [];
    }),
  );
}

/** What a handler changes with EML triggers determinations and validations of the changed entity. */
function writeEdges({ element, modify, written }: Write, idOf: IdOf): FlowEdge[] {
  const triggered = reactive(written).flatMap((target): FlowEdge[] => {
    const fields = modify.fields.filter((field) =>
      target.triggers.fields.some((trigger) => sameName(trigger.text, field)),
    );
    const operation = modify.operations.find((candidate) => target.triggers[candidate]);
    const label = fields.length > 0 ? `writes ${fields.join(", ")}` : operation ? `on ${operation}` : "";
    return label ? [{ from: idOf(element), to: idOf(target), kind: "writes", label }] : [];
  });
  const executed = modify.actions.flatMap((action): FlowEdge[] => {
    const target = pick(written, "action").find((candidate) => sameName(candidate.name.text, action));
    return target ? [{ from: idOf(element), to: idOf(target), kind: "executes", label: "executes" }] : [];
  });
  return [...triggered, ...executed];
}

function dedupe(edges: FlowEdge[]): FlowEdge[] {
  const seen = new Set<string>();
  return edges.filter((edge) => {
    const key = `${edge.from}>${edge.to}>${edge.kind}>${edge.label}`;
    return !seen.has(key) && seen.add(key);
  });
}
