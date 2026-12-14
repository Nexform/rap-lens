import type { BusinessObject } from "../model";
import type { Range } from "../text";

export type Severity = "error" | "warning" | "info";

export interface Finding {
  ruleId: string;
  severity: Severity;
  message: string;
  /** Document the finding is shown in: the BDEF or a behavior pool include. */
  uri: string;
  range: Range;
  /** The BDEF element the finding is about. Suppression comments refer to this position. */
  anchor: Range;
}

export interface Rule {
  id: string;
  title: string;
  severity: Severity;
  check(bo: BusinessObject): Omit<Finding, "ruleId" | "severity">[];
}
