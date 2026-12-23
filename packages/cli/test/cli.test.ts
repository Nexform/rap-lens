import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { rules } from "@rap-lens/core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { run } from "../src/cli";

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
    MODIFY ENTITIES OF z_x IN LOCAL MODE
      ENTITY X UPDATE FIELDS ( Status ) WITH VALUE #( ( %tky = keys[ 1 ]-%tky Status = 'E' ) ).
  ENDMETHOD.
ENDCLASS.`;

let folder: string;

function cli(...args: string[]) {
  let out = "";
  let err = "";
  const code = run(args, { out: (text) => (out += text), err: (text) => (err += text) });
  return { code, out, err };
}

beforeAll(() => {
  folder = mkdtempSync(join(tmpdir(), "rap-lens-"));
  mkdirSync(join(folder, "src", "node_modules"), { recursive: true });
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
        "src/zbp_x.clas.locals_imp.abap:7:5 warning RAP003 The handler of validation check changes data " +
        "with EML MODIFY. Validations run in the save sequence and must not modify instances.\n" +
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
        { ruleId: "RAP003", severity: "warning" },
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
