import { describe, expect, it } from "vitest";
import { identifyDocument, isLocalTypesInclude, isSourceOf, opensObject } from "../src/index";

describe("identifyDocument", () => {
  it("reads abapGit and ABAP file format names", () => {
    expect(identifyDocument("src/zr_travel.bdef.asbdef")).toEqual({
      type: "BDEF",
      names: ["zr_travel"],
      scope: "",
    });
    expect(identifyDocument("src/#dmo#r_travel_d.bdef.asbdef")?.names).toEqual(["/dmo/r_travel_d"]);
    expect(identifyDocument("adt://dest/pkg/(dmo)r_travel_d.bdef.abdl")?.names).toEqual(["/dmo/r_travel_d"]);
    expect(identifyDocument("C:\\repo\\src\\zbp_travel.clas.locals_imp.abap")).toEqual({
      type: "CLAS",
      names: ["zbp_travel"],
      scope: "",
    });
    expect(identifyDocument("src/zcl_x.clas.testclasses.abap")?.type).toBe("CLAS");
    expect(identifyDocument("README.md")).toBeUndefined();
  });

  it("reads ADT for Eclipse paths, also namespaced and double-encoded ones", () => {
    const uri = "semanticfs:/P01_100_user_en/.adt/wbobj2/bo/bdef/z_r_rl_travel/z_r_rl_travel.asbdef";
    expect(identifyDocument(uri)).toEqual({
      type: "BDEF",
      names: ["z_r_rl_travel"],
      scope: "semanticfs:/p01_100_user_en",
    });
    const cloud =
      "semanticfs:/TRL_EN/.adt/wbobj2/bo/bdef/%252fdmo%252fr_travel_d/%252fdmo%252fr_travel_d.apbdef";
    expect(identifyDocument(cloud)?.names).toEqual(["/dmo/r_travel_d"]);
    const include = identifyDocument(
      "semanticfs:/P01_100_user_en/.adt/classlib/classes/z_bp_rl_travel/includes/implementations.acinc",
    );
    expect(include?.type).toBe("ABAP");
    expect(isSourceOf(include, "CLAS", "Z_BP_RL_TRAVEL")).toBe(true);
    expect(isSourceOf(include, "CLAS", "z_bp_other")).toBe(false);
  });

  it("tells data definitions, classes and BDEFs apart where the name of the file allows it", () => {
    const view = identifyDocument("src/#dmo#c_travel.ddls.asddls");
    expect(view).toEqual({ type: "DDLS", names: ["/dmo/c_travel"], scope: "" });
    expect(identifyDocument("src/zc_travel.ddls.acds")?.type).toBe("DDLS");
    expect(isSourceOf(view, "DDLS", "/DMO/C_Travel")).toBe(true);
    expect(isSourceOf(view, "CLAS", "/dmo/c_travel")).toBe(false);
    expect(isSourceOf(identifyDocument("src/zc_travel.bdef.asbdef"), "BDEF", "zc_travel")).toBe(true);
    expect(isSourceOf(identifyDocument("src/zc_travel.bdef.asbdef"), "DDLS", "zc_travel")).toBe(false);
    // In Eclipse the path of a data definition does not say what it is: its text decides.
    const adt = identifyDocument("semanticfs:/P/.adt/ddic/ddl/sources/zc_travel/zc_travel.asddls");
    expect([isSourceOf(adt, "DDLS", "zc_travel"), isSourceOf(adt, "CLAS", "zc_travel")]).toEqual([
      true,
      true,
    ]);
    expect(isSourceOf(adt, "BDEF", "zc_travel")).toBe(false);
  });
});

describe("isLocalTypesInclude", () => {
  it("accepts the includes with local types in both naming schemes", () => {
    const folder = "abap:/repotree-v1/dest/Source%20Code%20Library/Classes/ZBP_TRAVEL";
    expect(isLocalTypesInclude(`${folder}/zbp_travel.clas.definitions.abap`)).toBe(true);
    expect(isLocalTypesInclude(`${folder}/zbp_travel.clas.implementations.abap`)).toBe(true);
    expect(isLocalTypesInclude("src/%28dmo%29bp_travel.clas.locals.abap")).toBe(true);
    expect(isLocalTypesInclude("src/#dmo#bp_travel.clas.locals_def.abap")).toBe(true);
    expect(isLocalTypesInclude("C:\\repo\\src\\zbp_travel.clas.locals_imp.abap")).toBe(true);
  });

  it("rejects the other includes of a class and other files", () => {
    for (const file of ["clas.abap", "clas.testclasses.abap", "clas.macros.abap", "clas.json"]) {
      expect(isLocalTypesInclude(`src/zbp_travel.${file}`)).toBe(false);
    }
    expect(isLocalTypesInclude("src/zbp_travel.prog.implementations.abap")).toBe(false);
    expect(isLocalTypesInclude("zr_travel.bdef.abdl")).toBe(false);
  });
});

describe("opensObject", () => {
  it("takes the file that opens each kind of object, in both naming schemes", () => {
    const folder = "abap:/repotree-v1/dest/Local%20Objects%20%28%24TMP%29/zpkg";
    expect(opensObject(`${folder}/Classes/ZBP_TRAVEL/zbp_travel.clas.abap`, "CLAS", "ZBP_TRAVEL")).toBe(true);
    expect(opensObject("src/#dmo#bp_travel.clas.abap", "CLAS", "/dmo/bp_travel")).toBe(true);
    expect(opensObject(`${folder}/X/zr_travel.ddls.acds`, "DDLS", "zr_travel")).toBe(true);
    expect(opensObject("src/zr_travel.ddls.asddls", "DDLS", "zr_travel")).toBe(true);
    expect(opensObject("src/zr_travel.bdef.asbdef", "BDEF", "zr_travel")).toBe(true);
    expect(opensObject(`${folder}/Tables/ZRL_TRAVEL/zrl_travel.tabl.ddic`, "TABL", "zrl_travel")).toBe(true);
    expect(opensObject("src/%28dmo%29a_travel_d.tabl.ddic", "TABL", "/DMO/A_TRAVEL_D")).toBe(true);
    expect(opensObject("src/#dmo#a_travel_d.tabl.xml", "TABL", "/dmo/a_travel_d")).toBe(true);
  });

  it("rejects includes, metadata and other objects", () => {
    expect(opensObject("src/zbp_travel.clas.implementations.abap", "CLAS", "zbp_travel")).toBe(false);
    expect(opensObject("src/zbp_travel.clas.json", "CLAS", "zbp_travel")).toBe(false);
    expect(opensObject("src/zrl_travel.tabl.json", "TABL", "zrl_travel")).toBe(false);
    expect(opensObject("src/zrl_travel_d.tabl.ddic", "TABL", "zrl_travel")).toBe(false);
    expect(opensObject("src/zr_travel.ddls.acds", "BDEF", "zr_travel")).toBe(false);
  });
});
