import type { FlowEdge, FlowEntity, FlowGraph, FlowNode } from "@rap-lens/core";

const PHASES: Record<FlowNode["lane"], string> = {
  interaction: "Interaction phase",
  prepare: "Draft Prepare, before activation",
  finalize: "Save sequence, finalize",
  checkBeforeSave: "Save sequence, check before save",
  save: "Save sequence, save",
};
const KINDS: Record<FlowNode["kind"], string> = {
  operation: "operation",
  association: "create by association",
  action: "action",
  function: "function",
  determination: "determination",
  validation: "validation",
  determineAction: "determine action",
  draftAction: "draft action",
  prepare: "draft determine action",
  event: "event",
};

/** Markdown that explains where one BDEF element sits in the flow of its business object. */
export function describeNode(graph: FlowGraph, entity: FlowEntity, node: FlowNode): string {
  // Nodes of other entities are named as the BDEF writes them: `Child~name`.
  const names = new Map(
    graph.entities.flatMap((owner) =>
      owner.nodes.map(
        (other) =>
          [other.id, owner === entity ? other.name : `${owner.alias ?? owner.name}~${other.name}`] as const,
      ),
    ),
  );
  const related = (edges: FlowEdge[], pick: (edge: FlowEdge) => string): string =>
    edges.map((edge) => `\`${names.get(pick(edge)) ?? "?"}\` (${edge.label})`).join(", ");
  const incoming = graph.edges.filter((edge) => edge.to === node.id);
  const outgoing = graph.edges.filter((edge) => edge.from === node.id);
  const handler =
    node.handlerState === "found" && node.handler
      ? `\`${node.handler.className}\` method \`${node.handler.method}\``
      : node.handlerState === "missing"
        ? `none found in \`${entity.implementationClass?.toUpperCase()}\``
        : node.handlerState === "unknown"
          ? `not known; open \`${entity.implementationClass?.toUpperCase()}\` with its local types`
          : "";
  return [
    `**${KINDS[node.kind]}** \`${node.name}\` of \`${entity.alias ?? entity.name}\``,
    "",
    `- Phase: ${PHASES[node.lane]}`,
    ...(node.triggers.length > 0 ? [`- Trigger: ${node.triggers.join(", ")}`] : []),
    ...(node.badges.length > 0 ? [`- Properties: ${node.badges.join(", ")}`] : []),
    ...(handler ? [`- Handler: ${handler}`] : []),
    ...(node.raisedIn && node.raisedIn.length > 0
      ? [
          `- Raised in: ${node.raisedIn.map((raise) => `\`${raise.className}\` method \`${raise.method}\``).join(", ")}`,
        ]
      : []),
    ...(incoming.length > 0 ? [`- Run by: ${related(incoming, (edge) => edge.from)}`] : []),
    ...(outgoing.length > 0 ? [`- Leads to: ${related(outgoing, (edge) => edge.to)}`] : []),
  ].join("\n");
}
