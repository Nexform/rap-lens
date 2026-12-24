import type { Element, Entity } from "../bdef/ast";
import { effectsOf, reactive, type Write } from "../effects";
import { pick, refersTo, sameName, type BusinessObject } from "../model";
import type { FlowEdge } from "./types";

/** Gives the node id of an element that is on the map. */
export type IdOf = (element: Element) => string;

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

/** What a handler changes with EML triggers determinations and validations, and executes actions. */
function writeEdges(write: Write, idOf: IdOf): FlowEdge[] {
  const from = idOf(write.element);
  return effectsOf(write).map((effect) => {
    const to = idOf(effect.target);
    if (effect.kind === "executes") {
      return { from, to, kind: "executes", label: "executes" };
    }
    const { fields, operation } = effect;
    const label = fields.length > 0 ? `writes ${fields.join(", ")}` : `on ${operation}`;
    return { from, to, kind: "writes", label };
  });
}

function dedupe(edges: FlowEdge[]): FlowEdge[] {
  const seen = new Set<string>();
  return edges.filter((edge) => {
    const key = `${edge.from}>${edge.to}>${edge.kind}>${edge.label}`;
    return !seen.has(key) && seen.add(key);
  });
}
