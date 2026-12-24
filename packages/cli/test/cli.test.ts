import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { rules } from "@rap-lens/core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { run } from "../src/cli";
import { FORMATS } from "../src/formats";

const BDEF = `managed implementation in class zbp_x unique;
define behavior for Z_X alias X {
  create;
  validation check on save { create; }
  determination init on modify { create; }
}`;
const POOL = `CLASS lhc_x DEFINITION INHERITING FROM cl_abap_behavior_handler.
  PRIVATE SECTION.
    METHODS check FOR VALIDATE ON SAVE IMPORTING keys FOR X~check.
ENDCLASS.
CLASS lhc_x IMPLEMENTATION.
  METHOD check.
    INSERT z_x_log
      FROM @( VALUE #( id = keys[ 1 ]-Id ) ).
  ENDMETHOD.
ENDCLASS.`;

let folder: string;

const cli = (...args: string[]) => cliIn(process.cwd(), ...args);

function cliIn(cwd: string, ...args: string[]) {
  let out = "";
  let err = "";
  const code = run(args, { cwd, out: (text) => (out += text), err: (text) => (err += text) });
  return { code, out, err };
}

beforeAll(() => {
  folder = mkdtempSync(join(tmpdir(), "rap-lens-"));
  mkdirSync(join(folder, "src", "node_modules", "empty"), { recursive: true });
  writeFileSync(join(folder, "src", "z_x.bdef.asbdef"), BDEF);
  writeFileSync(join(folder, "src", "zbp_x.clas.locals_imp.abap"), POOL);
  writeFileSync(join(folder, "src", "node_modules", "z_y.bdef.asbdef"), BDEF);
  writeFileSync(join(folder, "README.md"), "not a source");
});

afterAll(() => rmSync(folder, { recursive: true, force: true }));

describe("rap-lens cli", () => {
  it("prints findings as text and fails on warnings", () => {
    const result = cli(folder);
    expect(result.out).toBe(
      "src/z_x.bdef.asbdef:5:17 info RAP002 Determination init has no handler method in ZBP_X.\n" +
        "src/zbp_x.clas.locals_imp.abap:7:5 warning RAP013 INSERT on the database in check, before the save " +
        "phase: it can become effective although the instance is never saved. It belongs in the saver method " +
        "save_modified or save.\n" +
        "2 finding(s) in 1 behavior definition(s)\n",
    );
    expect(result.code).toBe(1);
  });

  it("honors --fail-on", () => {
    expect(cli("--fail-on", "error", folder).code).toBe(0);
    expect(cli("--fail-on", "never", folder).code).toBe(0);
    expect(cli("--fail-on", "info", folder).code).toBe(1);
  });

  it("writes JSON", () => {
    const parsed: unknown = JSON.parse(cli("--format", "json", folder).out);
    expect(parsed).toMatchObject({
      behaviorDefinitions: 1,
      findings: [
        { ruleId: "RAP002", severity: "info" },
        { ruleId: "RAP013", severity: "warning" },
      ],
    });
  });

  it("writes SARIF 2.1.0", () => {
    const sarif = JSON.parse(cli("--format", "sarif", folder).out) as {
      version: string;
      runs: [{ tool: { driver: { rules: { id: string }[] } }; results: unknown[] }];
    };
    expect(sarif.version).toBe("2.1.0");
    expect(sarif.runs[0].tool.driver.rules.map((rule) => rule.id)).toEqual(rules.map((rule) => rule.id));
    expect(sarif.runs[0].results[0]).toMatchObject({
      ruleId: "RAP002",
      level: "note",
      locations: [
        {
          physicalLocation: {
            artifactLocation: { uri: "src/z_x.bdef.asbdef" },
            region: { startLine: 5, startColumn: 17 },
          },
        },
      ],
    });
  });

  it("names files relative to the working directory, or to the folder if that is elsewhere", () => {
    const firstFile = (cwd: string, path: string) => cliIn(cwd, path).out.split(":")[0];
    expect(firstFile(folder, "src")).toBe("src/z_x.bdef.asbdef");
    expect(firstFile(folder, ".")).toBe("src/z_x.bdef.asbdef");
    expect(firstFile(folder, join(folder, "src"))).toBe("src/z_x.bdef.asbdef");
    expect(firstFile(join(folder, "src"), "..")).toBe("src/z_x.bdef.asbdef");
    expect(firstFile(join(folder, "src"), folder)).toBe("src/z_x.bdef.asbdef");
  });

  it("writes annotations for GitHub Actions", () => {
    const { out, code } = cliIn(folder, "--format", "github", "src");
    expect(out.split("\n")).toEqual([
      "::notice file=src/z_x.bdef.asbdef,line=5,endLine=5,col=17,endColumn=21,title=RAP002::" +
        "Determination init has no handler method in ZBP_X.",
      // The statement spans two lines, so it has no columns.
      "::warning file=src/zbp_x.clas.locals_imp.abap,line=7,endLine=8,title=RAP013::" +
        "INSERT on the database in check, before the save phase: it can become effective although the " +
        "instance is never saved. It belongs in the saver method save_modified or save.",
      "2 finding(s) in 1 behavior definition(s)",
      "",
    ]);
    expect(code).toBe(1);
  });

  it("says in an annotation that a path holds no behavior definition", () => {
    const { out, code } = cliIn(folder, "--format", "github", "src/node_modules/empty");
    expect(out).toContain("::warning title=RAP Lens::No behavior definition found. Check the path.");
    expect(code).toBe(0);
  });

  it("escapes what a workflow command would misread", () => {
    const finding = {
      ruleId: "RAP001",
      severity: "error" as const,
      message: "100%\nsure, or: not",
      uri: "a,b:c/z.bdef.asbdef",
      range: { start: { line: 0, character: 0 }, end: { line: 0, character: 1 } },
    };
    const report = { findings: [{ ...finding, anchor: finding.range }], behaviorDefinitions: 1 };
    expect(FORMATS.github?.(report)).toContain(
      "::error file=a%2Cb%3Ac/z.bdef.asbdef,line=1,endLine=1,col=1,endColumn=2,title=RAP001::100%25%0Asure, or: not\n",
    );
  });

  it("writes SARIF and a summary to files, beside the output", () => {
    const summary = join(folder, "summary.md");
    writeFileSync(summary, "What another step has written\n");
    const { out } = cliIn(folder, "--sarif", "out.sarif", "--summary", "summary.md", "src");
    expect(out).toMatch(/^src\/z_x\.bdef\.asbdef:5:17 info RAP002/);
    expect(JSON.parse(readFileSync(join(folder, "out.sarif"), "utf8"))).toEqual(
      JSON.parse(cliIn(folder, "--format", "sarif", "src").out),
    );
    const text = readFileSync(summary, "utf8");
    expect(text).toMatch(/^What another step has written\n## RAP Lens\n\n2 finding\(s\) in 1 /);
    // The most severe finding comes first.
    expect(text.split("\n").filter((line) => /^\| (?:warning|info)/.test(line))).toEqual([
      expect.stringMatching(/^\| warning \| \[RAP013\]\(.*RAP013\.md\) \| .* \| `src\/zbp_x.*:7` \|$/),
      expect.stringMatching(/^\| info \| \[RAP002\]/),
    ]);
  });

  it("writes the path of a namespaced object as a URI into SARIF", () => {
    const bdef = `managed; with draft;
define behavior for /NS/X { validation check on save { create; } draft determine action Prepare { } }`;
    writeFileSync(join(folder, "src", "node_modules", "#ns#x.bdef.asbdef"), bdef);
    const { out } = cliIn(folder, "--format", "sarif", "src/node_modules");
    expect(out).toContain('"src/node_modules/%23ns%23x.bdef.asbdef"');
    expect(out).not.toContain('"src/node_modules/#ns');
  });

  it("rejects bad usage with exit code 2", () => {
    expect(cli().code).toBe(2);
    expect(cli("--format", "xml", folder).code).toBe(2);
    // A name that every JavaScript object knows is still not a format.
    expect(cli("--format", "toString", folder).code).toBe(2);
    expect(cli("--unknown", folder).code).toBe(2);
    expect(cli(join(folder, "missing")).code).toBe(2);
    expect(cli("--help")).toMatchObject({ code: 0 });
  });
});
