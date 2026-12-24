import { emlVerb } from "../abap/eml";
import type { BehaviorMethod } from "../model";
import type { Rule } from "./rule";

/** Handlers that are called to answer a question or to check, at any time and more than once. */
const READING: readonly BehaviorMethod["kind"][] = [
  "features",
  "authorization",
  "precheck",
  "lock",
  "read",
  "function",
];
/** The saver methods behind `finalize`, the last step in which data can change. */
const AFTER_FINALIZE = ["check_before_save", "adjust_numbers", "save", "save_modified", "cleanup"];

export const rap003: Rule = {
  id: "RAP003",
  title: "EML MODIFY in a method that must not change data",
  severity: "error",
  check(bo) {
    return bo.methods().flatMap((owner) => {
      const reason = reasonAgainst(owner);
      const { method, anchor } = owner;
      return reason === undefined
        ? []
        : method.body
            .filter((statement) => emlVerb(statement) === "MODIFY")
            .map(({ range }) => ({ message: reason, uri: method.uri, range, anchor }));
    });
  },
};

/** Why the method must not change data with EML; undefined if it may. */
function reasonAgainst({ method, kind, element }: BehaviorMethod): string | undefined {
  const name = method.method.text;
  if (kind === "validation") {
    return `The handler of validation ${element?.name.text ?? name} changes data with EML MODIFY. A validation must not modify instances: that is a runtime error.`;
  }
  if (READING.includes(kind)) {
    return `The ${kind} handler ${name} changes data with EML MODIFY. It must not modify instances: that is a runtime error.`;
  }
  if (kind === "saver" && AFTER_FINALIZE.includes(name.toLowerCase())) {
    return `The saver method ${name} changes data with EML MODIFY. After finalize that is a runtime error.`;
  }
  return undefined;
}
