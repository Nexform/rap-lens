import type { BodyStatement } from "../abap/statement";
import type { BehaviorMethod } from "../model";
import type { Rule } from "./rule";

/** The saver methods in which the save can still be rejected. */
const EARLY_SAVE = ["finalize", "check_before_save"];
/**
 * Changes of the database, told from the statements for internal tables that
 * begin with the same words. The older `MODIFY x FROM y` without `@` can be
 * either and is left out.
 */
const DATABASE_CHANGES = [
  /^UPDATE\s+[\w/(]/i,
  /^INSERT\s+(?:INTO\s+)?(?:[\w/]+|\([^)]*\))\s+(?:FROM|VALUES)\b/i,
  /^(?:MODIFY|DELETE)\s+(?!TABLE\b)[\w/]+\s+FROM\s+(?:TABLE\b|@)/i,
  /^DELETE\s+FROM\s+(?!MEMORY\b|SHARED\b)/i,
  // A name in parentheses is only possible for a database table.
  /^(?:MODIFY|DELETE)\s+\(/i,
];
const REGISTERED = /^CALL\s+FUNCTION\b.*\bIN\s+(UPDATE\s+TASK|BACKGROUND\s+UNIT)\b/is;
const EVENT = /^RAISE\s+ENTITY\s+EVENT\b/i;

export const rap013: Rule = {
  id: "RAP013",
  title: "Database change or event before the save",
  severity: "warning",
  check(bo) {
    return bo
      .methods()
      .filter(runsBeforeTheSave)
      .flatMap(({ method, anchor }) =>
        method.body.flatMap((statement) => {
          const effect = effectOf(statement);
          return effect === undefined
            ? []
            : [
                {
                  message: `${effect} in ${method.method.text}, before the save phase: it can become effective although the instance is never saved. It belongs in the saver method save_modified or save.`,
                  uri: method.uri,
                  range: statement.range,
                  anchor,
                },
              ];
        }),
      );
  },
};

const runsBeforeTheSave = ({ kind, method }: BehaviorMethod): boolean =>
  kind === "saver" ? EARLY_SAVE.includes(method.method.text.toLowerCase()) : kind !== "helper";

/** What the statement does outside the transactional buffer; undefined if it does nothing of the kind. */
function effectOf({ code }: BodyStatement): string | undefined {
  // A secondary connection is a transaction of its own, for example for a log.
  if (DATABASE_CHANGES.some((change) => change.test(code)) && !/\bCONNECTION\b/i.test(code)) {
    return `${/^\w+/.exec(code)?.[0].toUpperCase()} on the database`;
  }
  const registered = REGISTERED.exec(code)?.[1];
  if (registered) {
    return `CALL FUNCTION IN ${registered.replace(/\s+/g, " ").toUpperCase()}`;
  }
  return EVENT.test(code) ? "RAISE ENTITY EVENT" : undefined;
}
