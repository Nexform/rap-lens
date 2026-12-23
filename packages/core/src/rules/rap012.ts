import type { BodyStatement } from "../abap/statement";
import type { Rule } from "./rule";

const CONTROL = /^(?:COMMIT|ROLLBACK)\s+(?:WORK|ENTITIES)\b/i;
/** With DESTINATION the call runs in a session of its own and ends the transaction there. */
const BAPI = /^CALL\s+FUNCTION\s+'(BAPI_TRANSACTION_(?:COMMIT|ROLLBACK))'(?!.*\bDESTINATION\b)/is;

export const rap012: Rule = {
  id: "RAP012",
  title: "COMMIT or ROLLBACK in a behavior pool",
  severity: "error",
  check(bo) {
    return bo.methods().flatMap(({ method, anchor }) =>
      method.body.flatMap((statement) => {
        const control = controlOf(statement);
        return control === undefined
          ? []
          : [
              {
                message: `${control} in ${method.method.text}: the transaction belongs to the RAP framework, and a handler or saver method that ends it causes a runtime error.`,
                uri: method.uri,
                range: statement.range,
                anchor,
              },
            ];
      }),
    );
  },
};

/** The statement or BAPI that ends the transaction; undefined for any other statement. */
const controlOf = ({ code, text }: BodyStatement): string | undefined =>
  // The name of a function module is a literal, so it is only in the text.
  CONTROL.exec(code)?.[0].toUpperCase() ?? BAPI.exec(text)?.[1]?.toUpperCase();
