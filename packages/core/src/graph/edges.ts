import type { BdefDocument, Element, Entity } from "../bdef/ast";
import { effectsOf, reactive, type Write } from "../effects";
import { executed, pick, type BusinessObject } from "../model";
import type { FlowEdge } from "./types";

/** Gives the node id of an element that is on the map. */
export type IdOf = (element: Element) => string;

export function edgesOf({ document }: BusinessObject, writes: Write[], idOf: IdOf): FlowEdge[] {
  return dedupe(
    document.entities.flatMap((entity) => [
      ...triggerEdges(entity, idOf),
      ...executionEdges(document, entity, idOf),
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
function executionEdges(document: BdefDocument, entity: Entity, idOf: IdOf): FlowEdge[] {
  return [...pick(entity, "determineAction"), ...pick(entity, "prepare")].flatMap((runner) =>
    runner.executes.flatMap((ref) => {
      const target = executed(document, entity, ref);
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
