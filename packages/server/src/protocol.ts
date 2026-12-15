import type { LookupType, SourceFile } from "@rap-lens/core";

export type { FlowMapResult } from "@rap-lens/core";

/** Client to server: the flow map of an open BDEF. `refresh` reads objects that are not open again. */
export const FLOW_MAP = "rapLens/flowMap";

export interface FlowMapParams {
  uri: string;
  refresh?: boolean;
}

/**
 * Server to client: the source of an object that is not open. The server
 * never reads disk or network itself. An empty list or null means "not
 * reachable here"; the flow map then shows the object as unresolved.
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
