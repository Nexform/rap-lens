import { ruleDocumentation, rules, type Finding, type Severity } from "@rap-lens/core";
import { version } from "../package.json";

/** What a run has found. */
export interface Report {
  findings: Finding[];
  behaviorDefinitions: number;
}

/** Severities from the lowest to the highest. */
export const SEVERITIES: readonly Severity[] = ["info", "warning", "error"];
const SARIF_LEVELS = { info: "note", warning: "warning", error: "error" } as const;
const GITHUB_COMMANDS = { info: "notice", warning: "warning", error: "error" } as const;
/** GitHub takes a summary of at most 1 MiB. */
const SUMMARY_ROWS = 1000;

const total = ({ findings, behaviorDefinitions }: Report): string =>
  `${findings.length} finding(s) in ${behaviorDefinitions} behavior definition(s)`;

/** One line per finding, with a position that terminals and editors can follow. */
function toText(report: Report): string {
  const lines = report.findings.map(
    ({ uri, range, severity, ruleId, message }) =>
      `${uri}:${range.start.line + 1}:${range.start.character + 1} ${severity} ${ruleId} ${message}`,
  );
  return [...lines, total(report), ""].join("\n");
}

function toJson({ findings, behaviorDefinitions }: Report): string {
  return `${JSON.stringify({ version, behaviorDefinitions, findings }, null, 2)}\n`;
}

export function toSarif({ findings }: Report): string {
  const sarif = {
    $schema: "https://json.schemastore.org/sarif-2.1.0.json",
    version: "2.1.0",
    runs: [
      {
        tool: {
          driver: {
            name: "RAP Lens",
            version,
            informationUri: "https://github.com/Nexform/rap-lens",
            rules: rules.map((rule) => ({
              id: rule.id,
              shortDescription: { text: rule.title },
              helpUri: ruleDocumentation(rule.id),
              defaultConfiguration: { level: SARIF_LEVELS[rule.severity] },
            })),
          },
        },
        results: findings.map((finding) => ({
          ruleId: finding.ruleId,
          level: SARIF_LEVELS[finding.severity],
          message: { text: finding.message },
          locations: [
            {
              physicalLocation: {
                // A URI, not a path: the file of a namespaced object starts with `#`.
                artifactLocation: { uri: finding.uri.split("/").map(encodeURIComponent).join("/") },
                region: {
                  startLine: finding.range.start.line + 1,
                  startColumn: finding.range.start.character + 1,
                  endLine: finding.range.end.line + 1,
                  endColumn: finding.range.end.character + 1,
                },
              },
            },
          ],
        })),
      },
    ],
  };
  return `${JSON.stringify(sarif, null, 2)}\n`;
}

/** Workflow commands of GitHub Actions: they show each finding at its line of the pull request. */
function toAnnotations(report: Report): string {
  const lines = report.findings.map(({ severity, uri, range: { start, end }, ruleId, message }) =>
    command(
      GITHUB_COMMANDS[severity],
      {
        file: uri,
        line: start.line + 1,
        endLine: end.line + 1,
        // GitHub takes columns only for a range within one line.
        ...(start.line === end.line ? { col: start.character + 1, endColumn: end.character + 1 } : {}),
        title: ruleId,
      },
      message,
    ),
  );
  if (report.behaviorDefinitions === 0) {
    lines.push(command("warning", { title: "RAP Lens" }, "No behavior definition found. Check the path."));
  }
  return [...lines, total(report), ""].join("\n");
}

function command(name: string, properties: Record<string, string | number>, message: string): string {
  const escapeData = (text: string): string =>
    text.replace(/%/g, "%25").replace(/\r/g, "%0D").replace(/\n/g, "%0A");
  const escapeProperty = (text: string): string => escapeData(text).replace(/:/g, "%3A").replace(/,/g, "%2C");
  const list = Object.entries(properties).map(([key, value]) => `${key}=${escapeProperty(String(value))}`);
  return `::${name} ${list.join(",")}::${escapeData(message)}`;
}

/** The findings as a Markdown table, the most severe first. */
export function toSummary(report: Report): string {
  const findings = [...report.findings].sort(
    (left, right) => SEVERITIES.indexOf(right.severity) - SEVERITIES.indexOf(left.severity),
  );
  const cell = (text: string): string => text.replace(/\|/g, "\\|");
  const rows = findings
    .slice(0, SUMMARY_ROWS)
    .map(
      ({ severity, ruleId, message, uri, range }) =>
        `| ${severity} | [${ruleId}](${ruleDocumentation(ruleId)}) | ${cell(message)} | \`${cell(uri)}:${range.start.line + 1}\` |`,
    );
  return [
    "## RAP Lens",
    "",
    `${total(report)}.`,
    ...(rows.length > 0
      ? ["", "| Severity | Rule | Finding | Place |", "| --- | --- | --- | --- |", ...rows]
      : []),
    ...(findings.length > SUMMARY_ROWS ? ["", `Only the first ${SUMMARY_ROWS} findings are listed.`] : []),
    "",
    "",
  ].join("\n");
}

/** What `--format` can name. */
export const FORMATS: Readonly<Record<string, (report: Report) => string>> = {
  text: toText,
  json: toJson,
  sarif: toSarif,
  github: toAnnotations,
};
