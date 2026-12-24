// A stand-in for ABAP Development Tools for VS Code: one system as the file system `abap`, with the folders,
// the file names and the manners that ADT showed (ARCHITECTURE.md section 9, A1, A3 and "Also seen"). Its
// objects are fixtures of packages/core.
import { readFileSync } from "node:fs";
import { basename, join } from "node:path";
import * as vscode from "vscode";

type Folder = Map<string, Folder | string>;

const PACKAGES: Record<string, string[]> = {
  Z_RL_TRAVEL: [
    "travel/z_r_rl_travel.bdef.asbdef",
    "interface/z_i_rl_travel.bdef.asbdef",
    "interface/z_i_rl_travel.ddls.asddls",
    "projection/z_c_rl_travel.bdef.asbdef",
    "projection/z_c_rl_travel.ddls.asddls",
    "extension/z_x_rl_travel.bdef.asbdef",
  ],
  // The behavior pools are in a package of their own.
  Z_RL_TRAVEL_POOLS: [
    "travel/z_bp_rl_travel.clas.locals_imp.abap",
    "projection/z_bp_c_rl_travel.clas.locals_imp.abap",
    "extension/z_bp_x_rl_travel.clas.locals_imp.abap",
  ],
  "(NXF)RL_ORDER": [
    "events/z_r_rl_order.bdef.asbdef",
    "events/z_bp_rl_order.clas.abap",
    "events/z_bp_rl_order.clas.locals_imp.abap",
  ],
};

/** How abapGit ends a file name, how ADT ends it, and the folders of the Explorer that hold the object. */
const KINDS = [
  [".bdef.asbdef", ".bdef.abdl", "Core Data Services/Behavior Definitions"],
  [".ddls.asddls", ".ddls.acds", "Core Data Services/Data Definitions"],
  [".clas.locals_imp.abap", ".clas.implementations.abap", "Source Code Library/Classes"],
  [".clas.abap", ".clas.abap", "Source Code Library/Classes"],
] as const;

/** The orders belong to a namespace, which their fixtures do not. */
const inNamespace = (text: string) => text.replace(/\bz_(?=(?:r|bp)_rl_order)/gi, "/nxf/");

export const ROOT = vscode.Uri.parse("abap:/repotree-v1/DEV");

export class System implements vscode.FileSystemProvider {
  /** Every request as `<method> <path>`, in the order of arrival. */
  readonly requests: string[] = [];
  readonly onDidChangeFile = new vscode.EventEmitter<vscode.FileChangeEvent[]>().event;
  private readonly root: Folder = new Map();
  private readonly files = new Map<string, vscode.Uri>();
  private readonly listed = new Set<string>();

  constructor(fixtures: string) {
    for (const [name, files] of Object.entries(PACKAGES)) {
      for (const file of files) {
        const text = inNamespace(readFileSync(join(fixtures, file), "utf8"));
        this.add(`Local Objects ($TMP)/${name}`, inNamespace(basename(file)), text);
      }
    }
    // Beside the packages of the developer, and in a real system far too large to search.
    this.add("System Library/SABP", "cl_abap_behavior_handler.clas.abap", "");
  }

  /** The file with this name; every name is in the system once. */
  file(name: string): vscode.Uri {
    const uri = this.files.get(name);
    if (!uri) {
      throw new Error(`no file ${name} in the system`);
    }
    return uri;
  }

  stat(uri: vscode.Uri): vscode.FileStat {
    const found = this.request("stat", uri);
    const isFile = typeof found === "string";
    return {
      type: isFile ? vscode.FileType.File : vscode.FileType.Directory,
      ctime: 0,
      mtime: 0,
      size: isFile ? found.length : 0,
    };
  }

  readDirectory(uri: vscode.Uri): [string, vscode.FileType][] {
    const found = this.request("readDirectory", uri);
    const isKnown = uri.path === ROOT.path || this.listed.has(vscode.Uri.joinPath(uri, "..").path);
    // As ADT after a reload: a folder is not found before the folder above it has been listed.
    if (typeof found === "string" || !isKnown) {
      throw vscode.FileSystemError.FileNotFound(uri);
    }
    this.listed.add(uri.path);
    return [...found].map(([name, entry]) => [
      name,
      typeof entry === "string" ? vscode.FileType.File : vscode.FileType.Directory,
    ]);
  }

  readFile(uri: vscode.Uri): Uint8Array {
    const found = this.request("readFile", uri);
    if (typeof found !== "string") {
      throw vscode.FileSystemError.FileIsADirectory(uri);
    }
    return new TextEncoder().encode(found);
  }

  watch(): vscode.Disposable {
    return new vscode.Disposable(() => undefined);
  }

  // The file system of ADT is writable, so an attempt to write must show in the requests.
  writeFile(uri: vscode.Uri): void {
    this.request("writeFile", uri);
  }

  createDirectory(uri: vscode.Uri): void {
    this.request("createDirectory", uri);
  }

  delete(uri: vscode.Uri): void {
    this.request("delete", uri);
  }

  rename(uri: vscode.Uri): void {
    this.request("rename", uri);
  }

  /** Adds an object under the name that ADT gives its file, with the properties file that ADT has beside it. */
  private add(place: string, name: string, text: string): void {
    const kind = KINDS.find(([ending]) => name.endsWith(ending));
    if (!kind) {
      throw new Error(`no folder for ${name}`);
    }
    const [ending, adtEnding, folder] = kind;
    // `/nxf/r_order` is the file `(nxf)r_order`, as in the ABAP file formats.
    const object = name.slice(0, -ending.length).replace(/^\/(\w+)\//, "($1)");
    const path = [...place.split("/"), ...folder.split("/"), object.toUpperCase()];
    let current = this.root;
    for (const segment of path) {
      const next = current.get(segment) ?? new Map<string, Folder | string>();
      current.set(segment, next);
      current = next as Folder;
    }
    const file = object + adtEnding;
    current.set(file, text);
    current.set(`${object}.${ending.split(".")[1]}.json`, "{}");
    this.files.set(file, vscode.Uri.joinPath(ROOT, ...path, file));
  }

  private request(method: string, { path }: vscode.Uri): Folder | string {
    this.requests.push(`${method} ${path}`);
    let found: Folder | string | undefined = path.startsWith(ROOT.path) ? this.root : undefined;
    for (const name of path.slice(ROOT.path.length).split("/").filter(Boolean)) {
      found = typeof found === "object" ? found.get(name) : undefined;
    }
    if (found === undefined) {
      throw vscode.FileSystemError.FileNotFound(path);
    }
    return found;
  }
}

export function activate(context: vscode.ExtensionContext): System {
  const system = new System(join(context.extensionPath, "../../../../packages/core/test/fixtures"));
  context.subscriptions.push(
    vscode.workspace.registerFileSystemProvider("abap", system, { isCaseSensitive: true }),
  );
  return system;
}
