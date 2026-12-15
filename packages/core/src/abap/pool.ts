import { ABAPObject, Comment, MemoryFile, Registry } from "@abaplint/core";
import type { Name } from "../bdef/ast";
import type { SourceFile } from "../source";
import type { Range } from "../text";

export type HandlerKind =
  | "determination"
  | "validation"
  | "action"
  | "function"
  | "features"
  | "authorization"
  | "precheck"
  | "other";

/** `FOR <entity>~<name>` in a handler method declaration. */
export interface HandlerTarget {
  kind: "determination" | "validation" | "action" | "function";
  entity: string;
  name: string;
}

/** An EML MODIFY statement inside a handler method. */
export interface EmlModify {
  range: Range;
  /** Entity named by `ENTITY <name>`; undefined for the short form. */
  entity?: string;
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
  /** Entity of a feature control, authorization or precheck handler. */
  entity?: string;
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
}

export interface BehaviorPool {
  /** Local classes that inherit from the RAP handler or saver class, in lower case. */
  behaviorClasses: string[];
  handlers: HandlerMethod[];
  saverMethods: SaverMethod[];
}

// abaplint picks the parser by file name; this one marks the text as local class implementations.
const FILE_NAME = "rap_lens_pool.clas.locals_imp.abap";
const CLASS_DEFINITION =
  /^CLASS\s+([\w/]+)\s+DEFINITION\b(?!\s+(?:DEFERRED|LOCAL\s+FRIENDS)\b)(?:.*?\bINHERITING\s+FROM\s+([\w/]+))?/is;
const CLASS_IMPLEMENTATION = /^CLASS\s+([\w/]+)\s+IMPLEMENTATION\b/i;
const METHODS = /^(?:CLASS-)?METHODS\s+([\w/]+)\s+(.*)$/is;
const METHOD = /^METHOD\s+([\w/~]+)\s*\./i;
const EML_MODIFY = /^MODIFY\s+(?:ENTITIES|ENTITY)\b/i;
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
  const handlers: HandlerMethod[] = [];
  const saverMethods: SaverMethod[] = [];
  const byKey = new Map<string, HandlerMethod>();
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
      if (/^FOR\b/i.test(declaration)) {
        const handler = toHandler(source.uri, definitionOf, method, declaration);
        handlers.push(handler);
        byKey.set(`${definitionOf}~${method.text.toLowerCase()}`, handler);
      } else if (/^REDEFINITION\b/i.test(declaration)) {
        saverMethods.push({ uri: source.uri, className: definitionOf, method });
      }
    } else if ((match = METHOD.exec(text))) {
      current = byKey.get(`${implementationOf}~${(match[1] as string).toLowerCase()}`);
      if (current) {
        current.implementation = range;
      }
    } else if (/^ENDMETHOD\b/i.test(text)) {
      current = undefined;
    } else if (current && EML_MODIFY.test(text)) {
      const entity = /\bENTITY\s+([\w/]+)\s+(?:UPDATE|CREATE|DELETE|EXECUTE)\b/i.exec(text)?.[1];
      current.modifies.push({
        range,
        ...(entity ? { entity } : {}),
        fields: [...text.matchAll(/\bUPDATE\s+(?:SET\s+)?FIELDS\s*\(([^)]*)\)/gi)].flatMap((fields) =>
          (fields[1] as string).split(/\s+/).filter(Boolean),
        ),
        actions: [...text.matchAll(/\bEXECUTE\s+(\w+)/gi)].map((action) => action[1] as string),
      });
    }
  }
  return {
    behaviorClasses: [...superClasses.keys()].filter(
      (name) => inherits(name, HANDLER_CLASS) || inherits(name, SAVER_CLASS),
    ),
    handlers: handlers.filter((handler) => inherits(handler.className, HANDLER_CLASS)),
    saverMethods: saverMethods.filter((saver) => inherits(saver.className, SAVER_CLASS)),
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
  const targets = (kind: HandlerTarget["kind"], pattern: RegExp): HandlerTarget[] =>
    [...declaration.matchAll(pattern)].map((target) => ({
      kind,
      entity: target[1] as string,
      name: target[2] as string,
    }));
  const guard = /^FOR\s+(INSTANCE|GLOBAL)\s+(FEATURES|AUTHORIZATION)\b/i.exec(declaration);
  if (/^FOR\s+DETERMINE\s+ON\s+(?:MODIFY|SAVE)\b/i.test(declaration)) {
    handler.kind = "determination";
    handler.targets = targets("determination", /\bFOR\s+([\w/]+)~([\w/]+)/gi);
  } else if (/^FOR\s+VALIDATE\s+ON\s+SAVE\b/i.test(declaration)) {
    handler.kind = "validation";
    handler.targets = targets("validation", /\bFOR\s+([\w/]+)~([\w/]+)/gi);
  } else if (guard) {
    handler.kind = guard[2]?.toUpperCase() === "FEATURES" ? "features" : "authorization";
    handler.scope = guard[1]?.toUpperCase() === "GLOBAL" ? "global" : "instance";
    assignEntity(handler, /\bREQUEST\s+\w+\s+FOR\s+([\w/]+)/i.exec(declaration)?.[1]);
  } else if (/^FOR\s+PRECHECK\b/i.test(declaration)) {
    handler.kind = "precheck";
    handler.targets = targets("action", /\bFOR\s+ACTION\s+([\w/]+)~([\w/]+)/gi);
    const operations = [...declaration.matchAll(/\bFOR\s+(CREATE|UPDATE|DELETE)\s+([\w/]+)/gi)];
    handler.operations = operations.map((operation) => (operation[1] as string).toLowerCase());
    assignEntity(handler, operations[0]?.[2] ?? handler.targets[0]?.entity);
  } else if (/^FOR\s+MODIFY\b/i.test(declaration)) {
    handler.targets = targets("action", /\bFOR\s+ACTION\s+([\w/]+)~([\w/]+)/gi);
    handler.kind = handler.targets.length > 0 ? "action" : "other";
  } else if (/^FOR\s+READ\b/i.test(declaration)) {
    handler.targets = targets("function", /\bFOR\s+FUNCTION\s+([\w/]+)~([\w/]+)/gi);
    handler.kind = handler.targets.length > 0 ? "function" : "other";
  }
  return handler;
}

function assignEntity(handler: HandlerMethod, entity: string | undefined): void {
  if (entity) {
    handler.entity = entity;
  }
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
