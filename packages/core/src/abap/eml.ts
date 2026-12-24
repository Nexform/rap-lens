import type { Range } from "../text";
import type { BodyStatement } from "./statement";

/** One `ENTITY ...` part of an EML READ or MODIFY statement inside a method. */
export interface EmlPart {
  /** Range of the whole statement: the same object for all of its parts. */
  range: Range;
  /** Root entity of `... ENTITIES OF <root>`; undefined for the short form `... ENTITY`. */
  root?: string;
  /** Undefined if the statement names no entity, as in the dynamic form. */
  entity?: string;
  /**
   * `IN LOCAL MODE` skips feature control, authorization and prechecks of the
   * business object; `PRIVILEGED` skips the authorization checks it allows to skip.
   */
  access?: "local" | "privileged";
}

export interface EmlRead extends EmlPart {
  /** The association of a read by association. */
  association?: string;
  /** Fields of `FIELDS ( ... )`. Empty for `ALL FIELDS` and if the statement does not list them. */
  fields: string[];
}

export interface EmlModify extends EmlPart {
  /** Standard operations on the entity itself; a create by association is not listed. */
  operations: ("create" | "update" | "delete")[];
  /** Fields of `UPDATE FIELDS ( ... )`. Empty if the statement does not list them. */
  fields: string[];
  actions: string[];
}

const EML = /^(READ|MODIFY)\s+(?:ENTITIES|ENTITY)\b/i;
const ROOT = /^\w+\s+ENTITIES\s+OF\s+([\w/]+)/i;
const ENTITY_PART = /\bENTITY\s+(?:IN\s+LOCAL\s+MODE\s+)?([\w/]+)/gi;
const BY_ASSOCIATION = /^\s*BY\s*\\\s*([\w/]+)/i;
const READ_FIELDS = /\bFIELDS\s*\(([^)]*)\)/gi;
const UPDATE_FIELDS = /\bUPDATE\s+FIELDS\s*\(([^)]*)\)/gi;
const EXECUTE = /\bEXECUTE\s+([\w/]+)/gi;
const OPERATIONS = [
  ["create", /(?:^|\s)CREATE\s+(?:FIELDS|SET|FROM|AUTO)\b/i],
  ["update", /(?:^|\s)UPDATE\s+(?:FIELDS|SET|FROM)\b/i],
  ["delete", /(?:^|\s)DELETE\s+FROM\b/i],
] as const;

export type EmlVerb = "READ" | "MODIFY";

/** What an EML READ or MODIFY statement does; undefined for any other statement. */
export function emlVerb({ code }: BodyStatement): EmlVerb | undefined {
  return EML.exec(code)?.[1]?.toUpperCase() as EmlVerb | undefined;
}

/** Splits an EML READ or MODIFY statement into its `ENTITY ...` parts; any other statement has none. */
export function readEml(statement: BodyStatement): { reads: EmlRead[]; modifies: EmlModify[] } {
  const verb = emlVerb(statement);
  if (verb === undefined) {
    return { reads: [], modifies: [] };
  }
  const { code, range } = statement;
  const root = ROOT.exec(code)?.[1];
  const access = accessOf(code);
  const describe = (entity?: string): EmlPart => ({
    range,
    ...(root ? { root } : {}),
    ...(entity ? { entity } : {}),
    ...(access ? { access } : {}),
  });
  const entities = [...code.matchAll(ENTITY_PART)];
  const parts =
    entities.length === 0
      ? [{ part: describe(), body: code }]
      : entities.map((match, index) => ({
          part: describe(match[1]),
          body: code.slice(match.index + match[0].length, entities[index + 1]?.index),
        }));
  return verb === "READ"
    ? { reads: parts.map(({ part, body }) => toRead(part, body)), modifies: [] }
    : { reads: [], modifies: parts.map(({ part, body }) => toModify(part, body)) };
}

function accessOf(code: string): EmlPart["access"] {
  if (/\bIN\s+LOCAL\s+MODE\b/i.test(code)) {
    return "local";
  }
  return /\bPRIVILEGED\b/i.test(code) ? "privileged" : undefined;
}

function toRead(part: EmlPart, body: string): EmlRead {
  const association = BY_ASSOCIATION.exec(body)?.[1];
  return { ...part, ...(association ? { association } : {}), fields: listed(body, READ_FIELDS) };
}

function toModify(part: EmlPart, body: string): EmlModify {
  return {
    ...part,
    operations: OPERATIONS.filter(([, pattern]) => pattern.test(body)).map(([operation]) => operation),
    fields: listed(body, UPDATE_FIELDS),
    actions: listed(body, EXECUTE),
  };
}

/** The names that the group of each match lists, separated by blanks. */
function listed(body: string, pattern: RegExp): string[] {
  return [...body.matchAll(pattern)].flatMap((match) => (match[1] as string).split(/\s+/).filter(Boolean));
}
