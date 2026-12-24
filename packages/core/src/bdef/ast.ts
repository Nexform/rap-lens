import type { Range } from "../text";

/** An identifier as written in the source, with its position. */
export interface Name {
  text: string;
  range: Range;
}

export interface Comment {
  text: string;
  range: Range;
}

/** A place where the parser had to recover. Not shown to users; ADT reports syntax errors itself. */
export interface ParseIssue {
  message: string;
  range: Range;
}

export type ImplementationType =
  "managed" | "unmanaged" | "abstract" | "projection" | "interface" | "extension" | "unknown";
export type FeatureControl = "instance" | "global";
/** `with additional save` or `with unmanaged save`; a managed BO saves itself without them. */
export type SaveOption = "additional" | "unmanaged";
/** `early numbering` or `late numbering` in the entity header. */
export type Numbering = "early" | "late";

export interface Triggers {
  create: boolean;
  update: boolean;
  delete: boolean;
  fields: Name[];
}

/** A validation or determination listed in a determine action or in Prepare. */
export interface ExecutionRef {
  kind: "validation" | "determination";
  /** Alias or name of the child entity for `Child~name`; undefined for the declaring entity. */
  entity?: string;
  name: Name;
  /** `( always )`: executed regardless of the trigger conditions. */
  always: boolean;
}

/** `group <name> implementation in class <class> unique { ... }` around an element. */
export interface Group {
  name: Name;
  implementationClass?: Name;
}

interface ElementBase {
  range: Range;
  group?: Group;
  /** `extend ...` in an extension: adds to an element that the extended BDEF declares. */
  extend?: true;
}

export interface Operation extends ElementBase {
  kind: "operation";
  operation: "create" | "update" | "delete";
  name: Name;
  internal: boolean;
  features?: FeatureControl;
  /** `( authorization : none )` and the like, as written and in lower case. */
  authorization?: string;
  precheck: boolean;
  /** `create { default function GetDefaultsForCreate; }`. */
  defaultFunction?: Name;
}

export interface FieldAttributes extends ElementBase {
  kind: "field";
  /** As written, in lower case: `readonly`, `readonly: update`, `numbering: managed`. */
  attributes: string[];
  features?: FeatureControl;
  fields: Name[];
}

export interface Association extends ElementBase {
  kind: "association";
  name: Name;
  /** In front of the name, as written and in lower case: `mandatory: execute` in an abstract BDEF. */
  attributes: string[];
  /** `{ create; }`: instances of the child entity can be created through the association. */
  create: boolean;
  /** `internal create`. */
  internal: boolean;
  /** Feature control of the create. */
  features?: FeatureControl;
  /** Authorization of the create, as written: `create ( authorization : update );`. */
  authorization?: string;
  /** `create { default function ...; }`. */
  defaultFunction?: Name;
  withDraft: boolean;
}

export interface Action extends ElementBase {
  kind: "action";
  flavor: "action" | "function";
  name: Name;
  internal: boolean;
  static: boolean;
  factory: boolean;
  repeatable: boolean;
  /** `default factory action`: the framework can provide the implementation. */
  default: boolean;
  features?: FeatureControl;
  authorization?: string;
  precheck: boolean;
  parameter?: Name;
  result?: string;
  /** `action ... { default function ...; }`. */
  defaultFunction?: Name;
}

export interface Determination extends ElementBase {
  kind: "determination";
  name: Name;
  timing: "modify" | "save";
  triggers: Triggers;
}

export interface Validation extends ElementBase {
  kind: "validation";
  name: Name;
  triggers: Triggers;
}

export interface DetermineAction extends ElementBase {
  kind: "determineAction";
  name: Name;
  internal: boolean;
  authorization?: string;
  executes: ExecutionRef[];
}

export interface DraftAction extends ElementBase {
  kind: "draftAction";
  name: Name;
  optimized: boolean;
  additionalImplementation: boolean;
  features?: FeatureControl;
}

/** `draft determine action Prepare { ... }` */
export interface Prepare extends ElementBase {
  kind: "prepare";
  name: Name;
  executes: ExecutionRef[];
}

/** One side of a side effect, for example `field TotalPrice`, `entity _Booking` or `messages`. */
export interface SideEffectItem {
  kind: string;
  name?: string;
}

export interface SideEffect {
  sources: SideEffectItem[];
  /** Set for `determine action <name> executed on ...`. */
  determineAction?: Name;
  targets: SideEffectItem[];
  range: Range;
}

export interface SideEffects extends ElementBase {
  kind: "sideEffects";
  effects: SideEffect[];
}

/** A business event: `event Created parameter Z_A_CREATED;`. */
export interface BusinessEvent extends ElementBase {
  kind: "event";
  name: Name;
  /** `managed event`. */
  managed: boolean;
  /** `managed event Notified on Created`: the framework raises it with that event. */
  on?: Name;
  parameter?: Name;
}

/** `use ...` in a projection or interface BDEF: behavior of the base BDEF that it exposes. */
export interface Use extends ElementBase {
  kind: "use";
  target: "create" | "update" | "delete" | "action" | "function" | "association" | "event";
  /** The operation keyword, or the name of the element in the base BDEF. */
  name: Name;
  /** `as <alias>`: the name of the element in the projection. */
  alias?: Name;
  /** `( augment )`: the projection adds data before the base operation runs. */
  augment: boolean;
  precheck: boolean;
  /** Associations: `{ create; }` exposes the create by association. */
  create: boolean;
}

/** A statement the parser does not model, such as `mapping for`. */
export interface UnknownElement extends ElementBase {
  kind: "unknown";
  keyword: string;
}

export type Element =
  | Operation
  | FieldAttributes
  | Association
  | Action
  | Determination
  | Validation
  | DetermineAction
  | DraftAction
  | Prepare
  | SideEffects
  | BusinessEvent
  | Use
  | UnknownElement;

/** A part of the entity header that the flow map lists; nothing is derived from it. */
export interface Characteristic {
  /** A short text, for example `lock master` or `persistent table z_travel`. */
  text: string;
  /**
   * The name it refers to, if it has one: a table, a field or an association.
   * With the name selected in the editor, the IDE's own navigation opens the
   * object. Without a name: the keywords.
   */
  range: Range;
  /** The object it names, if it names one: a database table or a data definition. */
  object?: { type: "TABL" | "DDLS"; name: string };
}

export interface Entity {
  /** The CDS entity; for `extend behavior for`, what the extended BDEF calls it: its alias, or its name. */
  name: Name;
  /** `extend behavior for`: an entity of the extended BDEF that an extension adds to. */
  extends: boolean;
  alias?: Name;
  implementationClass?: Name;
  persistentTable?: Name;
  draftTable?: Name;
  saveOption?: SaveOption;
  numbering?: Numbering;
  authorizationMaster: string[];
  /** Locking, ETags, authorization and tables of the header, in source order. */
  characteristics: Characteristic[];
  elements: Element[];
  range: Range;
}

/** What the header of an extension says about the BDEF that it extends. */
export interface Extension {
  /** `using interface <name>`: the interface BDEF through which the extension uses its business object. */
  interface?: Name;
  /** `for projection` or `for abstract`. Without it, a BDEF that declares behavior itself is extended. */
  of?: "projection" | "abstract";
}

export interface BdefDocument {
  implementationType: ImplementationType;
  /** Set for extensions only. */
  extension?: Extension;
  /** `implementation in class` from the header. */
  implementationClass?: Name;
  /** Save option from the header; it applies to every entity that names none. */
  saveOption?: SaveOption;
  strict: boolean;
  /** The number of `strict ( 2 )`; undefined for a plain `strict` and for BDEFs that are not strict. */
  strictMode?: number;
  draft: boolean;
  /** `with collaborative draft`. */
  collaborativeDraft: boolean;
  /** `with hierarchy` in an abstract BDEF: its entities make up one deep structure. */
  hierarchy: boolean;
  entities: Entity[];
  comments: Comment[];
  issues: ParseIssue[];
}
