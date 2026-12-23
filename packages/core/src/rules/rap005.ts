import type { EmlRead } from "../abap/eml";
import type { BodyStatement } from "../abap/statement";
import type { Entity } from "../bdef/ast";
import { sameName, type BehaviorMethod, type BusinessObject } from "../model";
import type { Rule } from "./rule";

/**
 * Handlers that work on the current state of an instance. Authorization is
 * left out because it may compare with what is saved, numbering because it
 * looks for the highest number.
 */
const KINDS: readonly BehaviorMethod["kind"][] = [
  "determination",
  "validation",
  "action",
  "function",
  "features",
];
const SOURCES = /\b(?:FROM|JOIN)\s+([\w/]+)/gi;
/** The rows that the handler works on: `WHERE id = @travel-TravelID`, or a join with an internal table. */
const BY_ROW = /(?:=|\bEQ\b)\s*@?\(?\s*(?!sy(?:st)?-)<?\w+>?(?:\[[^\]]*\])?-\w|\bJOIN\s+@/i;
/** What EML cannot answer: aggregates, and the search for other instances, as in a check for duplicates. */
const BEYOND_EML = /\b(?:AVG|COUNT|MAX|MIN|STRING_AGG|SUM)\s*\(|<>|\bNE\b/i;

export const rap005: Rule = {
  id: "RAP005",
  title: "Handler reads data of its own business object with SELECT",
  severity: "warning",
  check(bo) {
    const { implementationType } = (bo.document.extension ? bo.base?.document : bo.document) ?? {};
    if (implementationType !== "managed") {
      return [];
    }
    return bo
      .methods()
      .filter(needsCurrentState)
      .flatMap(({ method, anchor }) =>
        method.body.filter(selectsItsRows).flatMap(({ code, range }) => {
          const source = [...code.matchAll(SOURCES)]
            .map((match) => match[1] as string)
            .find((name) => {
              const entity = entityBehind(bo, name);
              // Next to an EML READ of the entity, the SELECT is taken for a comparison of old and new.
              return entity && !method.reads.some((read) => mayRead(bo, read, entity));
            });
          return source === undefined
            ? []
            : [
                {
                  message: `SELECT from ${source.toUpperCase()} in ${method.method.text} reads only what is saved, not the changes in the transactional buffer. Read instances of the own business object with EML READ ENTITIES IN LOCAL MODE.`,
                  uri: method.uri,
                  range,
                  anchor,
                },
              ];
        }),
      );
  },
};

/** A static action has no instance, and a deleted instance is only left where it was saved. */
function needsCurrentState({ kind, element }: BehaviorMethod): boolean {
  const isStatic = element?.kind === "action" && element.static;
  const onDelete = element && "triggers" in element && element.triggers.delete;
  return KINDS.includes(kind) && !isStatic && !onDelete;
}

const selectsItsRows = ({ code }: BodyStatement): boolean =>
  /^SELECT\b/i.test(code) && BY_ROW.test(code) && !BEYOND_EML.test(code);

/** The entity whose view, persistent table or draft table has this name; an extended entity has those of its base. */
const entityBehind = (bo: BusinessObject, source: string): Entity | undefined =>
  bo.document.entities.find((entity) => {
    const declared = entity.extends ? bo.base?.entityOf(entity) : entity;
    return [declared?.name, declared?.persistentTable, declared?.draftTable].some(
      (own) => own !== undefined && sameName(own.text, source),
    );
  });

/** The BDEF does not name the target of an association, so it may be any of the other entities. */
function mayRead(bo: BusinessObject, read: EmlRead, entity: Entity): boolean {
  const from = bo.entityOf(read);
  return from !== undefined && (read.association === undefined) === (from === entity);
}
