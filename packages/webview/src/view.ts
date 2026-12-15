import type { Finding, FlowEntity, FlowGraph, FlowLocation, FlowMapResult, FlowNode } from "@rap-lens/core";
import { h } from "./dom";
import type { ViewMessage } from "./messages";
import { createSelection, type Selection } from "./selection";

export type Post = (message: ViewMessage) => void;

/** What every part of the map needs while one result is rendered. */
export interface View {
  graph: FlowGraph;
  /** The root entity of the business object. */
  rootEntity: FlowEntity;
  selection: Selection;
  /** A button that shows a source position in the editor. */
  link: (text: string, location: FlowLocation, className?: string) => HTMLButtonElement;
  /** The node with this id, if the map has one. */
  nodeOf: (id: string) => FlowNode | undefined;
  /** The name of a node as the BDEF writes it from another entity: `Child~name`. */
  nameFrom: (id: string, from: FlowEntity) => string;
  findingsOf: (node: FlowNode) => Finding[];
}

export function createView(
  root: HTMLElement,
  { graph, findings }: FlowMapResult,
  rootEntity: FlowEntity,
  post: Post,
): View {
  const owners = new Map(
    graph.entities.flatMap((entity) => entity.nodes.map((node) => [node.id, { entity, node }] as const)),
  );
  return {
    graph,
    rootEntity,
    selection: createSelection(root, graph),
    link: (text, location, className = "link") => {
      const element = h("button", className, text);
      element.type = "button";
      element.title = "Show in editor";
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
    findingsOf: (node) =>
      findings.filter(
        (finding) =>
          finding.anchor.start.line === node.location.range.start.line &&
          finding.anchor.start.character === node.location.range.start.character,
      ),
  };
}
