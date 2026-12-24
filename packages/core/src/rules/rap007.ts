import type { BodyStatement } from "../abap/statement";
import type { Rule } from "./rule";

type Response = "failed" | "reported";

/** A row that the method builds itself; what it hands on from an EML response comes with its own messages. */
const FAILS = /^(?:APPEND|INSERT)\b(?!\s+LINES\s+OF\b).*\bfailed\b|^failed\b[\w/-]*\s*=\s*VALUE\b/is;
const REPORTS_ERROR = /\b(?:severity|ms)-error\b/i;
/** The additions FAILED and REPORTED of an EML statement, and the variable they fill: it may be the parameter. */
const EML_ADDITION = /\b(?:FAILED|REPORTED)\s+((?:DATA|FINAL)\([^)]*\)|[\w<>-]+)/gi;

/** True if the statement uses the response parameter of this name. */
const uses = ({ code }: BodyStatement, response: Response): boolean =>
  new RegExp(String.raw`\b${response}\b`, "i").test(code.replace(EML_ADDITION, "$1"));

export const rap007: Rule = {
  id: "RAP007",
  title: "Validation fills only one of failed and reported",
  severity: "warning",
  check(bo) {
    return bo
      .methods()
      .filter(({ kind }) => kind === "validation")
      .flatMap(({ method, element, anchor }) => {
        const { body } = method;
        const isUsed = (response: Response): boolean => body.some((statement) => uses(statement, response));
        const name = element && "name" in element ? element.name.text : method.method.text;
        const finding = (statement: BodyStatement | undefined, text: string) =>
          statement
            ? [{ message: `Validation ${name} ${text}`, uri: method.uri, range: statement.range, anchor }]
            : [];
        if (!isUsed("reported")) {
          return finding(
            body.find(({ code }) => FAILS.test(code)),
            "fills failed but not reported: the save is rejected and nobody is told why.",
          );
        }
        if (!isUsed("failed") && body.some(({ code }) => REPORTS_ERROR.test(code))) {
          return finding(
            body.find((statement) => uses(statement, "reported")),
            "reports an error but does not fill failed: the message is shown and the instance is saved anyway.",
          );
        }
        return [];
      });
  },
};
