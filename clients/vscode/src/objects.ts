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
  /** One search gives up after this time. */
  timeMs: number;
  /** How deep a search goes below each folder it starts from. */
  depth: number;
  /** How long a folder listing is reused: listings in ADT for VS Code take 100 to 240 ms each. */
  listingMs: number;
  now(): number;
}

const LIMITS: SearchLimits = { timeMs: 5000, depth: 6, listingMs: 30_000, now: Date.now };

/** True for a file with source of the object that an analysis reads: of a class only its local types. */
export function holdsSource(fileName: string, type: LookupType, name: string): boolean {
  return (
    isSourceOf(identifyDocument(fileName), type, name) && (type !== "CLAS" || isLocalTypesInclude(fileName))
  );
}

export class ObjectFinder<Location> {
  private readonly listings = new Map<string, { at: number; entries: Promise<readonly Entry[]> }>();

  constructor(
    private readonly tree: FileTree<Location>,
    private readonly limits: SearchLimits = LIMITS,
  ) {}

  /**
   * The files that match, nearest first: below the folder of `near`, then below each folder above it,
   * up to `root`, the workspace folder that holds `near`. ADT for VS Code sorts a package into folders
   * per object type, and its workspace folder also holds the System Library, so the package of `near`
   * comes first. Without a root only the folder of `near` is searched. Returns the matching files of
   * the first folder that has any, or none once the time limit is reached.
   */
  async find(
    near: Location,
    root: Location | undefined,
    matches: (fileName: string) => boolean,
  ): Promise<Location[]> {
    const deadline = this.limits.now() + this.limits.timeMs;
    this.forgetOldListings();
    const searched = new Set<string>();
    let folder = this.tree.parent(near);
    for (;;) {
      const files = await this.searchBelow(folder, searched, matches, deadline);
      const above = this.tree.parent(folder);
      const top =
        root === undefined ||
        this.tree.key(folder) === this.tree.key(root) ||
        this.tree.key(above) === this.tree.key(folder);
      if (files.length > 0 || top || this.limits.now() >= deadline) {
        return files;
      }
      folder = above;
    }
  }

  private async searchBelow(
    start: Location,
    searched: Set<string>,
    matches: (fileName: string) => boolean,
    deadline: number,
  ): Promise<Location[]> {
    const queue = [{ folder: start, depth: 0 }];
    for (let next = queue.shift(); next && this.limits.now() < deadline; next = queue.shift()) {
      const { folder, depth } = next;
      if (searched.has(this.tree.key(folder))) {
        continue;
      }
      const entries = await this.list(folder);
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
    searched.add(this.tree.key(start));
    return [];
  }

  /** A folder listing, reused for a while; a folder that cannot be listed counts as empty and is not kept. */
  private list(folder: Location): Promise<readonly Entry[]> {
    const key = this.tree.key(folder);
    const cached = this.listings.get(key);
    if (cached) {
      return cached.entries;
    }
    const entries = this.tree.list(folder).catch(() => {
      this.listings.delete(key);
      return [];
    });
    this.listings.set(key, { at: this.limits.now(), entries });
    return entries;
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
