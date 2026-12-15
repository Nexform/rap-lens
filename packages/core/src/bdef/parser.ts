import type { Range } from "../text";
import type {
  BdefDocument,
  Element,
  Entity,
  ExecutionRef,
  FeatureControl,
  Group,
  ImplementationType,
  Name,
  ParseIssue,
  SaveOption,
  SideEffect,
  SideEffectItem,
  Triggers,
  Use,
} from "./ast";
import { lex, type Token } from "./lexer";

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
    entities: [],
    comments,
    issues,
  };
  for (const statement of readStatements(tokens, issues)) {
    if (startsEntity(statement.head, 0)) {
      const entity = parseEntity(statement, issues);
      if (entity) {
        document.entities.push(entity);
      }
    } else if (document.entities.length === 0) {
      applyHeader(statement, document);
    }
  }
  return document;
}

interface Statement {
  head: Token[];
  block?: Statement[];
  range: Range;
}

// `extension` comes first: `extension using interface ...` is an extension, not an interface BDEF.
const IMPLEMENTATION_TYPES: readonly ImplementationType[] = [
  "extension",
  "managed",
  "unmanaged",
  "abstract",
  "projection",
  "interface",
];
const MODIFIERS = new Set(["internal", "static", "factory", "repeatable", "default"]);
const DEPENDENTS = ["lock", "etag", "authorization"] as const;

const lower = (token: Token | undefined): string => (token?.kind === "word" ? token.text.toLowerCase() : "");
const isPunct = (token: Token | undefined, char: string): boolean =>
  token?.kind === "punct" && token.text === char;
const toName = (token: Token): Name => ({ text: token.text, range: token.range });
const startsEntity = (tokens: Token[], at: number): boolean =>
  lower(tokens[at]) === "define" && lower(tokens[at + 1]) === "behavior" && lower(tokens[at + 2]) === "for";

function readStatements(tokens: Token[], issues: ParseIssue[]): Statement[] {
  let index = 0;

  const readBlock = (nested: boolean): Statement[] => {
    const statements: Statement[] = [];
    while (index < tokens.length) {
      const token = tokens[index] as Token;
      if (isPunct(token, "}")) {
        if (nested) {
          break;
        }
        issues.push({ message: "Unexpected '}'", range: token.range });
        index++;
      } else if (nested && startsEntity(tokens, index)) {
        issues.push({ message: "Missing '}' before 'define behavior'", range: token.range });
        break;
      } else if (isPunct(token, ";")) {
        index++;
      } else {
        statements.push(readStatement());
      }
    }
    return statements;
  };

  const readStatement = (): Statement => {
    const first = tokens[index] as Token;
    const head: Token[] = [];
    let block: Statement[] | undefined;
    let last = first;
    while (index < tokens.length) {
      const token = tokens[index] as Token;
      if (isPunct(token, ";")) {
        last = token;
        index++;
        break;
      }
      if (isPunct(token, "}") || (head.length > 0 && startsEntity(tokens, index))) {
        issues.push({ message: "Missing ';'", range: last.range });
        break;
      }
      if (isPunct(token, "{")) {
        index++;
        block = readBlock(true);
        const closing = tokens[index];
        if (closing && isPunct(closing, "}")) {
          index++;
        } else {
          issues.push({ message: "Missing '}'", range: token.range });
        }
        if (isPunct(tokens[index], ";")) {
          index++;
        }
        last = tokens[index - 1] ?? last;
        break;
      }
      head.push(token);
      last = token;
      index++;
    }
    return { head, ...(block ? { block } : {}), range: { start: first.range.start, end: last.range.end } };
  };

  return readBlock(false);
}

/** Walks the head tokens of one statement. */
class Cursor {
  private index = 0;

  constructor(private readonly tokens: Token[]) {}

  peek(offset = 0): Token | undefined {
    return this.tokens[this.index + offset];
  }

  next(): Token | undefined {
    return this.tokens[this.index++];
  }

  rest(): Token[] {
    return this.tokens.slice(this.index);
  }

  /** Consumes the given keywords if they follow in this order. */
  accept(...words: string[]): boolean {
    if (!words.every((word, offset) => lower(this.peek(offset)) === word)) {
      return false;
    }
    this.index += words.length;
    return true;
  }

  word(): Name | undefined {
    const token = this.peek();
    if (token?.kind !== "word") {
      return undefined;
    }
    this.index++;
    return toName(token);
  }

  /** Reads `( key : value, flag )` if it follows; keys and values come back in lower case. */
  attributes(): Map<string, string> {
    const result = new Map<string, string>();
    if (!isPunct(this.peek(), "(")) {
      return result;
    }
    this.index++;
    let key: string[] = [];
    let value: string[] = [];
    let inValue = false;
    const flush = (): void => {
      if (key.length > 0) {
        result.set(key.join(" "), value.join(" "));
      }
      key = [];
      value = [];
      inValue = false;
    };
    for (let token = this.next(); token && !isPunct(token, ")"); token = this.next()) {
      if (isPunct(token, ",")) {
        flush();
      } else if (isPunct(token, ":")) {
        inValue = true;
      } else {
        (inValue ? value : key).push(token.text.toLowerCase());
      }
    }
    flush();
    return result;
  }
}

/** Consumes `internal`, `static` and the other words that can precede an element keyword. */
function readModifiers(cursor: Cursor): Set<string> {
  const modifiers = new Set<string>();
  while (MODIFIERS.has(lower(cursor.peek()))) {
    modifiers.add(lower(cursor.next()));
  }
  return modifiers;
}

const USE_TARGETS = ["create", "update", "delete", "action", "function", "association", "event"] as const;

/** Reads what follows `use`: `create ( augment )`, `action accept as approve`, `association _Item { create; }`. */
function parseUse(cursor: Cursor, block: Statement[], base: Pick<Use, "range" | "group">): Use[] | undefined {
  const keyword = cursor.peek();
  const target = USE_TARGETS.find((candidate) => lower(keyword) === candidate);
  if (!keyword || !target) {
    return undefined;
  }
  cursor.next();
  const standard = target === "create" || target === "update" || target === "delete";
  const name = standard ? toName(keyword) : cursor.word();
  if (!name) {
    return undefined;
  }
  // The attributes of a create by association are on the `create` inside the block.
  const create = block.map((inner) => new Cursor(inner.head)).find((inside) => inside.accept("create"));
  const attributes =
    target === "association" ? (create?.attributes() ?? new Map<string, string>()) : cursor.attributes();
  const alias = cursor.accept("as") ? cursor.word() : undefined;
  return [
    {
      kind: "use",
      target,
      name,
      ...(alias ? { alias } : {}),
      augment: attributes.has("augment"),
      precheck: attributes.has("precheck"),
      create: create !== undefined,
      ...base,
    },
  ];
}

/** Reads `{ default function GetDefaultsFor...; }` behind an operation or action. */
function defaultFunctionOf(block: Statement[] | undefined): { defaultFunction?: Name } {
  for (const inner of block ?? []) {
    const cursor = new Cursor(inner.head);
    const name = cursor.accept("default", "function") ? cursor.word() : undefined;
    if (name) {
      return { defaultFunction: name };
    }
  }
  return {};
}

function featuresOf(attributes: Map<string, string>): { features?: FeatureControl } {
  const value = attributes.get("features");
  return value === "instance" || value === "global" ? { features: value } : {};
}

function applyHeader(statement: Statement, document: BdefDocument): void {
  const words = statement.head.map(lower);
  if (document.implementationType === "unknown") {
    document.implementationType = IMPLEMENTATION_TYPES.find((type) => words.includes(type)) ?? "unknown";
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
  }
  // `with draft;`, and `use draft;` in a projection.
  if ((words[0] === "with" || words[0] === "use") && words.at(-1) === "draft") {
    document.draft = true;
    document.collaborativeDraft = words.includes("collaborative");
  }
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
    authorizationMaster: [],
    characteristics: [],
    elements: [],
    range: statement.range,
  };
  const note = (text: string, value?: Name): void => {
    entity.characteristics.push(value ? `${text} ${value.text}` : text);
  };
  while (cursor.peek()) {
    const dependent = DEPENDENTS.find((word) => cursor.accept(word, "dependent"));
    if (dependent) {
      // The association follows `by`; old releases list key fields in parentheses instead.
      const association = cursor.accept("by") ? cursor.word() : undefined;
      note(association ? `${dependent} dependent by` : `${dependent} dependent`, association);
      continue;
    }
    if (cursor.accept("alias")) {
      assign(entity, "alias", cursor.word());
    } else if (cursor.accept("implementation", "in", "class")) {
      assign(entity, "implementationClass", cursor.word());
    } else if (cursor.accept("persistent", "table")) {
      assign(entity, "persistentTable", cursor.word());
      note("persistent table", entity.persistentTable);
    } else if (cursor.accept("draft", "table")) {
      assign(entity, "draftTable", cursor.word());
      note("draft table", entity.draftTable);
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

function assign<K extends "alias" | "implementationClass" | "persistentTable" | "draftTable">(
  entity: Entity,
  key: K,
  value: Name | undefined,
): void {
  if (value) {
    entity[key] = value;
  }
}

function parseElement(statement: Statement, group: Group | undefined): Element[] {
  const cursor = new Cursor(statement.head);
  const base = { range: statement.range, ...(group ? { group } : {}) };
  const block = statement.block ?? [];
  const unknown = (): Element[] => [
    { kind: "unknown", keyword: statement.head[0]?.text.toLowerCase() ?? "", ...base },
  ];

  const modifiers = readModifiers(cursor);
  if (cursor.accept("group")) {
    const name = cursor.word();
    const implementationClass = cursor.accept("implementation", "in", "class") ? cursor.word() : undefined;
    const inner: Group | undefined = name
      ? { name, ...(implementationClass ? { implementationClass } : {}) }
      : group;
    return block.flatMap((statementInGroup) => parseElement(statementInGroup, inner));
  }
  if (cursor.accept("draft", "determine", "action")) {
    cursor.attributes();
    const name = cursor.word();
    return name ? [{ kind: "prepare", name, executes: parseExecutes(block), ...base }] : unknown();
  }
  if (cursor.accept("draft", "action")) {
    const attributes = cursor.attributes();
    const name = cursor.word();
    const rest = cursor.rest().map(lower);
    return name
      ? [
          {
            kind: "draftAction",
            name,
            optimized: rest.includes("optimized"),
            additionalImplementation: rest.includes("additional"),
            ...featuresOf(attributes),
            ...base,
          },
        ]
      : unknown();
  }
  if (cursor.accept("determine", "action")) {
    cursor.attributes();
    const name = cursor.word();
    return name
      ? [
          {
            kind: "determineAction",
            name,
            internal: modifiers.has("internal"),
            executes: parseExecutes(block),
            ...base,
          },
        ]
      : unknown();
  }
  if (cursor.accept("determination")) {
    const name = cursor.word();
    cursor.accept("on");
    const timing = lower(cursor.next()) === "save" ? "save" : "modify";
    return name
      ? [{ kind: "determination", name, timing, triggers: parseTriggers(block), ...base }]
      : unknown();
  }
  if (cursor.accept("validation")) {
    const name = cursor.word();
    return name ? [{ kind: "validation", name, triggers: parseTriggers(block), ...base }] : unknown();
  }
  if (cursor.accept("side", "effects")) {
    return [{ kind: "sideEffects", effects: block.flatMap(parseSideEffect), ...base }];
  }
  if (cursor.accept("field")) {
    const attributes = cursor.attributes();
    const fields = cursor
      .rest()
      .filter((token) => token.kind === "word")
      .map(toName);
    return [
      {
        kind: "field",
        attributes: [...attributes].map(([key, value]) => (value ? `${key}: ${value}` : key)),
        ...featuresOf(attributes),
        fields,
        ...base,
      },
    ];
  }
  if (cursor.accept("use")) {
    return parseUse(cursor, block, base) ?? unknown();
  }
  const managed = cursor.accept("managed", "event");
  if (managed || cursor.accept("event")) {
    const name = cursor.word();
    const parameter = cursor.accept("parameter") ? cursor.word() : undefined;
    return name
      ? [{ kind: "event", name, managed, ...(parameter ? { parameter } : {}), ...base }]
      : unknown();
  }
  if (cursor.accept("association")) {
    const name = cursor.word();
    // `[internal] create [( features : instance )];` inside the block.
    const create = block
      .map((inner) => {
        const inside = new Cursor(inner.head);
        const internal = readModifiers(inside).has("internal");
        return inside.accept("create")
          ? { internal, ...featuresOf(inside.attributes()), ...defaultFunctionOf(inner.block) }
          : undefined;
      })
      .find((candidate) => candidate !== undefined);
    return name
      ? [
          {
            kind: "association",
            name,
            create: create !== undefined,
            internal: create?.internal ?? false,
            ...(create?.features ? { features: create.features } : {}),
            ...(create?.defaultFunction ? { defaultFunction: create.defaultFunction } : {}),
            withDraft: block.some(
              (inner) => lower(inner.head[0]) === "with" && lower(inner.head[1]) === "draft",
            ),
            ...base,
          },
        ]
      : unknown();
  }

  const keyword = cursor.peek();
  const word = lower(keyword);
  if (keyword && (word === "create" || word === "update" || word === "delete")) {
    cursor.next();
    const attributes = cursor.attributes();
    return [
      {
        kind: "operation",
        operation: word,
        name: toName(keyword),
        internal: modifiers.has("internal"),
        ...featuresOf(attributes),
        precheck: attributes.has("precheck"),
        ...defaultFunctionOf(block),
        ...base,
      },
    ];
  }
  if (word === "action" || word === "function") {
    cursor.next();
    const attributes = cursor.attributes();
    const name = cursor.word();
    const rest = cursor.rest();
    const parameterAt = rest.findIndex((token) => lower(token) === "parameter");
    const parameter = parameterAt >= 0 ? rest[parameterAt + 1] : undefined;
    const resultAt = rest.findIndex((token) => lower(token) === "result");
    return name
      ? [
          {
            kind: "action",
            flavor: word,
            name,
            internal: modifiers.has("internal"),
            static: modifiers.has("static"),
            factory: modifiers.has("factory"),
            repeatable: modifiers.has("repeatable"),
            default: modifiers.has("default"),
            ...featuresOf(attributes),
            precheck: attributes.has("precheck"),
            ...(parameter?.kind === "word" ? { parameter: toName(parameter) } : {}),
            ...(resultAt >= 0
              ? {
                  result: rest
                    .slice(resultAt + 1)
                    .map((token) => token.text)
                    .join(" "),
                }
              : {}),
            ...defaultFunctionOf(block),
            ...base,
          },
        ]
      : unknown();
  }
  return unknown();
}

function parseTriggers(block: Statement[]): Triggers {
  const triggers: Triggers = { create: false, update: false, delete: false, fields: [] };
  for (const statement of block) {
    const keyword = lower(statement.head[0]);
    if (keyword === "create" || keyword === "update" || keyword === "delete") {
      triggers[keyword] = true;
    } else if (keyword === "field") {
      triggers.fields.push(
        ...statement.head
          .slice(1)
          .filter((token) => token.kind === "word")
          .map(toName),
      );
    }
  }
  return triggers;
}

function parseExecutes(block: Statement[]): ExecutionRef[] {
  const refs: ExecutionRef[] = [];
  for (const statement of block) {
    const cursor = new Cursor(statement.head);
    const kind = lower(cursor.next());
    const always = cursor.attributes().has("always");
    const first = cursor.word();
    if ((kind !== "validation" && kind !== "determination") || !first) {
      continue;
    }
    // `Child ~ name` addresses an element of a child entity.
    const second = isPunct(cursor.next(), "~") ? cursor.word() : undefined;
    refs.push({ kind, ...(second ? { entity: first.text } : {}), name: second ?? first, always });
  }
  return refs;
}

function parseSideEffect(statement: Statement): SideEffect[] {
  const affectsAt = statement.head.findIndex((token) => lower(token) === "affects");
  if (affectsAt < 0) {
    return [];
  }
  let left = statement.head.slice(0, affectsAt);
  let determineAction: Name | undefined;
  const actionToken = left[2];
  if (lower(left[0]) === "determine" && lower(left[1]) === "action" && actionToken?.kind === "word") {
    determineAction = toName(actionToken);
    const onAt = left.findIndex((token) => lower(token) === "on");
    left = onAt >= 0 ? left.slice(onAt + 1) : [];
  }
  return [
    {
      sources: parseItems(left),
      ...(determineAction ? { determineAction } : {}),
      targets: parseItems(statement.head.slice(affectsAt + 1)),
      range: statement.range,
    },
  ];
}

/** Splits `field A, entity _B, messages` into items; commas inside parentheses do not split. */
function parseItems(tokens: Token[]): SideEffectItem[] {
  const items: SideEffectItem[] = [];
  let current: Token[] = [];
  let depth = 0;
  const flush = (): void => {
    const [kind, ...rest] = current;
    if (kind) {
      const name = rest.map((token) => token.text).join(" ");
      items.push({ kind: kind.text.toLowerCase(), ...(name ? { name } : {}) });
    }
    current = [];
  };
  for (const token of tokens) {
    if (isPunct(token, ",") && depth === 0) {
      flush();
      continue;
    }
    depth += isPunct(token, "(") ? 1 : isPunct(token, ")") ? -1 : 0;
    current.push(token);
  }
  flush();
  return items;
}
