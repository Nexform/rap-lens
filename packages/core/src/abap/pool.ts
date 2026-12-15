import { ABAPObject, Comment, MemoryFile, Registry } from "@abaplint/core";
import type { Name } from "../bdef/ast";
import type { SourceFile } from "../source";
import type { Range } from "../text";

export type HandlerKind =
  | "determination"
  | "validation"
  | "action"
  | "function"
  | "operation"
  | "features"
  | "authorization"
  | "precheck"
  | "numbering"
  | "lock"
  | "read"
  | "other";

/** What a handler method implements: `FOR <entity>~<name>`, or a standard operation of an entity. */
export interface HandlerTarget {
  kind: "determination" | "validation" | "action" | "function" | "create" | "update" | "delete";
  entity: string;
  /** Element name. For standard operations: the association of a create by association, else empty. */
  name: string;
}

/** One `ENTITY ...` part of an EML MODIFY statement inside a handler method. */
export interface EmlModify {
  /** Range of the whole statement. */
  range: Range;
  /** Root entity of `MODIFY ENTITIES OF <root>`; undefined for the short form `MODIFY ENTITY`. */
  root?: string;
  /** Undefined if the statement names no entity, as in the dynamic form. */
  entity?: string;
  /** Standard operations on the entity itself; a create by association is not listed. */
  operations: ("create" | "update" | "delete")[];
  /** Fields of `UPDATE FIELDS ( ... )`. Empty if the statement does not list them. */
  fields: string[];
  actions: string[];
}

export interface HandlerMethod {
  uri: string;
  className: string;
  method: Name;
  kind: HandlerKind;
  /** `instance` or `global` for feature control and authorization handlers. */
  scope?: "instance" | "global";
  /** Entity of a feature control, authorization, precheck, numbering, lock or read handler. */
  entity?: string;
  /** Association of a numbering or read handler that works by association. */
  association?: string;
  /** Operations of a precheck handler. */
  operations: string[];
  targets: HandlerTarget[];
  /** The `METHOD <name>.` statement, if the implementation was found. */
  implementation?: Range;
  modifies: EmlModify[];
}

export interface SaverMethod {
  uri: string;
  className: string;
  method: Name;
  /** The `METHOD <name>.` statement, if the implementation was found. */
  implementation?: Range;
}

/** A `RAISE ENTITY EVENT <entity>~<event>` statement inside a method. */
export interface EventRaise {
  uri: string;
  className: string;
  method: string;
  entity: string;
  event: string;
  /** Range of the statement. */
  range: Range;
}

export interface BehaviorPool {
  /** Local classes that inherit from the RAP handler or saver class, in lower case. */
  behaviorClasses: string[];
  handlers: HandlerMethod[];
  saverMethods: SaverMethod[];
  /** Raised events of every class in the include: a helper or the global class may raise them too. */
  eventRaises: EventRaise[];
}

// abaplint picks the parser by file name; this one marks the text as local class implementations.
const FILE_NAME = "rap_lens_pool.clas.locals_imp.abap";
const CLASS_DEFINITION =
  /^CLASS\s+([\w/]+)\s+DEFINITION\b(?!\s+(?:DEFERRED|LOCAL\s+FRIENDS)\b)(?:.*?\bINHERITING\s+FROM\s+([\w/]+))?/is;
const CLASS_IMPLEMENTATION = /^CLASS\s+([\w/]+)\s+IMPLEMENTATION\b/i;
const METHODS = /^(?:CLASS-)?METHODS\s+([\w/]+)\s+(.*)$/is;
const METHOD = /^METHOD\s+([\w/~]+)\s*\./i;
const EML_MODIFY = /^MODIFY\s+(?:ENTITIES|ENTITY)\b/i;
const RAISE_EVENT = /^RAISE\s+ENTITY\s+EVENT\s+([\w/]+)~([\w/]+)/i;
/**
 * The last result per include. Most analyses follow an edit of the BDEF, with
 * unchanged pools, and parsing ABAP is by far the slowest step. Callers must
 * not change the result.
 */
const parsed = new Map<string, { text: string; pool: BehaviorPool }>();
const PARSED_LIMIT = 32;
const HANDLER_CLASS = "cl_abap_behavior_handler";
const SAVER_CLASS = "cl_abap_behavior_saver";

/**
 * Reads the local handler and saver classes of a behavior pool include.
 * abaplint does the lexing and statement splitting; RAP handler syntax is
 * matched on the statement text, so an include with syntax errors still works.
 * Only classes that inherit from the RAP handler or saver class count: test
 * methods (`FOR TESTING`) and event handlers (`FOR EVENT`) are not handlers.
 */
export function parsePool(source: SourceFile): BehaviorPool {
  const known = parsed.get(source.uri);
  if (known?.text === source.text) {
    return known.pool;
  }
  const pool = readPool(source);
  parsed.delete(source.uri);
  parsed.set(source.uri, { text: source.text, pool });
  if (parsed.size > PARSED_LIMIT) {
    parsed.delete(parsed.keys().next().value as string);
  }
  return pool;
}

function readPool(source: SourceFile): BehaviorPool {
  const handlers: HandlerMethod[] = [];
  const saverMethods: SaverMethod[] = [];
  const eventRaises: EventRaise[] = [];
  const declared = new Map<string, HandlerMethod | SaverMethod>();
  const superClasses = new Map<string, string>();
  /** Follows the superclasses that this include defines itself. */
  const inherits = (className: string, base: string): boolean => {
    let current = superClasses.get(className);
    for (let depth = 0; current !== undefined && depth < 8; depth++) {
      if (current.startsWith(base)) {
        return true;
      }
      current = superClasses.get(current);
    }
    return false;
  };
  let definitionOf = "";
  let implementationOf = "";
  let current: HandlerMethod | undefined;
  /** Name of the method whose implementation is being read, whatever its class. */
  let methodName: string | undefined;

  for (const statement of statementsOf(source.text)) {
    if (statement.get() instanceof Comment) {
      continue;
    }
    const text = statement.concatTokens();
    const range = toRange(statement.getStart(), statement.getEnd());
    let match: RegExpExecArray | null;
    if ((match = CLASS_DEFINITION.exec(text))) {
      definitionOf = (match[1] as string).toLowerCase();
      superClasses.set(definitionOf, (match[2] ?? "").toLowerCase());
    } else if ((match = CLASS_IMPLEMENTATION.exec(text))) {
      implementationOf = (match[1] as string).toLowerCase();
    } else if ((match = METHODS.exec(text))) {
      const nameToken = statement
        .getTokens()
        .find((token) => token.getStr().toLowerCase() === match?.[1]?.toLowerCase());
      const method: Name = {
        text: match[1] as string,
        range: nameToken ? toRange(nameToken.getStart(), nameToken.getEnd()) : range,
      };
      const declaration = match[2] as string;
      const key = `${definitionOf}~${method.text.toLowerCase()}`;
      if (/^FOR\b/i.test(declaration)) {
        const handler = toHandler(source.uri, definitionOf, method, declaration);
        handlers.push(handler);
        declared.set(key, handler);
      } else if (/^REDEFINITION\b/i.test(declaration)) {
        const saver: SaverMethod = { uri: source.uri, className: definitionOf, method };
        saverMethods.push(saver);
        declared.set(key, saver);
      }
    } else if ((match = METHOD.exec(text))) {
      const method = declared.get(`${implementationOf}~${(match[1] as string).toLowerCase()}`);
      if (method) {
        method.implementation = range;
      }
      current = method && "modifies" in method ? method : undefined;
      methodName = match[1] as string;
    } else if (/^ENDMETHOD\b/i.test(text)) {
      current = undefined;
      methodName = undefined;
    } else if (current && EML_MODIFY.test(text)) {
      current.modifies.push(...toModifies(text, range));
    } else if (methodName !== undefined && (match = RAISE_EVENT.exec(text))) {
      eventRaises.push({
        uri: source.uri,
        className: implementationOf,
        method: methodName,
        entity: match[1] as string,
        event: match[2] as string,
        range,
      });
    }
  }
  return {
    behaviorClasses: [...superClasses.keys()].filter(
      (name) => inherits(name, HANDLER_CLASS) || inherits(name, SAVER_CLASS),
    ),
    handlers: handlers.filter((handler) => inherits(handler.className, HANDLER_CLASS)),
    saverMethods: saverMethods.filter((saver) => inherits(saver.className, SAVER_CLASS)),
    eventRaises,
  };
}

function statementsOf(text: string) {
  try {
    const registry = new Registry().addFile(new MemoryFile(FILE_NAME, text)).parse();
    return [...registry.getObjects()]
      .flatMap((object) => (object instanceof ABAPObject ? object.getABAPFiles() : []))
      .flatMap((file) => file.getStatements());
  } catch {
    // A parser failure only means that handlers stay unresolved.
    return [];
  }
}

// `Entity` or `Entity\_Association` after a keyword such as `FOR CREATE`.
const OPERAND = String.raw`([\w/]+)(?:\s*\\\s*([\w/]+))?`;
const ELEMENT_TARGET = /\bFOR\s+([\w/]+)~([\w/]+)/gi;
const ACTION_TARGET = /\bFOR\s+ACTION\s+([\w/]+)~([\w/]+)/gi;
const FUNCTION_TARGET = /\bFOR\s+FUNCTION\s+([\w/]+)~([\w/]+)/gi;
const OPERATION_TARGET = new RegExp(String.raw`\bFOR\s+(CREATE|UPDATE|DELETE)\s+${OPERAND}`, "gi");
const READ_TARGET = new RegExp(String.raw`\bFOR\s+READ\s+${OPERAND}`, "i");
const LOCK_TARGET = /\bFOR\s+LOCK\s+([\w/]+)/i;

function toHandler(uri: string, className: string, method: Name, declaration: string): HandlerMethod {
  const handler: HandlerMethod = {
    uri,
    className,
    method,
    kind: "other",
    operations: [],
    targets: [],
    modifies: [],
  };
  // `FOR MODIFY IMPORTING ...`: the first two words name the kind, the rest names what is handled.
  const [, kind = "", rest = ""] =
    /^FOR\s+((?:\w+\s+ON\s+\w+|INSTANCE\s+\w+|GLOBAL\s+\w+|\w+))\b(.*)$/is.exec(declaration) ?? [];
  const elements = (targetKind: "determination" | "validation" | "action" | "function", pattern: RegExp) =>
    [...rest.matchAll(pattern)].map((target): HandlerTarget => ({
      kind: targetKind,
      entity: target[1] as string,
      name: target[2] as string,
    }));
  const operations = [...rest.matchAll(OPERATION_TARGET)].map((target): HandlerTarget => ({
    kind: (target[1] as string).toLowerCase() as "create" | "update" | "delete",
    entity: target[2] as string,
    name: target[3] ?? "",
  }));
  const guard = /^(INSTANCE|GLOBAL)\s+(FEATURES|AUTHORIZATION)$/i.exec(kind);
  if (/^DETERMINE\s+ON\s+(?:MODIFY|SAVE)$/i.test(kind)) {
    handler.kind = "determination";
    handler.targets = elements("determination", ELEMENT_TARGET);
  } else if (/^VALIDATE\s+ON\s+SAVE$/i.test(kind)) {
    handler.kind = "validation";
    handler.targets = elements("validation", ELEMENT_TARGET);
  } else if (guard) {
    handler.kind = guard[2]?.toUpperCase() === "FEATURES" ? "features" : "authorization";
    handler.scope = guard[1]?.toUpperCase() === "GLOBAL" ? "global" : "instance";
    assign(handler, "entity", /\bREQUEST\s+\w+\s+FOR\s+([\w/]+)/i.exec(rest)?.[1]);
  } else if (/^PRECHECK$/i.test(kind)) {
    handler.kind = "precheck";
    handler.targets = elements("action", ACTION_TARGET);
    handler.operations = operations.map((operation) => operation.kind);
    assign(handler, "entity", operations[0]?.entity ?? handler.targets[0]?.entity);
  } else if (/^NUMBERING$/i.test(kind)) {
    handler.kind = "numbering";
    assign(handler, "entity", operations[0]?.entity);
    assign(handler, "association", operations[0]?.name);
  } else if (/^LOCK$/i.test(kind)) {
    handler.kind = "lock";
    assign(handler, "entity", LOCK_TARGET.exec(rest)?.[1]);
  } else if (/^MODIFY$/i.test(kind)) {
    const actions = elements("action", ACTION_TARGET);
    handler.targets = [...actions, ...operations];
    handler.kind = actions.length > 0 ? "action" : operations.length > 0 ? "operation" : "other";
  } else if (/^READ$/i.test(kind)) {
    const read = READ_TARGET.exec(rest);
    handler.targets = elements("function", FUNCTION_TARGET);
    handler.kind = handler.targets.length > 0 ? "function" : read ? "read" : "other";
    assign(handler, "entity", read?.[1]);
    assign(handler, "association", read?.[2]);
  }
  return handler;
}

function assign(handler: HandlerMethod, key: "entity" | "association", value: string | undefined): void {
  if (value) {
    handler[key] = value;
  }
}

const ENTITY_PART = /\bENTITY\s+(?:IN\s+LOCAL\s+MODE\s+)?([\w/]+)/gi;
const EML_OPERATIONS = [
  ["create", /(?:^|\s)CREATE\s+(?:FIELDS|SET|FROM|AUTO)\b/i],
  ["update", /(?:^|\s)UPDATE\s+(?:FIELDS|SET|FROM)\b/i],
  ["delete", /(?:^|\s)DELETE\s+FROM\b/i],
] as const;

/** Splits an EML MODIFY statement into its `ENTITY ...` parts. */
function toModifies(text: string, range: Range): EmlModify[] {
  const root = /^MODIFY\s+ENTITIES\s+OF\s+([\w/]+)/i.exec(text)?.[1];
  const parts = [...text.matchAll(ENTITY_PART)];
  const describe = (entity: string | undefined, body: string): EmlModify => ({
    range,
    ...(root ? { root } : {}),
    ...(entity ? { entity } : {}),
    operations: EML_OPERATIONS.filter(([, pattern]) => pattern.test(body)).map(([operation]) => operation),
    fields: [...body.matchAll(/\bUPDATE\s+FIELDS\s*\(([^)]*)\)/gi)].flatMap((fields) =>
      (fields[1] as string).split(/\s+/).filter(Boolean),
    ),
    actions: [...body.matchAll(/\bEXECUTE\s+([\w/]+)/gi)].map((action) => action[1] as string),
  });
  return parts.length === 0
    ? [describe(undefined, text)]
    : parts.map((part, index) =>
        describe(part[1], text.slice(part.index + part[0].length, parts[index + 1]?.index)),
      );
}

interface AbaplintPosition {
  getRow(): number;
  getCol(): number;
}

function toRange(start: AbaplintPosition, end: AbaplintPosition): Range {
  return {
    start: { line: start.getRow() - 1, character: start.getCol() - 1 },
    end: { line: end.getRow() - 1, character: end.getCol() - 1 },
  };
}
