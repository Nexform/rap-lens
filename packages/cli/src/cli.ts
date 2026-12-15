import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import {
  analyze,
  identifyDocument,
  isSourceOf,
  ruleDocumentation,
  rules,
  type Finding,
  type Severity,
  type SourceFile,
} from "@rap-lens/core";
import { version } from "../package.json";

const USAGE = `Usage: rap-lens [options] <folder>

Checks the RAP business objects of an abapGit folder.

Options:
  --format <text|json|sarif>             Output format (default: text)
  --fail-on <error|warning|info|never>   Lowest severity that makes the exit code 1 (default: warning)
  --help                                 Show this help
  --version                              Show the version
`;
const SEVERITIES: readonly Severity[] = ["info", "warning", "error"];
const SARIF_LEVELS = { info: "note", warning: "warning", error: "error" } as const;
const SKIPPED_FOLDERS = new Set(["node_modules", ".git"]);

export interface Output {
  out(text: string): void;
  err(text: string): void;
}

/** Runs the CLI and returns the exit code: 0 clean, 1 findings at or above `--fail-on`, 2 usage error. */
export function run(argv: string[], output: Output): number {
  let options: { format: string; "fail-on": string; help: boolean; version: boolean };
  let folders: string[];
  try {
    const parsed = parseArgs({
      args: argv,
      allowPositionals: true,
      options: {
        format: { type: "string", default: "text" },
        "fail-on": { type: "string", default: "warning" },
        help: { type: "boolean", default: false },
        version: { type: "boolean", default: false },
      },
    });
    options = parsed.values;
    folders = parsed.positionals;
  } catch (error) {
    output.err(`${error instanceof Error ? error.message : String(error)}\n\n${USAGE}`);
    return 2;
  }
  if (options.help) {
    output.out(USAGE);
    return 0;
  }
  if (options.version) {
    output.out(`${version}\n`);
    return 0;
  }
  // Not `FORMATS[...]` alone: that would also find what every object inherits, such as `toString`.
  const format = Object.hasOwn(FORMATS, options.format) ? FORMATS[options.format] : undefined;
  const failOn = options["fail-on"];
  const [folder] = folders;
  if (
    !format ||
    folders.length !== 1 ||
    !folder ||
    !(failOn === "never" || SEVERITIES.includes(failOn as Severity))
  ) {
    output.err(USAGE);
    return 2;
  }

  let files: SourceFile[];
  try {
    files = collect(folder, "");
  } catch (error) {
    output.err(`Cannot read ${folder}: ${error instanceof Error ? error.message : String(error)}\n`);
    return 2;
  }
  const identities = new Map(files.map((file) => [file, identifyDocument(file.uri)]));
  const bdefs = files.filter((file) => identities.get(file)?.type === "BDEF");
  const findings = bdefs.flatMap(
    (bdef) =>
      analyze(bdef, (type, name) => files.filter((file) => isSourceOf(identities.get(file), type, name)))
        .findings,
  );
  output.out(format(findings, bdefs.length));
  const threshold = SEVERITIES.indexOf(failOn as Severity);
  return threshold >= 0 && findings.some((finding) => SEVERITIES.indexOf(finding.severity) >= threshold)
    ? 1
    : 0;
}

/** Reads every source that RAP Lens knows below a folder; URIs are paths relative to it with forward slashes. */
function collect(folder: string, prefix: string): SourceFile[] {
  return readdirSync(folder, { withFileTypes: true })
    .sort((left, right) => left.name.localeCompare(right.name))
    .flatMap((entry) => {
      const uri = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        return SKIPPED_FOLDERS.has(entry.name) ? [] : collect(join(folder, entry.name), uri);
      }
      return identifyDocument(uri) ? [{ uri, text: readFileSync(join(folder, entry.name), "utf8") }] : [];
    });
}

const FORMATS: Record<string, (findings: Finding[], bdefs: number) => string> = {
  text(findings, bdefs) {
    const lines = findings.map(
      (finding) =>
        `${finding.uri}:${finding.range.start.line + 1}:${finding.range.start.character + 1} ${finding.severity} ${finding.ruleId} ${finding.message}`,
    );
    return [...lines, `${findings.length} finding(s) in ${bdefs} behavior definition(s)`, ""].join("\n");
  },
  json(findings, bdefs) {
    return `${JSON.stringify({ version, behaviorDefinitions: bdefs, findings }, null, 2)}\n`;
  },
  sarif(findings) {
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
                  artifactLocation: { uri: finding.uri },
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
  },
};
