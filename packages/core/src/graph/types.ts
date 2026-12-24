import type { ImplementationType, Numbering, SaveOption } from "../bdef/ast";
import type { PoolState } from "../model";
import type { LookupType } from "../source";
import type { Range } from "../text";

/**
 * An object of the system that a text names. Only its type and name are
 * known; whether it exists and where its source is, the host finds out.
 */
export interface FlowObject {
  type: LookupType | "TABL";
  name: string;
}

export interface FlowLocation {
  uri: string;
  range: Range;
  /**
   * Set if the text at this place names an object. A host that can open
   * objects opens it; any other host shows the place, from where the IDE's
   * own navigation leads on.
   */
  object?: FlowObject;
}

export type FlowNodeKind =
  | "operation"
  /** A create by association, declared as `association _Child { create; }`. */
  | "association"
  | "action"
  | "function"
  | "determination"
  | "validation"
  | "determineAction"
  | "draftAction"
  | "prepare"
  | "event";

/** Where a node runs: during the interaction phase, in draft Prepare, or in a step of the save sequence. */
export type FlowLane = "interaction" | "prepare" | "finalize" | "checkBeforeSave" | "save";

export interface FlowHandler {
  className: string;
  method: string;
  location: FlowLocation;
}

export interface FlowNode {
  id: string;
  kind: FlowNodeKind;
  name: string;
  lane: FlowLane;
  /** Trigger conditions, for example `create` or `field BookingFee`. */
  triggers: string[];
  badges: string[];
  location: FlowLocation;
  /** `unknown` means the behavior pool is not available; `none` means no handler is expected. */
  handlerState: "found" | "missing" | "unknown" | "none";
  handler?: FlowHandler;
  /** Events only: the methods that raise the event, each located at its RAISE ENTITY EVENT statement. */
  raisedIn?: FlowHandler[];
  /** The declaration in the base BDEF of what the node exposes, or adds to in an extension. */
  base?: FlowLocation;
}

export interface FlowEdge {
  from: string;
  to: string;
  /** `writes` edges are detected from EML MODIFY statements in handler methods. */
  kind: "triggers" | "executes" | "writes";
  label: string;
}

/** A handler of the entity as a whole, for example `instance features` or `early numbering`. */
export interface FlowEntityHandler {
  label: string;
  handler: FlowHandler;
}

/**
 * A field that the behavior definition or a handler names. The other fields
 * of the entity are in its CDS view, which the flow map does not read.
 */
export interface FlowField {
  name: string;
  /** Field characteristics, for example `readonly` or `mandatory: create`. */
  characteristics: string[];
  /** The first field statement that names the field, if there is one. */
  location?: FlowLocation;
  /** Ids of the determinations and validations that a change of the field triggers. */
  triggers: string[];
  /** Ids of the determinations and actions whose handler writes the field with EML. */
  writtenBy: string[];
}

/** The base entity of an entity in a projection, an interface or an extension. */
export interface FlowBase {
  name: string;
  location: FlowLocation;
  /** Operations and actions that the base offers and that are not exposed. Always empty in an extension. */
  notExposed: { label: string; location: FlowLocation }[];
}

/**
 * A part of the entity header, for example `persistent table z_travel`. Its
 * location is the name it refers to, so the IDE's own navigation can go on
 * from there to the table, the field or the association.
 */
export interface FlowCharacteristic {
  text: string;
  location: FlowLocation;
}

/** An association that is part of the structure of an abstract BDEF. Its target is in the CDS view. */
export interface FlowAssociation {
  name: string;
  /** For example `mandatory: execute`. */
  attributes: string[];
  location: FlowLocation;
}

export interface FlowSideEffect {
  when: string;
  then: string;
  location: FlowLocation;
}

export interface FlowEntity {
  name: string;
  /** `extend behavior for`: the entity belongs to what is extended, and only what is added to it is known. */
  extended: boolean;
  alias?: string;
  location: FlowLocation;
  implementationClass?: string;
  /** Where the BDEF names the implementation class. */
  implementationClassLocation?: FlowLocation;
  poolState: PoolState;
  /** `managed` unless the entity or the header asks for an additional or unmanaged save. */
  save: "managed" | SaveOption;
  numbering?: Numbering;
  /** The data definition of a new entity, then locking, ETags, authorization and tables from its header. */
  characteristics: FlowCharacteristic[];
  nodes: FlowNode[];
  fields: FlowField[];
  entityHandlers: FlowEntityHandler[];
  /** Redefined methods of the saver class, in the order of the save sequence. */
  saverMethods: FlowHandler[];
  /** Set if the entity has a base, and all sources on the way to it are available. */
  base?: FlowBase;
  sideEffects: FlowSideEffect[];
  /** Abstract BDEFs only: the nodes below this one in the structure that the BDEF describes. */
  associations?: FlowAssociation[];
}

export interface FlowGraph {
  /** 2: no `supported` anymore, because every type of BDEF is mapped. */
  schemaVersion: 2;
  uri: string;
  implementationType: ImplementationType;
  draft: boolean;
  collaborativeDraft: boolean;
  strict: boolean;
  /** The number of `strict ( 2 )`, if the BDEF names one. */
  strictMode?: number;
  /** Abstract BDEFs only: `with hierarchy`, one deep structure of all entities. */
  hierarchy?: boolean;
  /** Projections and interfaces only: whether the root projection view and the base BDEF were available. */
  projection?: { viewFound: boolean; base?: string; baseFound: boolean };
  /** Extensions only. */
  extension?: {
    /** What is extended, if the header names it: a projection or an abstract BDEF. */
    of?: "projection" | "abstract";
    /** The interface BDEF through which the extension uses its business object. */
    interface?: string;
    /** The first object on the way to what is extended that was not available. */
    missing?: FlowObject;
  };
  entities: FlowEntity[];
  edges: FlowEdge[];
}
