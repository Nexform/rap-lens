import type { EmlPart, EmlVerb } from "../abap/eml";
import type { BusinessObject } from "../model";
import type { Rule } from "./rule";

const CONSEQUENCE: Record<EmlVerb, string> = {
  READ: "access control and authorization checks apply as for an external consumer",
  MODIFY:
    "feature control, authorization checks and prechecks apply as for an external consumer, and read-only fields cannot be written",
};

export const rap006: Rule = {
  id: "RAP006",
  title: "EML on the own business object without IN LOCAL MODE",
  severity: "info",
  check(bo) {
    return bo.methods().flatMap(({ method, anchor }) =>
      (
        [
          ["READ", method.reads],
          ["MODIFY", method.modifies],
        ] as const
      ).flatMap(([verb, parts]) =>
        // One statement can address several entities; it is reported once.
        [...new Set(parts.filter((part) => isPlainOnOwn(bo, part)).map((part) => part.range))].map(
          (range) => ({
            message: `EML ${verb} on the own business object without IN LOCAL MODE in ${method.method.text}: ${CONSEQUENCE[verb]}.`,
            uri: method.uri,
            range,
            anchor,
          }),
        ),
      ),
    );
  },
};

const isPlainOnOwn = (bo: BusinessObject, part: EmlPart): boolean =>
  part.access === undefined && bo.entityOf(part) !== undefined;
