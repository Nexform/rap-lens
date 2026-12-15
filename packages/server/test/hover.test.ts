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

  it("says where an event is raised", () => {
    const events = analyze(
      {
        uri: "z_y.bdef.asbdef",
        text: `managed with additional save implementation in class zbp_y unique;
define behavior for Z_Y alias Y
{
  event Created parameter Z_A_CREATED;
}`,
      },
      () => [
        {
          uri: "zbp_y.clas.locals_imp.abap",
          text: `CLASS lsc_y DEFINITION INHERITING FROM cl_abap_behavior_saver.
  PROTECTED SECTION.
    METHODS save_modified REDEFINITION.
ENDCLASS.
CLASS lsc_y IMPLEMENTATION.
  METHOD save_modified.
    RAISE ENTITY EVENT z_y~Created FROM VALUE #( ).
  ENDMETHOD.
ENDCLASS.`,
        },
      ],
    ).graph;
    const owner = events.entities[0] as FlowEntity;
    expect(describeNode(events, owner, node(owner, "Created"))).toBe(
      [
        "**event** `Created` of `Y`",
        "",
        "- Phase: Save sequence, save",
        "- Properties: parameter Z_A_CREATED",
        "- Raised in: `lsc_y` method `save_modified`",
      ].join("\n"),
    );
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
