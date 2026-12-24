// Where the files of an ABAP object are in a VS Code workspace (ARCHITECTURE.md 4.6). The one module of
// the client that knows the host's folders; it works on a FileTree, so its tests need no VS Code.
import type { FlowObject } from "@rap-lens/core";
import { identifyDocument, isLocalTypesInclude, isSourceOf, type LookupType } from "@rap-lens/core/source";

export interface Entry {
  name: string;
  folder: boolean;
}

/** The part of a file system that the search needs; the extension backs it with `vscode.workspace.fs`. */
export interface FileTree<Location> {
  list(folder: Location): Promise<readonly Entry[]>;
  child(folder: Location, name: string): Location;
  /** The folder that holds a location; at the top of the tree the location itself. */
  parent(location: Location): Location;
  /** The name of a location in its folder. */
  name(location: Location): string;
  /** Tells locations apart. */
  key(location: Location): string;
}

export interface SearchLimits {
  /** A search gives up after this time, counted from the end of its walk down to the folder of `near`. */
  timeMs: number;
  /** How deep a search goes below each folder on the way from `root` to `near`. */
  depth: number;
  /** How long a folder listing is reused: listings in ADT for VS Code take 100 to 240 ms each. */
  listingMs: number;
  now(): number;
}

const LIMITS: SearchLimits = { timeMs: 5000, depth: 6, listingMs: 30_000, now: Date.now };

/** What a search found, and what it cost. */
export interface Found<Location> {
  /** The matching files of the first folder that has any. */
  files: Location[];
  /** The folders this search listed, without the listings it reused. */
  listed: number;
  /** The longest of those listings, in milliseconds. */
  slowestMs: number;
}

type Cost = Omit<Found<unknown>, "files">;

/**
 * Where ADT for VS Code keeps the objects of a type inside a package: in a group, in a folder for the
 * type, and there each object in a folder with its name. This only decides what is listed first. Should
 * ADT name these folders in another way, a search still finds the object, with more listings.
 */
const HOMES: Record<FlowObject["type"], readonly [group: string, type: string]> = {
  CLAS: ["Source Code Library", "Classes"],
  DDLS: ["Core Data Services", "Data Definitions"],
  BDEF: ["Core Data Services", "Behavior Definitions"],
  TABL: ["Dictionary", "Database Tables"],
};

/** Ranks of folders, the most promising first. */
const NAMESAKE = 0; // has the name of the object
const HOME = 1; // is on the way to the objects of its type
const OPEN = 2; // can hold anything, as a package does
const UNLIKELY = 3; // is for objects of other types, or for another object

/** A folder that a search can list. */
interface Candidate<Location> {
  folder: Location;
  name: string;
  rank: number;
  above: Candidate<Location> | undefined;
  /** How far the search goes up from the folder of `near` to reach it, and how far down from there. */
  up: number;
  down: number;
  /** Known once it is listed: ADT has sorted its content, the home of the wanted type is in it. */
  isSorted?: boolean;
  /** Known once a folder in it is listed: that one is the folder of an object, and so are the others. */
  holdsObjects?: boolean;
}

/** True for a file with source of the object that an analysis reads: of a class only its local types. */
export function holdsSource(fileName: string, type: LookupType, name: string): boolean {
  return (
    isSourceOf(identifyDocument(fileName), type, name) && (type !== "CLAS" || isLocalTypesInclude(fileName))
  );
}

export class ObjectFinder<Location> {
  private readonly listings = new Map<
    string,
    { at: number; entries: Promise<readonly Entry[] | undefined> }
  >();

  constructor(
    private readonly tree: FileTree<Location>,
    private readonly limits: SearchLimits = LIMITS,
  ) {}

  /**
   * The files of an object that match. A search first lists the folders from `root`, the workspace folder
   * that holds `near`, down to the folder of `near`, as the Explorer does: ADT for VS Code took 25 s to
   * fail on the folder of a BDEF it had reopened before any folder above it was listed (ARCHITECTURE.md
   * 9). Below a folder that cannot be listed nothing can be, so the search ends there. Then it lists one
   * folder after the other, the most promising first and of equally promising ones the nearest to `near`:
   * a listing takes its time, a package can hold hundreds of objects, and the workspace folder also holds
   * the System Library. Without a root only the folder of `near` is searched. Returns the matching files
   * of the first folder that has any, or none once the time limit is reached.
   */
  async find(
    near: Location,
    root: Location | undefined,
    object: FlowObject,
    matches: (fileName: string) => boolean,
  ): Promise<Found<Location>> {
    this.forgetOldListings();
    const cost: Cost = { listed: 0, slowestMs: 0 };
    const candidates: Candidate<Location>[] = [];
    const add = (folder: Location, above: Candidate<Location> | undefined, up: number, down: number) => {
      const name = this.tree.name(folder);
      const candidate = { folder, name, rank: rankOf(name, above, object), above, up, down };
      candidates.push(candidate);
      return candidate;
    };
    const path = this.pathFrom(root, this.tree.parent(near));
    for (const [index, folder] of path.entries()) {
      const candidate = add(folder, candidates.at(-1), path.length - 1 - index, 0);
      const entries = await this.list(folder, cost);
      if (entries === undefined) {
        return { files: [], ...cost };
      }
      learn(candidate, entries, object);
    }
    const onPath = new Set(path.map((folder) => this.tree.key(folder)));
    const deadline = this.limits.now() + this.limits.timeMs;
    const next = () => candidates.sort(byPromise).shift();
    for (let current = next(); current && this.limits.now() < deadline; current = next()) {
      const { folder, up, down } = current;
      const entries = (await this.list(folder, cost)) ?? [];
      const files = entries.filter((entry) => !entry.folder && matches(entry.name));
      if (files.length > 0) {
        return { files: files.map((file) => this.tree.child(folder, file.name)), ...cost };
      }
      learn(current, entries, object);
      const below = entries.filter((entry) => entry.folder).map(({ name }) => this.tree.child(folder, name));
      for (const child of down < this.limits.depth ? below : []) {
        if (!onPath.has(this.tree.key(child))) {
          add(child, current, up, down + 1);
        }
      }
    }
    return { files: [], ...cost };
  }

  /** The folders from `root` down to `folder`; `folder` alone without a root or when it is not below it. */
  private pathFrom(root: Location | undefined, folder: Location): Location[] {
    const path = [folder];
    if (root === undefined) {
      return path;
    }
    for (let current = folder; this.tree.key(current) !== this.tree.key(root);) {
      const above = this.tree.parent(current);
      if (this.tree.key(above) === this.tree.key(current)) {
        return [folder];
      }
      path.unshift(above);
      current = above;
    }
    return path;
  }

  /**
   * A folder listing, reused for a while; `undefined` for a folder that cannot be listed, which is not
   * kept. A listing that this search starts counts in its cost.
   */
  private list(folder: Location, cost: Cost): Promise<readonly Entry[] | undefined> {
    const key = this.tree.key(folder);
    const cached = this.listings.get(key);
    if (cached) {
      return cached.entries;
    }
    const started = this.limits.now();
    const entries = this.tree.list(folder).then(
      (listed): readonly Entry[] | undefined => listed,
      () => {
        this.listings.delete(key);
        return undefined;
      },
    );
    this.listings.set(key, { at: started, entries });
    return entries.then((listed) => {
      cost.listed++;
      cost.slowestMs = Math.max(cost.slowestMs, this.limits.now() - started);
      return listed;
    });
  }

  private forgetOldListings(): void {
    const oldest = this.limits.now() - this.limits.listingMs;
    for (const [key, listing] of this.listings) {
      if (listing.at < oldest) {
        this.listings.delete(key);
      }
    }
  }
}

function rankOf(name: string, above: Candidate<unknown> | undefined, object: FlowObject): number {
  const [group, type] = HOMES[object.type];
  // How ADT writes a namespace in the name of a folder is not known: the end of the name decides.
  if (name.toLowerCase().endsWith(object.name.toLowerCase().replace(/^.*\//, ""))) {
    return NAMESAKE;
  }
  if (above?.rank === UNLIKELY || above?.name === type) {
    return UNLIKELY;
  }
  if (name === group || name === type) {
    return HOME;
  }
  // Beside the home of a type are packages, with technical names, and the folders of other types.
  return above?.isSorted && /[a-z]/.test(name) ? UNLIKELY : OPEN;
}

/** Notes what the content of a folder says about the folders in it and beside it. */
function learn(candidate: Candidate<unknown>, entries: readonly Entry[], { type }: FlowObject): void {
  candidate.isSorted = entries.some(({ name }) => HOMES[type].includes(name));
  const stem = `${candidate.name}.`.toLowerCase();
  const isOfOneObject = entries.every(({ name, folder }) => !folder && name.toLowerCase().startsWith(stem));
  if (candidate.above && entries.length > 0 && isOfOneObject) {
    candidate.above.holdsObjects = true;
  }
}

/** Sorts the most promising first, of equally promising ones the nearest, then the one known longest. */
function byPromise(a: Candidate<unknown>, b: Candidate<unknown>): number {
  const rank = (candidate: Candidate<unknown>) =>
    candidate.rank === OPEN && candidate.above?.holdsObjects ? UNLIKELY : candidate.rank;
  return rank(a) - rank(b) || a.up - b.up;
}
