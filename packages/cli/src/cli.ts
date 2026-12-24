import { appendFileSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { isAbsolute, join, relative, resolve } from "node:path";
import { parseArgs } from "node:util";
import { analyze, identifyDocument, isSourceOf, type Severity, type SourceFile } from "@rap-lens/core";
import { version } from "../package.json";
import { FORMATS, SEVERITIES, toSarif, toSummary, type Report } from "./formats";

const USAGE = `Usage: rap-lens [options] <folder>

Checks the RAP business objects of an abapGit folder.

Options:
  --format <text|json|sarif|github>      Output format (default: text); github: annotations of GitHub Actions
  --sarif <file>                         Also write the findings to a file, as SARIF 2.1.0
  --summary <file>                       Also append the findings to a file, as a Markdown table
  --fail-on <error|warning|info|never>   Lowest severity that makes the exit code 1 (default: warning)
  --help                                 Show this help
  --version                              Show the version

Files are named relative to the working directory if the folder is inside it, else relative to the folder.
`;
const SKIPPED_FOLDERS = new Set(["node_modules", ".git"]);

/** What the CLI needs from the process it runs in. */
export interface Host {
  cwd: string;
  out(text: string): void;
  err(text: string): void;
}

/** Runs the CLI and returns the exit code: 0 clean, 1 findings at or above `--fail-on`, 2 usage error. */
export function run(argv: string[], host: Host): number {
  let parsed;
  try {
    parsed = parseArgs({
      args: argv,
      allowPositionals: true,
      options: {
        format: { type: "string", default: "text" },
        sarif: { type: "string" },
        summary: { type: "string" },
        "fail-on": { type: "string", default: "warning" },
        help: { type: "boolean", default: false },
        version: { type: "boolean", default: false },
      },
    });
  } catch (error) {
    host.err(`${messageOf(error)}\n\n${USAGE}`);
    return 2;
  }
  const { values: options, positionals: folders } = parsed;
  if (options.help) {
    host.out(USAGE);
    return 0;
  }
  if (options.version) {
    host.out(`${version}\n`);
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
    host.err(USAGE);
    return 2;
  }

  let report: Report;
  try {
    report = check(collect(resolve(host.cwd, folder), prefixOf(folder, host.cwd)));
    if (options.sarif !== undefined) {
      writeFileSync(resolve(host.cwd, options.sarif), toSarif(report));
    }
    if (options.summary !== undefined) {
      appendFileSync(resolve(host.cwd, options.summary), toSummary(report));
    }
  } catch (error) {
    host.err(`${messageOf(error)}\n`);
    return 2;
  }
  host.out(format(report));
  const threshold = SEVERITIES.indexOf(failOn as Severity);
  return threshold >= 0 &&
    report.findings.some((finding) => SEVERITIES.indexOf(finding.severity) >= threshold)
    ? 1
    : 0;
}

const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

/** Analyzes every behavior definition among the files, with the other files as what it refers to. */
function check(files: SourceFile[]): Report {
  const identities = new Map(files.map((file) => [file, identifyDocument(file.uri)]));
  const bdefs = files.filter((file) => identities.get(file)?.type === "BDEF");
  return {
    findings: bdefs.flatMap(
      (bdef) =>
        analyze(bdef, (type, name) => files.filter((file) => isSourceOf(identities.get(file), type, name)))
          .findings,
    ),
    behaviorDefinitions: bdefs.length,
  };
}

/** The path from the working directory to the folder; empty if the folder is not inside it. */
function prefixOf(folder: string, cwd: string): string {
  const path = relative(cwd, resolve(cwd, folder)).replace(/\\/g, "/");
  return isAbsolute(path) || /^\.\.(?:\/|$)/.test(path) ? "" : path;
}

/** Reads every source that RAP Lens knows below a folder; its URI is the path behind `prefix`, with forward slashes. */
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
