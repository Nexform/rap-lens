import { ruleDocumentation, type Finding } from "@rap-lens/core";
import { DiagnosticSeverity, type Diagnostic } from "vscode-languageserver";

const SEVERITIES = {
  error: DiagnosticSeverity.Error,
  warning: DiagnosticSeverity.Warning,
  info: DiagnosticSeverity.Information,
} as const;

export interface DiagnosticsPublisher {
  /** Replaces what the BDEF `owner` contributes: its findings, in whatever document they lie. */
  publish(owner: string, findings: Finding[]): void;
  /** Removes everything a closed BDEF contributed, also its own empty entry. */
  retract(owner: string): void;
}

/**
 * The findings of one BDEF can lie in several documents, the BDEF and its
 * behavior pool, and one document can carry findings of several BDEFs. LSP
 * replaces all diagnostics of a document at once, so the publisher remembers
 * what each BDEF contributed and always sends the sum.
 */
export function diagnosticsPublisher(
  send: (uri: string, diagnostics: Diagnostic[]) => void,
): DiagnosticsPublisher {
  /** Per target document: the diagnostics each BDEF contributed. */
  const published = new Map<string, Map<string, Diagnostic[]>>();

  const publish = (owner: string, findings: Finding[]): void => {
    const byTarget = new Map<string, Diagnostic[]>([[owner, []]]);
    for (const finding of findings) {
      const diagnostics = byTarget.get(finding.uri) ?? [];
      diagnostics.push({
        range: finding.range,
        severity: SEVERITIES[finding.severity],
        source: "rap-lens",
        code: finding.ruleId,
        codeDescription: { href: ruleDocumentation(finding.ruleId) },
        message: finding.message,
      });
      byTarget.set(finding.uri, diagnostics);
    }
    const targets = new Set(byTarget.keys());
    for (const [target, owners] of published) {
      if (owners.has(owner)) {
        targets.add(target);
      }
    }
    for (const target of targets) {
      const owners = published.get(target) ?? new Map<string, Diagnostic[]>();
      const own = byTarget.get(target);
      if (own) {
        owners.set(owner, own);
      } else {
        owners.delete(owner);
      }
      if (owners.size > 0) {
        published.set(target, owners);
      } else {
        published.delete(target);
      }
      send(target, [...owners.values()].flat());
    }
  };

  return {
    publish,
    retract(owner) {
      publish(owner, []);
      const owners = published.get(owner);
      owners?.delete(owner);
      if (owners?.size === 0) {
        published.delete(owner);
      }
    },
  };
}
