import type { HandlerMethod } from "../abap/pool";
import type { Entity } from "../bdef/ast";
import { reactive } from "../effects";
import { pick, sameName, type BusinessObject } from "../model";
import type { Rule } from "./rule";

/** A value that only ends up in the text of a message decides nothing. */
const MESSAGE = /%msg\b|\bnew_message\w*\s*\(|\breported\b/i;

export const rap009: Rule = {
  id: "RAP009",
  title: "Handler depends on a field that does not trigger it",
  severity: "info",
  check(bo) {
    return bo.document.entities.flatMap((entity) =>
      reactive(entity).flatMap((element) => {
        const { fields: triggers, update } = element.triggers;
        const handler = triggers.length > 0 && !update && bo.handlerFor(entity, element);
        if (!handler) {
          return [];
        }
        const missing = fieldsUsed(bo, entity, handler).filter(
          (field) => !triggers.some((trigger) => sameName(trigger.text, field)),
        );
        return missing.length > 0
          ? [
              {
                message: `The handler of ${element.kind} ${element.name.text} also depends on ${missing.join(", ")}, but a change of ${missing.length > 1 ? "these fields" : "this field"} alone does not trigger it.`,
                uri: bo.source.uri,
                range: element.name.range,
                anchor: element.name.range,
              },
            ]
          : [];
      }),
    );
  },
};

/** Fields of the entity that the handler reads with EML and works with, and that a user can change. */
function fieldsUsed(bo: BusinessObject, entity: Entity, { reads, modifies, body }: HandlerMethod): string[] {
  const read = reads
    .filter((part) => part.association === undefined && bo.entityOf(part) === entity)
    .flatMap((part) => part.fields);
  const own = [
    ...pick(entity, "field")
      .filter(({ attributes }) => attributes.some((attribute) => /^(?:readonly|numbering)/.test(attribute)))
      .flatMap(({ fields }) => fields.map((field) => field.text)),
    // A field that the handler fills itself, such as a default, does not have to call it again.
    ...modifies.flatMap((part) => part.fields),
  ];
  const code = body
    .map((statement) => statement.code)
    .filter((statement) => !MESSAGE.test(statement))
    .join("\n");
  return [...new Set(read)].filter(
    (field) =>
      !own.some((name) => sameName(name, field)) &&
      new RegExp(String.raw`-${field.replace(/\W/g, "\\$&")}\b`, "i").test(code),
  );
}
