import { describe, expect, it } from "vitest";
import { analyze, type Range } from "../src/index";

const bdef = {
  uri: "z_x.bdef.asbdef",
  text: `managed implementation in class zbp_x unique;
define behavior for Z_X alias X
persistent table z_x
authorization master ( instance )
{
  update;
  delete;
  action run result [1] $self;
}
define behavior for Z_ITEM alias Item implementation in class zbp_item unique
{
  update;
  determination setNumber on modify { create; }
}`,
};
const pools: Record<string, string> = {
  zbp_x: `CLASS lhc_x DEFINITION INHERITING FROM cl_abap_behavior_handler.
  PRIVATE SECTION.
    METHODS get_instance_authorizations FOR INSTANCE AUTHORIZATION IMPORTING keys REQUEST requested_authorizations FOR X RESULT result.
    METHODS run FOR MODIFY IMPORTING keys FOR ACTION X~run RESULT result.
    METHODS helper.
ENDCLASS.
CLASS lhc_x IMPLEMENTATION.
  METHOD run.
    helper( ).
  ENDMETHOD.
  METHOD helper.
    CLEAR me->last.
  ENDMETHOD.
ENDCLASS.
CLASS lsc_x DEFINITION INHERITING FROM cl_abap_behavior_saver.
  PROTECTED SECTION.
    METHODS finalize REDEFINITION.
ENDCLASS.`,
  zbp_item: `CLASS lhc_item DEFINITION INHERITING FROM cl_abap_behavior_handler.
  PRIVATE SECTION.
    METHODS setnumber FOR DETERMINE ON MODIFY IMPORTING keys FOR Item~setNumber.
ENDCLASS.`,
};

describe("BusinessObject", () => {
  const { bo } = analyze(bdef, (_, name) => (pools[name] ? [{ uri: name, text: pools[name] }] : []));
  const textAt = ({ start, end }: Range) =>
    bdef.text.split("\n")[start.line]?.slice(start.character, end.character);

  it("lists every method of its pools once, each with the part of the BDEF it belongs to", () => {
    expect(
      bo.methods().map(({ method, kind, entity, anchor }) => ({
        method: method.method.text,
        kind,
        entity: entity?.name.text,
        anchor: textAt(anchor),
      })),
    ).toEqual([
      { method: "get_instance_authorizations", kind: "authorization", entity: "Z_X", anchor: "Z_X" },
      { method: "run", kind: "action", entity: "Z_X", anchor: "run" },
      { method: "finalize", kind: "saver", entity: undefined, anchor: "zbp_x" },
      { method: "helper", kind: "helper", entity: undefined, anchor: "zbp_x" },
      { method: "setnumber", kind: "determination", entity: "Z_ITEM", anchor: "setNumber" },
    ]);
    expect(bo.methods()).toBe(bo.methods());
  });

  it("finds the entity that an EML statement addresses", () => {
    const nowhere = { line: 0, character: 0 };
    const eml = { range: { start: nowhere, end: nowhere }, inLoop: false };
    expect(bo.entityOf({ ...eml, root: "z_x", entity: "item" })?.name.text).toBe("Z_ITEM");
    expect(bo.entityOf({ ...eml, entity: "z_item" })?.name.text).toBe("Z_ITEM");
    expect(bo.entityOf({ ...eml, root: "z_other", entity: "item" })).toBeUndefined();
    expect(bo.entityOf({ ...eml, root: "z_x" })).toBeUndefined();
  });
});
