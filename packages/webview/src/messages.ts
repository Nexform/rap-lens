import type { FlowLocation, FlowMapResult } from "@rap-lens/core";

/** Host to view. Both IDEs send the same messages through their own bridge. */
export type HostMessage =
  /** The host has asked for the map of a behavior definition: its answer follows. */
  | { type: "loading"; uri: string }
  | { type: "flowMap"; result: FlowMapResult }
  | { type: "empty"; text?: string }
  | { type: "theme"; dark: boolean };

/**
 * View to host. A location to reveal can name an object: a host that can
 * open objects opens it, any other host shows the location.
 */
export type ViewMessage =
  { type: "ready" } | { type: "refresh" } | { type: "reveal"; location: FlowLocation };
