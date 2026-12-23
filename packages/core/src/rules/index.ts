import type { BdefDocument, Comment } from "../bdef/ast";
import type { BusinessObject } from "../model";
import { rap001 } from "./rap001";
import { rap002 } from "./rap002";
import { rap003 } from "./rap003";
import { rap004 } from "./rap004";
import { rap005 } from "./rap005";
import { rap006 } from "./rap006";
import { rap007 } from "./rap007";
import { rap008 } from "./rap008";
import { rap009 } from "./rap009";
import { rap010 } from "./rap010";
import { rap011 } from "./rap011";
import { rap012 } from "./rap012";
import { rap013 } from "./rap013";
import type { Finding, Rule } from "./rule";

export const rules: readonly Rule[] = [
  rap001,
  rap002,
  rap003,
  rap004,
  rap005,
  rap006,
  rap007,
  rap008,
  rap009,
  rap010,
  rap011,
  rap012,
  rap013,
];

/** Where the documentation of a rule is published; each rule has a page `docs/rules/<ID>.md`. */
export const ruleDocumentation = (ruleId: string): string =>
  `https://github.com/Nexform/rap-lens/blob/main/docs/rules/${ruleId}.md`;

const SUPPRESSION = /rap-lens-disable(-next-line)?\s+(RAP\d{3}(?:\s*,\s*RAP\d{3})*)/i;

/** Rules look at declared behavior: a projection, an interface or an abstract BDEF has none of its own. */
const declaresBehavior = ({ implementationType, extension }: BdefDocument): boolean =>
  extension
    ? extension.of === undefined
    : implementationType === "managed" || implementationType === "unmanaged";

/**
 * Runs all rules on a BO, or on what an extension adds to one. A BDEF comment switches rules off:
 * `// rap-lens-disable-next-line RAP001` for the element on the next line,
 * `// rap-lens-disable RAP001, RAP002` for the whole BDEF.
 */
export function runRules(bo: BusinessObject): Finding[] {
  if (!declaresBehavior(bo.document)) {
    return [];
  }
  const suppressed = suppressions(bo.document.comments);
  return rules.flatMap((rule) =>
    rule
      .check(bo)
      .filter((finding) => !suppressed(rule.id, finding.anchor.start.line))
      .map((finding) => ({ ruleId: rule.id, severity: rule.severity, ...finding })),
  );
}

function suppressions(comments: Comment[]): (ruleId: string, line: number) => boolean {
  const everywhere = new Set<string>();
  const byLine = new Map<number, Set<string>>();
  for (const comment of comments) {
    const match = SUPPRESSION.exec(comment.text);
    if (!match) {
      continue;
    }
    const ids = (match[2] as string).toUpperCase().split(/\s*,\s*/);
    const target = match[1] ? (byLine.get(comment.range.end.line + 1) ?? new Set<string>()) : everywhere;
    ids.forEach((id) => target.add(id));
    if (match[1]) {
      byLine.set(comment.range.end.line + 1, target);
    }
  }
  return (ruleId, line) => everywhere.has(ruleId) || (byLine.get(line)?.has(ruleId) ?? false);
}
