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
        return (handler?.modifies ?? []).map((modify) => ({
          message: `The handler of validation ${validation.name.text} changes data with EML MODIFY. Validations run in the save sequence and must not modify instances.`,
          uri: handler?.uri ?? bo.source.uri,
          range: modify.range,
          anchor: validation.name.range,
        }));
      }),
    );
  },
};
