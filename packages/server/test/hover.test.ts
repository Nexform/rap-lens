import { analyze, type FlowEntity, type FlowNode } from "@rap-lens/core";
import { describe, expect, it } from "vitest";
import { describeNode } from "../src/hover";

const { graph } = analyze(
  {
    uri: "z_x.bdef.asbdef",
    text: `managed implementation in class zbp_x unique;
with draft;
define behavior for Z_X alias X
{
  association _Item { create ( features : instance ); with draft; }
  validation check on save { create; }
  draft determine action Prepare { validation ( always ) check; validation Item ~ check; }
}
define behavior for Z_X_ITEM alias Item
{
  validation check on save { create; field Quantity; }
}`,
  },
  () => [],
);
const [header, item] = graph.entities as [FlowEntity, FlowEntity];
const node = (entity: FlowEntity, name: string) =>
  entity.nodes.find((candidate) => candidate.name === name) as FlowNode;

describe("describeNode", () => {
  it("names elements of other entities as the BDEF does", () => {
    expect(describeNode(graph, header, node(header, "Prepare"))).toContain(
      "- Leads to: `check` (always executes), `Item~check` (executes)",
    );
    const text = describeNode(graph, item, node(item, "check"));
    expect(text).toContain("**validation** `check` of `Item`");
    expect(text).toContain("- Trigger: create, field Quantity");
    expect(text).toContain("- Run by: `X~Prepare` (executes)");
    expect(text).toContain("open `ZBP_X` with its local types");
  });

  it("describes a create by association", () => {
    expect(describeNode(graph, header, node(header, "_Item"))).toBe(
      [
        "**create by association** `_Item` of `X`",
        "",
        "- Phase: Interaction phase",
        "- Properties: features: instance",
      ].join("\n"),
    );
  });
});
