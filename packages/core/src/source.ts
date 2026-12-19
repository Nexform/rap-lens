/** One source text with the URI the host knows it by. */
export interface SourceFile {
  uri: string;
  text: string;
}

export type ObjectType = "BDEF" | "CLAS" | "DDLS" | "ABAP";

/** The objects an analysis can ask for: classes, data definitions (CDS views) and other BDEFs. */
export type LookupType = "CLAS" | "DDLS" | "BDEF";

/** Returns every available source text of an object; empty if the object is not reachable. */
export type SourceLookup = (type: LookupType, name: string) => SourceFile[];

/** What a URI says about the object behind it. `ABAP` is an ADT source whose type the path does not reveal. */
export interface DocumentIdentity {
  type: ObjectType;
  /** Candidate object names in lower case, namespaces as `/ns/name`. */
  names: string[];
  /** Documents only see each other inside one scope, for example one ABAP project in Eclipse. */
  scope: string;
}

const BDEF_FILE = /^(.+)\.bdef\.(?:asbdef|abdl)$/;
const CLASS_FILE = /^(.+)\.clas(?:\.[a-z_]+)?\.abap$/;
const DDLS_FILE = /^(.+)\.ddls\.(?:asddls|acds)$/;
const LOCAL_TYPES_FILE = /\.clas\.(?:definitions|implementations|locals|locals_def|locals_imp)\.abap$/;
const MAIN_CLASS_FILE = /^(.+)\.clas\.abap$/;
const TABLE_FILE = /^(.+)\.tabl\.(?:ddic|xml)$/;
const ECLIPSE_BDEF_EXTENSIONS = new Set(["asbdef", "apbdef"]);

/**
 * Maps the naming schemes of ARCHITECTURE.md 4.2 to one identity:
 * abapGit (`#ns#name.bdef.asbdef`), ABAP file formats (`(ns)name.bdef.abdl`)
 * and ADT for Eclipse (`<project>/.adt/.../<name>/<name>.asbdef`).
 */
export function identifyDocument(uri: string): DocumentIdentity | undefined {
  const segments = uri.replace(/\?.*$/, "").split(/[\\/]/).map(decodeSegment);
  const file = segments.at(-1) ?? "";
  const adtAt = segments.indexOf(".adt");
  if (adtAt >= 0) {
    const dot = file.lastIndexOf(".");
    const stem = dot > 0 ? file.slice(0, dot) : file;
    const scope = segments.slice(0, adtAt).join("/");
    if (ECLIPSE_BDEF_EXTENSIONS.has(file.slice(dot + 1))) {
      return { type: "BDEF", names: [stem], scope };
    }
    return { type: "ABAP", names: [...new Set([stem, ...segments.slice(adtAt + 1, -1)])], scope };
  }
  const bdef = BDEF_FILE.exec(file);
  if (bdef?.[1]) {
    return { type: "BDEF", names: [decodeNamespace(bdef[1])], scope: "" };
  }
  const clas = CLASS_FILE.exec(file);
  if (clas?.[1]) {
    return { type: "CLAS", names: [decodeNamespace(clas[1])], scope: "" };
  }
  const ddls = DDLS_FILE.exec(file);
  if (ddls?.[1]) {
    return { type: "DDLS", names: [decodeNamespace(ddls[1])], scope: "" };
  }
  return undefined;
}

/**
 * True if the document can hold source of the given object. A document of
 * unknown type can be a class or a data definition; its text decides.
 */
export function isSourceOf(identity: DocumentIdentity | undefined, type: LookupType, name: string): boolean {
  return (
    identity !== undefined &&
    (identity.type === type || (identity.type === "ABAP" && type !== "BDEF")) &&
    identity.names.includes(name.toLowerCase())
  );
}

/**
 * True for a class include with local types, where the handler classes of a
 * behavior pool live: `definitions` and `implementations` in ABAP file
 * formats, `locals_def` and `locals_imp` in abapGit, or one `locals`.
 */
export function isLocalTypesInclude(uri: string): boolean {
  return LOCAL_TYPES_FILE.test(decodeSegment(uri.replace(/\?.*$/, "").split(/[\\/]/).at(-1) ?? ""));
}

/**
 * True for the file that a link to an object opens, in both naming schemes of
 * ABAP file formats and abapGit: the main source of a class, the source of a
 * data definition or a BDEF, the definition of a database table. ADT for
 * Eclipse opens objects through ADT instead.
 */
export function opensObject(uri: string, type: LookupType | "TABL", name: string): boolean {
  const file = decodeSegment(uri.replace(/\?.*$/, "").split(/[\\/]/).at(-1) ?? "");
  const naming = { CLAS: MAIN_CLASS_FILE, DDLS: DDLS_FILE, BDEF: BDEF_FILE, TABL: TABLE_FILE }[type];
  const stem = naming.exec(file)?.[1];
  return stem !== undefined && decodeNamespace(stem) === name.toLowerCase();
}

function decodeSegment(segment: string): string {
  let current = segment;
  for (let round = 0; round < 2 && /%[0-9a-f]{2}/i.test(current); round++) {
    try {
      current = decodeURIComponent(current);
    } catch {
      break;
    }
  }
  return current.toLowerCase();
}

function decodeNamespace(stem: string): string {
  return stem.replace(/^#([^#]+)#/, "/$1/").replace(/^\(([^)]+)\)/, "/$1/");
}
