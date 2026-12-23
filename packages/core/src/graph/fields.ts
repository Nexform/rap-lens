import type { Entity } from "../bdef/ast";
import type { Write } from "../effects";
import { pick, sameName, type BusinessObject } from "../model";
import type { IdOf } from "./edges";
import type { FlowField } from "./types";

/**
 * The fields of an entity that its field statements, the trigger conditions of
 * its determinations and validations, or an EML MODIFY in a handler name.
 * Fields are told apart without regard to case.
 */
export function fieldsOf(bo: BusinessObject, entity: Entity, writes: Write[], idOf: IdOf): FlowField[] {
  const fields: FlowField[] = [];
  const fieldOf = (name: string): FlowField => {
    let field = fields.find((candidate) => sameName(candidate.name, name));
    if (!field) {
      field = { name, characteristics: [], triggers: [], writtenBy: [] };
      fields.push(field);
    }
    return field;
  };
  const addOnce = (list: string[], value: string): void => {
    if (!list.includes(value)) {
      list.push(value);
    }
  };
  for (const statement of pick(entity, "field")) {
    for (const name of statement.fields) {
      const field = fieldOf(name.text);
      field.location ??= { uri: bo.source.uri, range: name.range };
      statement.attributes.forEach((attribute) => addOnce(field.characteristics, attribute));
    }
  }
  for (const element of [...pick(entity, "determination"), ...pick(entity, "validation")]) {
    for (const trigger of element.triggers.fields) {
      addOnce(fieldOf(trigger.text).triggers, idOf(element));
    }
  }
  for (const { element, modify } of writes.filter((write) => write.written === entity)) {
    for (const name of modify.fields) {
      addOnce(fieldOf(name).writtenBy, idOf(element));
    }
  }
  return fields;
}
