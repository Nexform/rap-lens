import type { BodyStatement } from "../abap/statement";
import { type BehaviorMethod, runsBeforeTheSave } from "../model";
import type { Rule } from "./rule";

const CONTROL = /^(?:COMMIT|ROLLBACK)\s+(?:WORK|ENTITIES)\b/i;
/** With DESTINATION the call runs in a session of its own and ends the transaction there. */
const BAPI = /^CALL\s+FUNCTION\s+'(BAPI_TRANSACTION_(?:COMMIT|ROLLBACK))'(?!.*\bDESTINATION\b)/is;
/** Calls that are only registered, and run with the commit. */
const REGISTERED = /^CALL\s+FUNCTION\b.*\b(IN\s+(?:UPDATE\s+TASK|BACKGROUND\s+(?:TASK|UNIT)))\b/is;

export const rap012: Rule = {
  id: "RAP012",
  title: "COMMIT, ROLLBACK or early update task in a behavior pool",
  severity: "error",
  check(bo) {
    return bo.methods().flatMap((owner) => {
      const { method, anchor } = owner;
      return method.body.flatMap((statement) => {
        const message = reasonAgainst(statement, owner);
        return message === undefined ? [] : [{ message, uri: method.uri, range: statement.range, anchor }];
      });
    });
  },
};

/** Why the statement ends in a runtime error in this method; undefined if it does not. */
function reasonAgainst({ code, text }: BodyStatement, owner: BehaviorMethod): string | undefined {
  const name = owner.method.method.text;
  // The name of a function module is a literal, so it is only in the text.
  const control = CONTROL.exec(code)?.[0] ?? BAPI.exec(text)?.[1];
  if (control) {
    return `${control.toUpperCase()} in ${name}: the transaction belongs to the RAP framework, and a handler or saver method that ends it causes a runtime error.`;
  }
  const registered = REGISTERED.exec(code)?.[1];
  return registered && runsBeforeTheSave(owner)
    ? `CALL FUNCTION ${registered.toUpperCase()} in ${name}, before the save phase, causes a runtime error. It belongs in the saver method save_modified or save.`
    : undefined;
}
