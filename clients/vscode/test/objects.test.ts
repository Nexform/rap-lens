import { describe, expect, it } from "vitest";
import { holdsSource, ObjectFinder, type Entry, type FileTree } from "../src/objects";

/** A folder tree of paths like `/sys/pkg/x.abap`, with a clock that each listing moves on. */
function tree(paths: string[], listingMs = 10) {
  const folders = new Map<string, Map<string, boolean>>();
  for (const file of paths) {
    const parts = file.split("/").slice(1);
    parts.forEach((name, index) => {
      const folder = `/${parts.slice(0, index).join("/")}`;
      const entries = folders.get(folder) ?? new Map<string, boolean>();
      entries.set(name, index < parts.length - 1);
      folders.set(folder, entries);
    });
  }
  const clock = { now: 0, listings: [] as string[] };
  const fileTree: FileTree<string> = {
    list: (folder) => {
      clock.now += listingMs;
      clock.listings.push(folder);
      const entries = folders.get(folder);
      return entries
        ? Promise.resolve([...entries].map(([name, folder]): Entry => ({ name, folder })))
        : Promise.reject(new Error(`no folder ${folder}`));
    },
    child: (folder, name) => (folder === "/" ? `/${name}` : `${folder}/${name}`),
    parent: (location) => location.slice(0, Math.max(1, location.lastIndexOf("/"))),
    key: (location) => location,
  };
  const limits = { timeMs: 5000, depth: 6, listingMs: 30_000, now: () => clock.now };
  return { finder: new ObjectFinder(fileTree, limits), clock };
}

const PACKAGE = "/sys/Local Objects ($TMP)/zpkg";
const BDEF = `${PACKAGE}/Core Data Services/Behavior Definitions/ZR_TRAVEL/zr_travel.bdef.abdl`;
const CLASS = `${PACKAGE}/Source Code Library/Classes/ZBP_TRAVEL`;
const ADT = [
  BDEF,
  `${PACKAGE}/Core Data Services/Behavior Definitions/ZR_TRAVEL/zr_travel.bdef.json`,
  `${PACKAGE}/Core Data Services/Data Definitions/ZR_TRAVEL/zr_travel.ddls.acds`,
  ...[
    "clas.abap",
    "clas.definitions.abap",
    "clas.implementations.abap",
    "clas.testclasses.abap",
    "clas.json",
  ].map((file) => `${CLASS}/zbp_travel.${file}`),
  ...Array.from(
    { length: 50 },
    (_, index) => `/sys/System Library/PKG${index}/Classes/ZCL_${index}/zcl_${index}.clas.abap`,
  ),
];
const classOf = (type: "CLAS", name: string) => (fileName: string) => holdsSource(fileName, type, name);

describe("holdsSource", () => {
  it("takes only the local types of a class, and the source of other objects", () => {
    expect(holdsSource("zbp_travel.clas.implementations.abap", "CLAS", "zbp_travel")).toBe(true);
    expect(holdsSource("zbp_travel.clas.locals_def.abap", "CLAS", "ZBP_TRAVEL")).toBe(true);
    expect(holdsSource("zbp_travel.clas.abap", "CLAS", "zbp_travel")).toBe(false);
    expect(holdsSource("zbp_travel.clas.testclasses.abap", "CLAS", "zbp_travel")).toBe(false);
    expect(holdsSource("zbp_other.clas.implementations.abap", "CLAS", "zbp_travel")).toBe(false);
    expect(holdsSource("%28dmo%29r_travel_d.ddls.acds", "DDLS", "/dmo/r_travel_d")).toBe(true);
    expect(holdsSource("zr_travel.bdef.abdl", "BDEF", "zr_travel")).toBe(true);
    expect(holdsSource("zr_travel.bdef.json", "BDEF", "zr_travel")).toBe(false);
  });
});

describe("ObjectFinder", () => {
  it("finds the behavior pool in the package of the BDEF, before the System Library", async () => {
    const { finder, clock } = tree(ADT);
    const files = await finder.find(BDEF, "/sys", classOf("CLAS", "zbp_travel"));
    expect(files).toEqual([
      `${CLASS}/zbp_travel.clas.definitions.abap`,
      `${CLASS}/zbp_travel.clas.implementations.abap`,
    ]);
    expect(clock.listings.some((folder) => folder.includes("System Library"))).toBe(false);
  });

  it("finds a data definition two levels above the BDEF and lists no folder twice", async () => {
    const { finder, clock } = tree(ADT);
    const files = await finder.find(BDEF, "/sys", (fileName) => holdsSource(fileName, "DDLS", "zr_travel"));
    expect(files).toEqual([`${PACKAGE}/Core Data Services/Data Definitions/ZR_TRAVEL/zr_travel.ddls.acds`]);
    expect(new Set(clock.listings).size).toBe(clock.listings.length);
  });

  it("finds the includes next to the BDEF in an abapGit folder", async () => {
    const { finder } = tree(["/repo/src/zr_travel.bdef.asbdef", "/repo/src/zbp_travel.clas.locals_imp.abap"]);
    expect(
      await finder.find("/repo/src/zr_travel.bdef.asbdef", "/repo", classOf("CLAS", "zbp_travel")),
    ).toEqual(["/repo/src/zbp_travel.clas.locals_imp.abap"]);
  });

  it("does not leave the workspace folder of the BDEF", async () => {
    const { finder, clock } = tree([BDEF, "/other/zbp_travel.clas.implementations.abap"]);
    expect(await finder.find(BDEF, "/sys", classOf("CLAS", "zbp_travel"))).toEqual([]);
    expect(clock.listings.some((folder) => folder.startsWith("/other"))).toBe(false);
  });

  it("searches only the folder of the BDEF when it is in no workspace folder", async () => {
    const { finder, clock } = tree(ADT);
    expect(await finder.find(BDEF, undefined, classOf("CLAS", "zbp_travel"))).toEqual([]);
    expect(clock.listings).toEqual([`${PACKAGE}/Core Data Services/Behavior Definitions/ZR_TRAVEL`]);
  });

  it("gives up at the time limit", async () => {
    const { finder, clock } = tree(ADT, 1000);
    expect(await finder.find(BDEF, "/sys", classOf("CLAS", "zcl_not_there"))).toEqual([]);
    expect(clock.listings.length).toBe(5);
  });

  it("reuses folder listings for a while, then lists again", async () => {
    const { finder, clock } = tree(ADT);
    await finder.find(BDEF, "/sys", classOf("CLAS", "zbp_travel"));
    const first = clock.listings.length;
    await finder.find(BDEF, "/sys", classOf("CLAS", "zbp_travel"));
    expect(clock.listings.length).toBe(first);
    clock.now += 60_000;
    await finder.find(BDEF, "/sys", classOf("CLAS", "zbp_travel"));
    expect(clock.listings.length).toBe(2 * first);
  });

  it("treats a folder that cannot be listed as empty and lists it again next time", async () => {
    const { finder, clock } = tree(ADT);
    const missing = `${PACKAGE}/Gone/x.bdef.abdl`;
    expect(await finder.find(missing, `${PACKAGE}/Gone`, classOf("CLAS", "zbp_travel"))).toEqual([]);
    await finder.find(missing, `${PACKAGE}/Gone`, classOf("CLAS", "zbp_travel"));
    expect(clock.listings.filter((folder) => folder === `${PACKAGE}/Gone`)).toHaveLength(2);
  });
});
