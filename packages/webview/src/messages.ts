import type { FlowLocation, FlowMapResult } from "@rap-lens/core";

/** Host to view. Both IDEs send the same messages through their own bridge. */
export type HostMessage =
  | { type: "flowMap"; result: FlowMapResult }
  | { type: "empty"; text?: string }
  | { type: "theme"; dark: boolean };

/** View to host. */
export type ViewMessage =
  { type: "ready" } | { type: "refresh" } | { type: "reveal"; location: FlowLocation };
