import { emlVerb } from "../abap/eml";
import type { Rule } from "./rule";

const ADVICE = {
  READ: "Read all instances with one statement before the loop.",
  MODIFY: "Collect the changes in the loop and run one statement for all instances after it.",
};

export const rap004: Rule = {
  id: "RAP004",
  title: "EML statement inside a loop",
  severity: "warning",
  check(bo) {
    return bo.methods().flatMap(({ method, anchor }) =>
      method.body.flatMap((statement) => {
        const verb = statement.inLoop && emlVerb(statement);
        return verb
          ? [
              {
                message: `EML ${verb} inside a loop of ${method.method.text}: the business object is called once per pass. ${ADVICE[verb]}`,
                uri: method.uri,
                range: statement.range,
                anchor,
              },
            ]
          : [];
      }),
    );
  },
};
