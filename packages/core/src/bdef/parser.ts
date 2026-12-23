import type {
  BdefDocument,
  Entity,
  Extension,
  ImplementationType,
  Name,
  ParseIssue,
  SaveOption,
} from "./ast";
import { parseElement } from "./elements";
import { lex, type Token } from "./lexer";
import { Cursor, lower, readStatements, startsEntity, toName, type Statement } from "./statements";

// `extension` comes first: `extension using interface ...` is an extension, not an interface BDEF.
const IMPLEMENTATION_TYPES: readonly ImplementationType[] = [
  "extension",
  "managed",
  "unmanaged",
  "abstract",
  "projection",
  "interface",
];
const DEPENDENTS = ["lock", "etag", "authorization"] as const;

/**
 * Tolerant BDEF parser. A BDEF under edit is broken most of the time, so the
 * parser never throws: it reads generic statements (`head ;` or `head { ... }`),
 * recovers at `;`, `}` and `define behavior for`, and keeps what it understood.
 */
export function parseBdef(source: string): BdefDocument {
  const { tokens, comments } = lex(source);
  const issues: ParseIssue[] = [];
  const document: BdefDocument = {
    implementationType: "unknown",
    strict: false,
    draft: false,
    collaborativeDraft: false,
    hierarchy: false,
    entities: [],
    comments,
    issues,
  };
  for (const statement of readStatements(tokens, issues)) {
    const entity = startsEntity(statement.head, 0)
      ? parseEntity(statement, issues)
      : parseScalarEntity(statement);
    if (entity) {
      document.entities.push(entity);
    } else if (document.entities.length === 0) {
      applyHeader(statement, document);
    }
  }
  return document;
}

function applyHeader(statement: Statement, document: BdefDocument): void {
  const words = statement.head.map(lower);
  if (document.implementationType === "unknown") {
    document.implementationType = IMPLEMENTATION_TYPES.find((type) => words.includes(type)) ?? "unknown";
    if (document.implementationType === "extension") {
      document.extension = extensionOf(statement);
    }
  }
  const classAt = words.findIndex(
    (word, at) => word === "implementation" && words[at + 1] === "in" && words[at + 2] === "class",
  );
  const classToken = statement.head[classAt + 3];
  if (classAt >= 0 && classToken?.kind === "word") {
    document.implementationClass = toName(classToken);
  }
  const saveOption = saveOptionAt(words, words.indexOf("with"));
  if (saveOption) {
    document.saveOption = saveOption;
  }
  if (words[0] === "strict") {
    document.strict = true;
    const mode = Number(statement.head.find((token) => /^\d+$/.test(token.text))?.text);
    if (Number.isInteger(mode)) {
      document.strictMode = mode;
    }
  }
  // `with draft;`, and `use draft;` in a projection.
  if ((words[0] === "with" || words[0] === "use") && words.at(-1) === "draft") {
    document.draft = true;
    document.collaborativeDraft = words.includes("collaborative");
  }
  if (words[0] === "with" && words[1] === "hierarchy") {
    document.hierarchy = true;
  }
}

/** Reads `extension using interface <name>`, `extension for projection` and `extension for abstract`. */
function extensionOf({ head }: Statement): Extension {
  const cursor = new Cursor(head);
  cursor.accept("extension");
  if (cursor.accept("for", "projection")) {
    return { of: "projection" };
  }
  if (cursor.accept("for", "abstract")) {
    return { of: "abstract" };
  }
  const name = cursor.accept("using", "interface") ? cursor.word() : undefined;
  return name ? { interface: name } : {};
}

/** Reads `with additional save` or `with unmanaged save` at the given word. */
function saveOptionAt(words: string[], at: number): SaveOption | undefined {
  const option = words[at + 1];
  return words[at] === "with" &&
    words[at + 2] === "save" &&
    (option === "additional" || option === "unmanaged")
    ? option
    : undefined;
}

function parseEntity(statement: Statement, issues: ParseIssue[]): Entity | undefined {
  const cursor = new Cursor(statement.head.slice(3));
  const name = cursor.word();
  if (!name) {
    issues.push({ message: "Missing entity name", range: statement.range });
    return undefined;
  }
  const entity: Entity = {
    name,
    extends: lower(statement.head[0]) === "extend",
    authorizationMaster: [],
    characteristics: [],
    elements: [],
    range: statement.range,
  };
  // Set at each word of the header: where the characteristic that is being read begins.
  let first: Token | undefined;
  const note = (text: string, value?: Name, type?: "TABL" | "DDLS"): void => {
    const start = first?.range.start ?? name.range.start;
    entity.characteristics.push({
      text: value ? `${text} ${value.text}` : text,
      range: value?.range ?? { start, end: cursor.previous()?.range.end ?? start },
      ...(value && type ? { object: { type, name: value.text } } : {}),
    });
  };
  while ((first = cursor.peek())) {
    const dependent = DEPENDENTS.find((word) => cursor.accept(word, "dependent"));
    if (dependent) {
      // The association follows `by`; old releases list key fields in parentheses instead.
      const association = cursor.accept("by") ? cursor.word() : undefined;
      note(association ? `${dependent} dependent by` : `${dependent} dependent`, association);
      continue;
    }
    if (cursor.accept("alias")) {
      assign(entity, "alias", cursor.word());
    } else if (cursor.accept("using")) {
      // A new entity of an extension: the view that stands for it in the interface.
      note("interface view", cursor.word(), "DDLS");
    } else if (cursor.accept("implementation", "in", "class")) {
      assign(entity, "implementationClass", cursor.word());
    } else if (cursor.accept("persistent", "table")) {
      assign(entity, "persistentTable", cursor.word());
      note("persistent table", entity.persistentTable, "TABL");
    } else if (cursor.accept("draft", "table")) {
      assign(entity, "draftTable", cursor.word());
      note("draft table", entity.draftTable, "TABL");
    } else if (cursor.accept("authorization", "master")) {
      entity.authorizationMaster = [...cursor.attributes().keys()];
      note(`authorization master (${entity.authorizationMaster.join(", ")})`);
    } else if (cursor.accept("lock", "master")) {
      note("lock master");
    } else if (cursor.accept("use", "etag")) {
      note("use etag");
    } else if (cursor.accept("total", "etag")) {
      note("total etag", cursor.word());
    } else if (cursor.accept("etag", "master")) {
      note("etag master", cursor.word());
    } else if (cursor.accept("with", "control")) {
      note("with control");
    } else if (cursor.accept("with", "additional", "save")) {
      entity.saveOption = "additional";
    } else if (cursor.accept("with", "unmanaged", "save")) {
      entity.saveOption = "unmanaged";
    } else if (cursor.accept("early", "numbering")) {
      entity.numbering = "early";
    } else if (cursor.accept("late", "numbering")) {
      entity.numbering = "late";
    } else {
      cursor.next();
    }
  }
  entity.elements = (statement.block ?? []).flatMap((inner) => parseElement(inner, undefined));
  return entity;
}

/** `scalar entity <name> field <field>;`: a node of a deep structure in an abstract BDEF that is a single value. */
function parseScalarEntity({ head, range }: Statement): Entity | undefined {
  const cursor = new Cursor(head);
  const name = cursor.accept("scalar", "entity") ? cursor.word() : undefined;
  const field = cursor.accept("field") ? cursor.word() : undefined;
  return (
    name && {
      name,
      extends: false,
      authorizationMaster: [],
      characteristics: field ? [{ text: `scalar field ${field.text}`, range: field.range }] : [],
      elements: [],
      range,
    }
  );
}

function assign(
  entity: Entity,
  key: "alias" | "implementationClass" | "persistentTable" | "draftTable",
  value: Name | undefined,
): void {
  if (value) {
    entity[key] = value;
  }
}
