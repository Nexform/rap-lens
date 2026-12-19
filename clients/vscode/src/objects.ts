// Where the files of an ABAP object are in a VS Code workspace (ARCHITECTURE.md 4.6). The one module of
// the client that knows the host's folders; it works on a FileTree, so its tests need no VS Code.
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
  /** Tells locations apart. */
  key(location: Location): string;
}

export interface SearchLimits {
  /** A search gives up after this time, counted from the end of its walk down to the folder of `near`. */
  timeMs: number;
  /** How deep a search goes below each folder it starts from. */
  depth: number;
  /** How long a folder listing is reused: listings in ADT for VS Code take 100 to 240 ms each. */
  listingMs: number;
  now(): number;
}

const LIMITS: SearchLimits = { timeMs: 5000, depth: 6, listingMs: 30_000, now: Date.now };

/** What a search found, and what it cost. */
export interface Found<Location> {
  /** The matching files of the nearest folder that has any. */
  files: Location[];
  /** The folders this search listed, without the listings it reused. */
  listed: number;
  /** The longest of those listings, in milliseconds. */
  slowestMs: number;
}

interface Search {
  deadline: number;
  /** Folders below which everything has been searched. */
  searched: Set<string>;
  listed: number;
  slowestMs: number;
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
   * The files that match, nearest first. A search first lists the folders from `root`, the workspace
   * folder that holds `near`, down to the folder of `near`, as the Explorer does: ADT for VS Code took
   * 25 s to fail on the folder of a BDEF it had reopened before any folder above it was listed
   * (ARCHITECTURE.md 9). Below a folder that cannot be listed nothing can be, so the search ends there.
   * Then it searches below the folder of `near` and below each folder above it, up to `root`. ADT for
   * VS Code sorts a package into folders per object type, and its workspace folder also holds the
   * System Library, so the package of `near` comes first. Without a root only the folder of `near` is
   * searched. Returns the matching files of the first folder that has any, or none once the time
   * limit is reached.
   */
  async find(
    near: Location,
    root: Location | undefined,
    matches: (fileName: string) => boolean,
  ): Promise<Found<Location>> {
    this.forgetOldListings();
    const search: Search = { deadline: Infinity, searched: new Set(), listed: 0, slowestMs: 0 };
    const found = (files: Location[]): Found<Location> => ({
      files,
      listed: search.listed,
      slowestMs: search.slowestMs,
    });
    const path = this.pathFrom(root, this.tree.parent(near));
    for (const folder of path) {
      if ((await this.list(folder, search)) === undefined) {
        return found([]);
      }
    }
    search.deadline = this.limits.now() + this.limits.timeMs;
    let files: Location[] = [];
    for (const folder of [...path].reverse()) {
      files = await this.searchBelow(folder, search, matches);
      if (files.length > 0 || this.limits.now() >= search.deadline) {
        break;
      }
    }
    return found(files);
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

  private async searchBelow(
    start: Location,
    search: Search,
    matches: (fileName: string) => boolean,
  ): Promise<Location[]> {
    const queue = [{ folder: start, depth: 0 }];
    for (let next = queue.shift(); next && this.limits.now() < search.deadline; next = queue.shift()) {
      const { folder, depth } = next;
      if (search.searched.has(this.tree.key(folder))) {
        continue;
      }
      const entries = (await this.list(folder, search)) ?? [];
      const files = entries.filter((entry) => !entry.folder && matches(entry.name));
      if (files.length > 0) {
        return files.map((file) => this.tree.child(folder, file.name));
      }
      if (depth < this.limits.depth) {
        for (const entry of entries.filter((candidate) => candidate.folder)) {
          queue.push({ folder: this.tree.child(folder, entry.name), depth: depth + 1 });
        }
      }
    }
    search.searched.add(this.tree.key(start));
    return [];
  }

  /**
   * A folder listing, reused for a while; `undefined` for a folder that cannot be listed, which is not
   * kept. A listing that this search starts counts in its cost.
   */
  private list(folder: Location, search: Search): Promise<readonly Entry[] | undefined> {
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
      search.listed++;
      search.slowestMs = Math.max(search.slowestMs, this.limits.now() - started);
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
