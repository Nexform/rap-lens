import type { EmlModify } from "./abap/eml";
import type { HandlerMethod } from "./abap/pool";
import type { Action, Determination, Entity, Validation } from "./bdef/ast";
import { pick, sameName, type BusinessObject } from "./model";

/** One `ENTITY ...` part of an EML MODIFY in the handler of `element`, changing `written` of the same BO. */
export interface Write {
  entity: Entity;
  element: Determination | Action;
  handler: HandlerMethod;
  modify: EmlModify;
  written: Entity;
}

/** What a write sets off: a determination or validation that reacts to it, or an action that it executes. */
export type Effect =
  | {
      kind: "triggers";
      target: Determination | Validation;
      /** The trigger fields that the statement writes; empty if only the operation meets the condition. */
      fields: string[];
      operation?: "create" | "update" | "delete";
    }
  | { kind: "executes"; target: Action };

/** What reacts to changes of an entity: its determinations and validations. */
export const reactive = (entity: Entity): (Determination | Validation)[] => [
  ...pick(entity, "determination"),
  ...pick(entity, "validation"),
];

/**
 * The EML MODIFY statements in the handlers of determinations and actions, as
 * far as they change this business object. Statements on other business
 * objects and dynamic EML are left out.
 */
export function writesOf(bo: BusinessObject): Write[] {
  return bo.document.entities.flatMap((entity) =>
    [...pick(entity, "determination"), ...pick(entity, "action")].flatMap((element) => {
      const handler = bo.handlerFor(entity, element);
      return (handler?.modifies ?? []).flatMap((modify) => {
        const written = bo.entityOf(modify);
        return handler && written ? [{ entity, element, handler, modify, written }] : [];
      });
    }),
  );
}

/** What a write leads to: first what it triggers in the written entity, then the actions it executes. */
export function effectsOf({ modify, written }: Write): Effect[] {
  const triggered = reactive(written).flatMap((target): Effect[] => {
    const fields = modify.fields.filter((field) =>
      target.triggers.fields.some((trigger) => sameName(trigger.text, field)),
    );
    const operation = modify.operations.find((candidate) => target.triggers[candidate]);
    return fields.length > 0 || operation
      ? [{ kind: "triggers", target, fields, ...(operation ? { operation } : {}) }]
      : [];
  });
  const executed = modify.actions.flatMap((action): Effect[] => {
    const target = pick(written, "action").find((candidate) => sameName(candidate.name.text, action));
    return target ? [{ kind: "executes", target }] : [];
  });
  return [...triggered, ...executed];
}
