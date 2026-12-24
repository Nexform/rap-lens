import { existsSync, readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { analyze, rules } from "../src/index";

const fixtures = new URL("./fixtures/", import.meta.url);

/** What each positive fixture must report; every other fixture of a rule must report nothing. */
const expected: Record<string, string[]> = {
  "RAP001/positive": ["validateStatus", "validateProduct"],
  "RAP002/positive": ["Action cancel", "Determination setNumber"],
  "RAP003/positive": ["validateStatus"],
  "RAP003/positive_reading_and_late_save": [
    "features handler get_instance_features",
    "authorization handler get_instance_authorizations",
    "precheck handler precheck_update",
    "lock handler lock",
    "function handler gettotal",
    "saver method check_before_save",
    "saver method save_modified",
    "saver method cleanup",
  ],
  "RAP004/positive": [
    "EML READ inside a loop of calculatetotal",
    "EML READ inside a loop of save_modified",
    "EML MODIFY inside a loop of set_status",
  ],
  "RAP005/positive": [
    "Z_RL_ORDER in get_instance_features",
    "Z_RL_ORDERITEM in calculatetotal",
    "Z_R_RL_ORDERITEM in validateitems",
    "Z_RL_ORDER_D in release",
  ],
  "RAP005/positive_managed_keys": ["Z_RL_ORDER in checkstatus"],
  "RAP006/positive": ["EML READ", "EML MODIFY"],
  "RAP007/positive": [
    "checkCustomer fills failed but not reported",
    "checkAmount reports an error but does not fill failed",
    "checkDate reports an error but does not fill failed",
  ],
  "RAP008/positive": ["checkCustomer", "checkDate", "checkQuantity"],
  "RAP009/positive": [
    "calculateTotal also depends on Price, Discount",
    "checkDates also depends on DeliveryDate",
  ],
  "RAP010/positive": [
    "setStatus triggers itself: its handler updates Order and triggers setStatus.",
    "roundAmount triggers itself: its handler writes Amount and triggers roundAmount.",
    "calculateNet triggers itself: its handler writes Net and triggers calculateGross, which writes Gross and triggers calculateNet.",
    "setPriority triggers itself: its handler executes recalculate, which writes Priority and triggers setPriority.",
  ],
  "RAP011/positive": [
    "Operation delete",
    "Create by association _Item",
    "Field Discount",
    "Action cancel",
    "Action Edit",
  ],
  "RAP012/positive": [
    "COMMIT ENTITIES in release",
    "CALL FUNCTION IN UPDATE TASK in release",
    "ROLLBACK ENTITIES in setnumber",
    "CALL FUNCTION IN BACKGROUND TASK in finalize",
    "CALL FUNCTION IN BACKGROUND UNIT in check_before_save",
    "COMMIT WORK in save_modified",
    "BAPI_TRANSACTION_COMMIT in post_document",
  ],
  "RAP013/positive": [
    "UPDATE on the database in release",
    "INSERT on the database in release",
    "INSERT on the database in release",
    "MODIFY on the database in release",
    "DELETE on the database in release",
    "DELETE on the database in release",
    "MODIFY on the database in release",
    "RAISE ENTITY EVENT in release",
    "UPDATE on the database in setnumber",
    "INSERT on the database in check_before_save",
  ],
};

function run(rule: string, name: string) {
  const read = (suffix: string) => {
    const url = new URL(`${rule}/${name}${suffix}`, fixtures);
    return existsSync(url) ? [{ uri: `${name}${suffix}`, text: readFileSync(url, "utf8") }] : [];
  };
  const [bdef] = read(".bdef.asbdef");
  if (!bdef) {
    throw new Error(`missing BDEF for ${rule}/${name}`);
  }
  const pool = [".clas.locals_imp.abap", ".clas.abap", ".clas.testclasses.abap"].flatMap(read);
  return analyze(bdef, () => pool).findings.filter((finding) => finding.ruleId === rule);
}

describe.each(rules.map((rule) => rule.id))("%s fixtures", (rule) => {
  const names = readdirSync(new URL(`${rule}/`, fixtures))
    .filter((file) => file.endsWith(".bdef.asbdef"))
    .map((file) => file.replace(".bdef.asbdef", ""));

  it("has a positive and a negative fixture", () => {
    expect(names).toContain("positive");
    expect(names.some((name) => name.startsWith("negative"))).toBe(true);
  });

  it("has a documentation page with its limits", () => {
    const page = new URL(`../../../docs/rules/${rule}.md`, import.meta.url);
    expect(existsSync(page)).toBe(true);
    expect(readFileSync(page, "utf8")).toMatch(/^## Limits$/m);
  });

  it.each(names)("%s", (name) => {
    const findings = run(rule, name);
    const subjects = expected[`${rule}/${name}`] ?? [];
    expect(findings.map((finding) => finding.message)).toHaveLength(subjects.length);
    subjects.forEach((subject, index) => expect(findings[index]?.message).toContain(subject));
  });
});

describe("findings", () => {
  it("point at the element name in the BDEF", () => {
    const [finding] = run("RAP001", "positive");
    expect(finding).toMatchObject({ severity: "info", uri: "positive.bdef.asbdef" });
    expect(finding?.range).toEqual({ start: { line: 16, character: 13 }, end: { line: 16, character: 27 } });
  });

  it("of RAP002 are informational, because the ABAP syntax check reports the same gap", () => {
    expect(run("RAP002", "positive").map((finding) => finding.severity)).toEqual(["info", "info"]);
  });

  it("of RAP003 point at the MODIFY statement in the pool and anchor at the validation", () => {
    const [finding] = run("RAP003", "positive");
    expect(finding).toMatchObject({ severity: "error", uri: "positive.clas.locals_imp.abap" });
    expect(finding?.range.start).toEqual({ line: 27, character: 4 });
    expect(finding?.anchor.start.line).toBe(13);
  });

  it("of RAP003 report a statement once, also when it changes several entities", () => {
    const bdef = `managed implementation in class zbp_x unique;
define behavior for Z_X alias X
{
  validation check on save { create; }
}`;
    const pool = `CLASS lhc_x DEFINITION INHERITING FROM cl_abap_behavior_handler.
  PRIVATE SECTION.
    METHODS check FOR VALIDATE ON SAVE IMPORTING keys FOR X~check.
ENDCLASS.
CLASS lhc_x IMPLEMENTATION.
  METHOD check.
    MODIFY ENTITIES OF z_x IN LOCAL MODE
      ENTITY X UPDATE FIELDS ( Status ) WITH VALUE #( ( Status = 'E' ) )
      ENTITY Item UPDATE FIELDS ( Status ) WITH VALUE #( ( Status = 'E' ) ).
  ENDMETHOD.
ENDCLASS.`;
    const { findings } = analyze({ uri: "z_x.bdef.asbdef", text: bdef }, () => [
      { uri: "zbp_x.clas.locals_imp.abap", text: pool },
    ]);
    expect(findings.map((finding) => [finding.ruleId, finding.range.start.line])).toEqual([["RAP003", 6]]);
  });

  it("of RAP011 ask the features handler of the implementation group that the element belongs to", () => {
    const bdef = `managed implementation in class zbp_x unique;
define behavior for Z_X alias X
{
  group basics implementation in class zbp_x unique { action ( features : instance ) accept; }
  group more implementation in class zbp_x_more unique {
    action ( features : instance ) reject;
    action ( features : instance ) cancel;
  }
}`;
    const handler = (
      group: string,
      action: string,
    ) => `CLASS lhc_x DEFINITION INHERITING FROM cl_abap_behavior_handler.
  PRIVATE SECTION.
    METHODS get_${group} FOR INSTANCE FEATURES IMPORTING keys REQUEST requested_features FOR X~${group} RESULT result.
ENDCLASS.
CLASS lhc_x IMPLEMENTATION.
  METHOD get_${group}.
    result = VALUE #( ( %tky = keys[ 1 ]-%tky %action-${action} = if_abap_behv=>fc-o-disabled ) ).
  ENDMETHOD.
ENDCLASS.`;
    const pools = new Map([
      ["zbp_x", handler("basics", "accept")],
      ["zbp_x_more", handler("more", "reject")],
    ]);
    const { bo, findings } = analyze({ uri: "z_x.bdef.asbdef", text: bdef }, (_, name) => {
      const text = pools.get(name);
      return text ? [{ uri: name, text }] : [];
    });
    expect(findings.filter(({ ruleId }) => ruleId === "RAP011")).toMatchObject([
      {
        message: expect.stringMatching(/^Action cancel .* get_more never sets/) as string,
        range: { start: { line: 6 } },
      },
    ]);
    const [entity] = bo.document.entities;
    expect(entity && bo.entityHandlersFor(entity).map(({ method }) => method.text)).toEqual([
      "get_basics",
      "get_more",
    ]);
  });

  it("are not reported for abstract or projection BDEFs", () => {
    const source =
      "projection; with draft;\ndefine behavior for Z_C_X { use create; validation v on save { create; } }";
    expect(analyze({ uri: "z_c_x.bdef.asbdef", text: source }, () => []).findings).toEqual([]);
  });
});

describe("rules on an extension", () => {
  const read = (path: string) => ({
    uri: path,
    text: readFileSync(new URL(path, fixtures), "utf8"),
  });
  const bdef = read("extension/z_x_rl_travel.bdef.asbdef");
  const pool = read("extension/z_bp_x_rl_travel.clas.locals_imp.abap");
  const base: Record<string, typeof bdef> = {
    "BDEF:z_i_rl_travel": read("interface/z_i_rl_travel.bdef.asbdef"),
    "DDLS:z_i_rl_travel": read("interface/z_i_rl_travel.ddls.asddls"),
    "BDEF:z_r_rl_travel": read("travel/z_r_rl_travel.bdef.asbdef"),
  };
  const check = (change: { bdef?: [string, string]; pool?: [string, string] }, withBase = true) => {
    const changed = ({ uri, text }: typeof bdef, edit: [string, string] = ["", ""]) => {
      expect(text).toContain(edit[0]);
      return { uri, text: text.replace(...edit) };
    };
    return analyze(changed(bdef, change.bdef), (type, name) => {
      const source = type === "CLAS" ? changed(pool, change.pool) : base[`${type}:${name}`];
      return source && (withBase || type === "CLAS") ? [source] : [];
    }).findings.map(({ ruleId, message }) => `${ruleId} ${message}`);
  };

  it("report what the extension adds", () => {
    expect(check({})).toEqual([]);
    expect(check({ bdef: ["    validation zzCheckRegion;\n", ""] })).toEqual([
      expect.stringMatching(/^RAP001 Validation zzCheckRegion is not listed/),
    ]);
    expect(check({ pool: ["z_i_rl_travel IN LOCAL MODE", "z_i_rl_travel"] })).toEqual([
      expect.stringMatching(/^RAP006 EML MODIFY/),
    ]);
    expect(check({ pool: ["%action-zzRate", "%action-other"] })).toEqual([
      expect.stringMatching(/^RAP011 Action zzRate/),
    ]);
  });

  it("know the fields and tables of the entity that is extended", () => {
    // EndDate can change, TravelID cannot: only the BDEF that is extended says so.
    const dependsOnEndDate: [string, string] = [
      "FIELDS ( ZZRegion TravelID )",
      "FIELDS ( ZZRegion EndDate )",
    ];
    const usesEndDate = pool.text.replace("travel-TravelID IS", "travel-EndDate IS");
    expect(usesEndDate).not.toBe(pool.text);
    const findings = (withBase: boolean) =>
      analyze(bdef, (type, name) => {
        const source =
          type === "CLAS"
            ? { ...pool, text: usesEndDate.replace(...dependsOnEndDate) }
            : base[`${type}:${name}`];
        return source && (withBase || type === "CLAS") ? [source] : [];
      }).findings.map(({ ruleId, message }) => `${ruleId} ${message}`);
    expect(findings(true)).toEqual([
      expect.stringMatching(/^RAP009 .* zzCheckRegion also depends on EndDate/),
    ]);
    expect(findings(false)).toEqual([]);

    const select = `METHOD setregion.
    SELECT region FROM z_rl_travel FOR ALL ENTRIES IN @keys WHERE travel_uuid = @keys-TravelUUID INTO TABLE @DATA(old).`;
    expect(check({ pool: ["METHOD setregion.", select] })).toEqual([
      expect.stringMatching(/^RAP005 SELECT from Z_RL_TRAVEL in setregion/),
    ]);
    expect(check({ pool: ["METHOD setregion.", select] }, false)).toEqual([]);
  });

  it("do not run on an extension of a projection", () => {
    const text =
      "extension for projection implementation in class z_x unique;\nextend behavior for X { validation v on save { create; } }";
    const { findings } = analyze({ uri: "z_x.bdef.asbdef", text }, () => [
      { uri: "z_x", text: "CLASS lhc_x DEFINITION INHERITING FROM cl_abap_behavior_handler. ENDCLASS." },
    ]);
    expect(findings).toEqual([]);
  });
});
