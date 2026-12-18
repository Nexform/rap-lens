import type { LookupType, SourceFile } from "@rap-lens/core";

export type { FlowMapResult } from "@rap-lens/core";

/** Client to server: the flow map of an open BDEF. `refresh` reads sources that are not open again. */
export const FLOW_MAP = "rapLens/flowMap";

export interface FlowMapParams {
  uri: string;
  refresh?: boolean;
}

/**
 * Server to client: the sources of an object that are not open. The server
 * never reads disk or network itself. It asks for every object an analysis
 * needs, also for one that is open in part, such as a class with one include
 * open. The client answers with the sources it has not synchronized as open
 * documents and leaves the open ones out: those the server has already, with
 * their unsaved edits. A source under the URI of an open document is ignored,
 * so a client that reads the same files it has open need not filter them. An
 * empty list or null means "nothing more reachable here"; an object without
 * any source shows as unresolved in the flow map.
 */
export const READ_OBJECT = "rapLens/readObject";

export interface ReadObjectParams {
  /** A class, a data definition (CDS view) or a behavior definition. */
  type: LookupType;
  /** Object name in lower case. */
  name: string;
  /** URI of the document that needs the object. */
  near: string;
}

export type ReadObjectResult = SourceFile[] | null;

/**
 * Server to client, a notification: an analysis of the open BDEF `uri` has
 * ended and its diagnostics are published, so its flow map may have changed.
 * Only a client that declares it in `initialize` gets it, see
 * `ExperimentalCapabilities`; others would log it as an unknown method.
 */
export const ANALYZED = "rapLens/analyzed";

export interface AnalyzedParams {
  uri: string;
}

/** What a client puts into `capabilities.experimental` of `initialize`. */
export interface ExperimentalCapabilities {
  rapLens?: {
    /** The client takes `rapLens/analyzed`. */
    analyzed?: boolean;
  };
}
