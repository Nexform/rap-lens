import type { Finding, FlowEntity, FlowGraph, FlowLocation, FlowMapResult, FlowNode } from "@rap-lens/core";
import type { Collapsing } from "./collapse";
import { h } from "./dom";
import type { ViewMessage } from "./messages";
import type { Selection } from "./selection";
import type { ViewState } from "./state";

export type Post = (message: ViewMessage) => void;

/** What every part of the map needs while one result is rendered. */
export interface View {
  graph: FlowGraph;
  /** The root entity of the business object. */
  rootEntity: FlowEntity;
  state: ViewState;
  selection: Selection;
  collapsing: Collapsing;
  /** A button that shows a source position in the editor, or opens the object that the position names. */
  link: (text: string, location: FlowLocation, className?: string) => HTMLButtonElement;
  /** The node with this id, if the map has one. */
  nodeOf: (id: string) => FlowNode | undefined;
  /** The name of a node as the BDEF writes it from another entity: `Child~name`. */
  nameFrom: (id: string, from: FlowEntity) => string;
  findingsOf: (node: FlowNode) => Finding[];
  /** The node whose declaration starts at this position of the BDEF: findings are anchored there. */
  nodeAt: (anchor: Finding["anchor"]) => FlowNode | undefined;
}

const isAt = (node: FlowNode, anchor: Finding["anchor"]): boolean =>
  anchor.start.line === node.location.range.start.line &&
  anchor.start.character === node.location.range.start.character;

export function createView(
  { graph, findings }: FlowMapResult,
  rootEntity: FlowEntity,
  post: Post,
  parts: Pick<View, "state" | "selection" | "collapsing">,
): View {
  const owners = new Map(
    graph.entities.flatMap((entity) => entity.nodes.map((node) => [node.id, { entity, node }] as const)),
  );
  return {
    graph,
    rootEntity,
    ...parts,
    link: (text, location, className = "link") => {
      const element = h("button", className, text);
      element.type = "button";
      element.title = location.object ? `Open ${location.object.name.toUpperCase()}` : "Show in editor";
      element.addEventListener("click", (event) => {
        event.stopPropagation();
        post({ type: "reveal", location });
      });
      return element;
    },
    nodeOf: (id) => owners.get(id)?.node,
    nameFrom: (id, from) => {
      const target = owners.get(id);
      if (!target) {
        return "?";
      }
      return target.entity === from
        ? target.node.name
        : `${target.entity.alias ?? target.entity.name}~${target.node.name}`;
    },
    findingsOf: (node) => findings.filter((finding) => isAt(node, finding.anchor)),
    nodeAt: (anchor) => [...owners.values()].find(({ node }) => isAt(node, anchor))?.node,
  };
}
