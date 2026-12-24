import { describe, expect, it } from "vitest";
import { opensObject, type LookupType } from "@rap-lens/core/source";
import { holdsSource, ObjectFinder, type Entry, type FileTree } from "../src/objects";

const parentOf = (location: string) => location.slice(0, Math.max(1, location.lastIndexOf("/")));

interface Timing {
  /** How long a listing takes. */
  listingMs?: number;
  /**
   * As ADT for VS Code after a reload: a folder below `/sys` whose parent has not been listed yet
   * fails after this time.
   */
  unshownMs?: number;
}

/** A folder tree of paths like `/sys/pkg/x.abap`, with a clock that each listing moves on. */
function tree(paths: string[], { listingMs = 10, unshownMs }: Timing = {}) {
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
  const listed = new Set<string>();
  const fileTree: FileTree<string> = {
    list: (folder) => {
      clock.listings.push(folder);
      if (unshownMs !== undefined && folder !== "/sys" && !listed.has(parentOf(folder))) {
        clock.now += unshownMs;
        return Promise.reject(new Error(`EntryNotFound ${folder}`));
      }
      clock.now += listingMs;
      listed.add(folder);
      const entries = folders.get(folder);
      return entries
        ? Promise.resolve([...entries].map(([name, folder]): Entry => ({ name, folder })))
        : Promise.reject(new Error(`no folder ${folder}`));
    },
    child: (folder, name) => (folder === "/" ? `/${name}` : `${folder}/${name}`),
    parent: parentOf,
    name: (location) => location.slice(location.lastIndexOf("/") + 1),
    key: (location) => location,
  };
  const limits = { timeMs: 5000, depth: 6, listingMs: 30_000, now: () => clock.now };
  return { finder: new ObjectFinder(fileTree, limits), clock };
}

const PACKAGE = "/sys/Local Objects ($TMP)/ZPKG";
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
/** Where ADT shows the objects of a type in a package. */
const FOLDERS = {
  dcls: "Core Data Services/Access Controls",
  bdef: "Core Data Services/Behavior Definitions",
  ddls: "Core Data Services/Data Definitions",
  tabl: "Dictionary/Database Tables",
  clas: "Source Code Library/Classes",
  intf: "Source Code Library/Interfaces",
};
/** What else a package holds: 100 objects of each type. */
const crowd = (folder: string): string[] =>
  Object.entries(FOLDERS).flatMap(([type, place]) =>
    Array.from({ length: 100 }, (_, index) => {
      const name = `z${type}_${index}`;
      return `${folder}/${place}/${name.toUpperCase()}/${name}.${type}.json`;
    }),
  );
/** What the server asks for: the sources of an object that an analysis reads. */
const sourcesOf = (type: LookupType, name: string) =>
  [{ type, name }, (fileName: string) => holdsSource(fileName, type, name)] as const;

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

const BDEF_FOLDER = parentOf(BDEF);

describe("ObjectFinder", () => {
  it("finds the behavior pool in the package of the BDEF, before the System Library", async () => {
    const { finder, clock } = tree(ADT);
    const found = await finder.find(BDEF, "/sys", ...sourcesOf("CLAS", "zbp_travel"));
    expect(found.files).toEqual([
      `${CLASS}/zbp_travel.clas.definitions.abap`,
      `${CLASS}/zbp_travel.clas.implementations.abap`,
    ]);
    expect(clock.listings.some((folder) => folder.includes("System Library"))).toBe(false);
    expect(found.listed).toBe(clock.listings.length);
    expect(found.slowestMs).toBe(10);
  });

  it("lists the folders from the workspace folder down first, as ADT for VS Code needs", async () => {
    const { finder, clock } = tree(ADT, { unshownMs: 25_000 });
    const found = await finder.find(BDEF, "/sys", ...sourcesOf("CLAS", "zbp_travel"));
    expect(found.files).toHaveLength(2);
    expect(clock.listings.slice(0, 6)).toEqual([
      "/sys",
      "/sys/Local Objects ($TMP)",
      PACKAGE,
      `${PACKAGE}/Core Data Services`,
      `${PACKAGE}/Core Data Services/Behavior Definitions`,
      BDEF_FOLDER,
    ]);
    expect(found.slowestMs).toBe(10);
  });

  it("finds a data definition two levels above the BDEF and lists no folder twice", async () => {
    const { finder, clock } = tree(ADT);
    const found = await finder.find(BDEF, "/sys", ...sourcesOf("DDLS", "zr_travel"));
    expect(found.files).toEqual([
      `${PACKAGE}/Core Data Services/Data Definitions/ZR_TRAVEL/zr_travel.ddls.acds`,
    ]);
    expect(new Set(clock.listings).size).toBe(clock.listings.length);
  });

  it("needs three listings more than the way down, however many objects the package holds", async () => {
    const { finder, clock } = tree([...ADT, ...crowd(PACKAGE)]);
    const found = await finder.find(BDEF, "/sys", ...sourcesOf("CLAS", "zbp_travel"));
    expect(found.files).toHaveLength(2);
    expect(clock.listings.slice(6)).toEqual([
      `${PACKAGE}/Source Code Library`,
      `${PACKAGE}/Source Code Library/Classes`,
      CLASS,
    ]);
  });

  it.each([
    ["another package", "/sys/Local Objects ($TMP)/ZPKG_POOLS"],
    ["a package inside the package", `${PACKAGE}/ZPKG_POOLS`],
  ])("finds the behavior pool in %s", async (_, folder) => {
    const pool = `${folder}/${FOLDERS.clas}/ZBP_POOL/zbp_pool.clas.implementations.abap`;
    const others = ["ZA", "ZB", "ZC"].flatMap((name) => crowd(`/sys/Local Objects ($TMP)/${name}`));
    const { finder } = tree([...ADT, ...crowd(PACKAGE), ...others, ...crowd(folder), pool], {
      listingMs: 200,
    });
    expect((await finder.find(BDEF, "/sys", ...sourcesOf("CLAS", "zbp_pool"))).files).toEqual([pool]);
  });

  it("finds an object of a namespace in the folder with its name", async () => {
    const pool = `${PACKAGE}/${FOLDERS.clas}/(NXF)BP_POOL/(nxf)bp_pool.clas.implementations.abap`;
    const { finder, clock } = tree([...ADT, ...crowd(PACKAGE), pool]);
    expect((await finder.find(BDEF, "/sys", ...sourcesOf("CLAS", "/nxf/bp_pool"))).files).toEqual([pool]);
    expect(clock.listings).toHaveLength(9);
  });

  it("still finds the behavior pool if ADT names its folders in another way", async () => {
    const renamed = [...ADT, ...crowd(PACKAGE)].map((file) =>
      file
        .replace("Core Data Services/Behavior Definitions", "CDS/Behavior")
        .replace("Core Data Services", "CDS")
        .replace("Source Code Library/Classes", "Sources/Class Library")
        .replace("Source Code Library", "Sources"),
    );
    const { finder } = tree(renamed, { listingMs: 200 });
    const bdef = renamed.find((file) => file.endsWith("zr_travel.bdef.abdl")) ?? "";
    expect((await finder.find(bdef, "/sys", ...sourcesOf("CLAS", "zbp_travel"))).files).toHaveLength(2);
  });

  it("lists each folder once for searches that run at the same time", async () => {
    const { finder, clock } = tree(ADT);
    const [pool, entity] = await Promise.all([
      finder.find(BDEF, "/sys", ...sourcesOf("CLAS", "zbp_travel")),
      finder.find(BDEF, "/sys", ...sourcesOf("DDLS", "zr_travel")),
    ]);
    expect(pool.files).toHaveLength(2);
    expect(entity.files).toHaveLength(1);
    expect(new Set(clock.listings).size).toBe(clock.listings.length);
  });

  it("finds the file that a link of the flow map opens", async () => {
    const table = `${PACKAGE}/Dictionary/Database Tables/ZRL_TRAVEL`;
    const { finder } = tree([...ADT, `${table}/zrl_travel.tabl.json`, `${table}/zrl_travel.tabl.ddic`]);
    const fileOf = (type: "CLAS" | "TABL", name: string) =>
      finder.find(BDEF, "/sys", { type, name }, (fileName) => opensObject(fileName, type, name));
    expect((await fileOf("TABL", "ZRL_TRAVEL")).files).toEqual([`${table}/zrl_travel.tabl.ddic`]);
    expect((await fileOf("CLAS", "ZBP_TRAVEL")).files).toEqual([`${CLASS}/zbp_travel.clas.abap`]);
  });

  it("finds the includes next to the BDEF in an abapGit folder", async () => {
    const { finder } = tree(["/repo/src/zr_travel.bdef.asbdef", "/repo/src/zbp_travel.clas.locals_imp.abap"]);
    const found = await finder.find(
      "/repo/src/zr_travel.bdef.asbdef",
      "/repo",
      ...sourcesOf("CLAS", "zbp_travel"),
    );
    expect(found.files).toEqual(["/repo/src/zbp_travel.clas.locals_imp.abap"]);
  });

  it("does not leave the workspace folder of the BDEF", async () => {
    const { finder, clock } = tree([BDEF, "/other/zbp_travel.clas.implementations.abap"]);
    expect((await finder.find(BDEF, "/sys", ...sourcesOf("CLAS", "zbp_travel"))).files).toEqual([]);
    expect(clock.listings.some((folder) => folder.startsWith("/other"))).toBe(false);
  });

  it("searches only the folder of the BDEF when it is in no workspace folder", async () => {
    const { finder, clock } = tree(ADT);
    expect((await finder.find(BDEF, undefined, ...sourcesOf("CLAS", "zbp_travel"))).files).toEqual([]);
    expect(clock.listings).toEqual([BDEF_FOLDER]);
  });

  it("ends the search at a folder above the BDEF that cannot be listed", async () => {
    const { finder, clock } = tree(ADT);
    const found = await finder.find("/sys/Gone/zpkg/x.bdef.abdl", "/sys", ...sourcesOf("CLAS", "zbp_travel"));
    expect(found.files).toEqual([]);
    expect(clock.listings).toEqual(["/sys", "/sys/Gone"]);
  });

  it("counts the time limit from the end of the walk down", async () => {
    const slow = tree(ADT, { listingMs: 1000 });
    expect((await slow.finder.find(BDEF, "/sys", ...sourcesOf("CLAS", "zbp_travel"))).files).toHaveLength(2);
    expect(slow.clock.listings.length).toBeGreaterThan(5);
    const { finder, clock } = tree(ADT, { listingMs: 1000 });
    expect((await finder.find(BDEF, "/sys", ...sourcesOf("CLAS", "zcl_not_there"))).files).toEqual([]);
    expect(clock.listings.length).toBe(6 + 5);
  });

  it("reuses folder listings for a while, then lists again", async () => {
    const { finder, clock } = tree(ADT);
    await finder.find(BDEF, "/sys", ...sourcesOf("CLAS", "zbp_travel"));
    const first = clock.listings.length;
    expect((await finder.find(BDEF, "/sys", ...sourcesOf("CLAS", "zbp_travel"))).listed).toBe(0);
    expect(clock.listings.length).toBe(first);
    clock.now += 60_000;
    await finder.find(BDEF, "/sys", ...sourcesOf("CLAS", "zbp_travel"));
    expect(clock.listings.length).toBe(2 * first);
  });

  it("lists a folder that could not be listed again next time", async () => {
    const { finder, clock } = tree(ADT);
    const missing = `${PACKAGE}/Gone/x.bdef.abdl`;
    expect((await finder.find(missing, `${PACKAGE}/Gone`, ...sourcesOf("CLAS", "zbp_travel"))).files).toEqual(
      [],
    );
    await finder.find(missing, `${PACKAGE}/Gone`, ...sourcesOf("CLAS", "zbp_travel"));
    expect(clock.listings.filter((folder) => folder === `${PACKAGE}/Gone`)).toHaveLength(2);
  });
});
