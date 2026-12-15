import { pick } from "../model";
import type { Range } from "../text";
import type { Rule } from "./rule";

const key = ({ start }: Range): string => `${start.line}:${start.character}`;

export const rap003: Rule = {
  id: "RAP003",
  title: "Validation handler changes data with EML MODIFY",
  severity: "warning",
  check(bo) {
    return bo.document.entities.flatMap((entity) =>
      pick(entity, "validation").flatMap((validation) => {
        const handler = bo.handlerFor(entity, validation);
        // One statement can change several entities; it is reported once.
        const statements = new Map(
          (handler?.modifies ?? []).map((modify) => [key(modify.range), modify.range]),
        );
        return [...statements.values()].map((range) => ({
          message: `The handler of validation ${validation.name.text} changes data with EML MODIFY. Validations run in the save sequence and must not modify instances.`,
          uri: handler?.uri ?? bo.source.uri,
          range,
          anchor: validation.name.range,
        }));
      }),
    );
  },
};
