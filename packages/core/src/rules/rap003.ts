import { pick } from "../model";
import type { Rule } from "./rule";

export const rap003: Rule = {
  id: "RAP003",
  title: "Validation handler changes data with EML MODIFY",
  severity: "warning",
  check(bo) {
    return bo.document.entities.flatMap((entity) =>
      pick(entity, "validation").flatMap((validation) => {
        const handler = bo.handlerFor(entity, validation);
        // One statement can change several entities; it is reported once.
        const statements = new Set((handler?.modifies ?? []).map((modify) => modify.range));
        return [...statements].map((range) => ({
          message: `The handler of validation ${validation.name.text} changes data with EML MODIFY. Validations run in the save sequence and must not modify instances.`,
          uri: handler?.uri ?? bo.source.uri,
          range,
          anchor: validation.name.range,
        }));
      }),
    );
  },
};
