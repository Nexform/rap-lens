import type { Range } from "../text";
import type {
  Element,
  ExecutionRef,
  FeatureControl,
  Group,
  Name,
  SideEffect,
  SideEffectItem,
  Triggers,
} from "./ast";
import type { Token } from "./lexer";
import { Cursor, isPunct, lower, toName, type Statement } from "./statements";

/** One statement of an entity body, prepared for the element parsers. */
interface Context {
  /** Stands behind the modifiers of the statement. */
  cursor: Cursor;
  /** `internal`, `static` and the other words that can precede an element keyword. */
  modifiers: Set<string>;
  block: Statement[];
  /** What every element carries: its range, the group around it, and whether it extends another. */
  base: { range: Range; group?: Group; extend?: true };
}

/**
 * Reads one kind of statement. Returns undefined if the statement is of
 * another kind; the cursor is then where it was. A statement of its kind that
 * it cannot read, for example one without a name, yields `UNREADABLE` and is
 * kept as an `unknown` element, so nothing of the source is dropped silently.
 */
type ElementParser = (context: Context) => Element[] | undefined;

const UNREADABLE: Element[] = [];
const MODIFIERS = new Set(["internal", "static", "factory", "repeatable", "default", "extend"]);
const USE_TARGETS = ["create", "update", "delete", "action", "function", "association", "event"] as const;

/** Tried in this order: `draft determine action` before `draft action`, both before `determine action`. */
const PARSERS: readonly ElementParser[] = [
  prepare,
  draftAction,
  determineAction,
  determination,
  validation,
  sideEffects,
  field,
  use,
  event,
  association,
  operation,
  action,
];

/** Reads one statement of an entity body. A group yields the elements inside it. */
export function parseElement(statement: Statement, group: Group | undefined): Element[] {
  const cursor = new Cursor(statement.head);
  const modifiers = readModifiers(cursor);
  const block = statement.block ?? [];
  const base: Context["base"] = {
    range: statement.range,
    ...(group ? { group } : {}),
    ...(modifiers.has("extend") ? { extend: true } : {}),
  };
  if (cursor.accept("group")) {
    const name = cursor.word();
    const implementationClass = cursor.accept("implementation", "in", "class") ? cursor.word() : undefined;
    const inner: Group | undefined = name
      ? { name, ...(implementationClass ? { implementationClass } : {}) }
      : group;
    return block.flatMap((statementInGroup) => parseElement(statementInGroup, inner));
  }
  // What is left of a statement the parser does not model, such as `mapping for`, or could not read.
  const unknown: Element = { kind: "unknown", keyword: statement.head[0]?.text.toLowerCase() ?? "", ...base };
  const context: Context = { cursor, modifiers, block, base };
  for (const parser of PARSERS) {
    const elements = parser(context);
    if (elements) {
      return elements.length > 0 ? elements : [unknown];
    }
  }
  return [unknown];
}

function prepare({ cursor, block, base }: Context): Element[] | undefined {
  if (!cursor.accept("draft", "determine", "action")) {
    return undefined;
  }
  cursor.attributes();
  const name = cursor.word();
  return name ? [{ kind: "prepare", name, executes: parseExecutes(block), ...base }] : UNREADABLE;
}

function draftAction({ cursor, base }: Context): Element[] | undefined {
  if (!cursor.accept("draft", "action")) {
    return undefined;
  }
  const attributes = cursor.attributes();
  const name = cursor.word();
  const rest = cursor.rest().map(lower);
  if (!name) {
    return UNREADABLE;
  }
  return [
    {
      kind: "draftAction",
      name,
      optimized: rest.includes("optimized"),
      additionalImplementation: rest.includes("additional"),
      ...featuresOnly(attributes),
      ...base,
    },
  ];
}

function determineAction({ cursor, modifiers, block, base }: Context): Element[] | undefined {
  if (!cursor.accept("determine", "action")) {
    return undefined;
  }
  const { authorization } = controlOf(cursor.attributes());
  const name = cursor.word();
  if (!name) {
    return UNREADABLE;
  }
  return [
    {
      kind: "determineAction",
      name,
      internal: modifiers.has("internal"),
      ...(authorization ? { authorization } : {}),
      executes: parseExecutes(block),
      ...base,
    },
  ];
}

function determination({ cursor, block, base }: Context): Element[] | undefined {
  if (!cursor.accept("determination")) {
    return undefined;
  }
  const name = cursor.word();
  cursor.accept("on");
  const timing = lower(cursor.next()) === "save" ? "save" : "modify";
  return name
    ? [{ kind: "determination", name, timing, triggers: parseTriggers(block), ...base }]
    : UNREADABLE;
}

function validation({ cursor, block, base }: Context): Element[] | undefined {
  if (!cursor.accept("validation")) {
    return undefined;
  }
  const name = cursor.word();
  return name ? [{ kind: "validation", name, triggers: parseTriggers(block), ...base }] : UNREADABLE;
}

function sideEffects({ cursor, block, base }: Context): Element[] | undefined {
  if (!cursor.accept("side", "effects")) {
    return undefined;
  }
  return [{ kind: "sideEffects", effects: block.flatMap(parseSideEffect), ...base }];
}

function field({ cursor, base }: Context): Element[] | undefined {
  if (!cursor.accept("field")) {
    return undefined;
  }
  const attributes = cursor.attributes();
  const fields = cursor
    .rest()
    .filter((token) => token.kind === "word")
    .map(toName);
  return [
    {
      kind: "field",
      attributes: asWritten(attributes),
      ...featuresOnly(attributes),
      fields,
      ...base,
    },
  ];
}

/** `use create ( augment )`, `use action accept as approve`, `use association _Item { create; }`. */
function use({ cursor, block, base }: Context): Element[] | undefined {
  if (!cursor.accept("use")) {
    return undefined;
  }
  const keyword = cursor.peek();
  const target = USE_TARGETS.find((candidate) => lower(keyword) === candidate);
  if (!keyword || !target) {
    return UNREADABLE;
  }
  cursor.next();
  const standard = target === "create" || target === "update" || target === "delete";
  const name = standard ? toName(keyword) : cursor.word();
  if (!name) {
    return UNREADABLE;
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

function event({ cursor, base }: Context): Element[] | undefined {
  const managed = cursor.accept("managed", "event");
  if (!managed && !cursor.accept("event")) {
    return undefined;
  }
  const name = cursor.word();
  const on = cursor.accept("on") ? cursor.word() : undefined;
  const parameter = cursor.accept("parameter") ? cursor.word() : undefined;
  return name
    ? [{ kind: "event", name, managed, ...(on ? { on } : {}), ...(parameter ? { parameter } : {}), ...base }]
    : UNREADABLE;
}

function association({ cursor, block, base }: Context): Element[] | undefined {
  if (!cursor.accept("association")) {
    return undefined;
  }
  const attributes = asWritten(cursor.attributes());
  const name = cursor.word();
  // `[internal] create [( features : instance )];` inside the block.
  const create = block
    .map((inner) => {
      const inside = new Cursor(inner.head);
      const internal = readModifiers(inside).has("internal");
      return inside.accept("create")
        ? { internal, ...controlOf(inside.attributes()), ...defaultFunctionOf(inner.block) }
        : undefined;
    })
    .find((candidate) => candidate !== undefined);
  if (!name) {
    return UNREADABLE;
  }
  return [
    {
      kind: "association",
      name,
      attributes,
      create: create !== undefined,
      internal: create?.internal ?? false,
      ...(create?.features ? { features: create.features } : {}),
      ...(create?.authorization ? { authorization: create.authorization } : {}),
      ...(create?.defaultFunction ? { defaultFunction: create.defaultFunction } : {}),
      withDraft: block.some((inner) => lower(inner.head[0]) === "with" && lower(inner.head[1]) === "draft"),
      ...base,
    },
  ];
}

function operation({ cursor, modifiers, block, base }: Context): Element[] | undefined {
  const keyword = cursor.peek();
  const word = lower(keyword);
  if (!keyword || (word !== "create" && word !== "update" && word !== "delete")) {
    return undefined;
  }
  cursor.next();
  const attributes = cursor.attributes();
  return [
    {
      kind: "operation",
      operation: word,
      name: toName(keyword),
      internal: modifiers.has("internal"),
      ...controlOf(attributes),
      precheck: attributes.has("precheck"),
      ...defaultFunctionOf(block),
      ...base,
    },
  ];
}

function action({ cursor, modifiers, block, base }: Context): Element[] | undefined {
  const flavor = lower(cursor.peek());
  if (flavor !== "action" && flavor !== "function") {
    return undefined;
  }
  cursor.next();
  const attributes = cursor.attributes();
  const name = cursor.word();
  const rest = cursor.rest();
  const parameterAt = rest.findIndex((token) => lower(token) === "parameter");
  const parameter = parameterAt >= 0 ? rest[parameterAt + 1] : undefined;
  const resultAt = rest.findIndex((token) => lower(token) === "result");
  if (!name) {
    return UNREADABLE;
  }
  return [
    {
      kind: "action",
      flavor,
      name,
      internal: modifiers.has("internal"),
      static: modifiers.has("static"),
      factory: modifiers.has("factory"),
      repeatable: modifiers.has("repeatable"),
      default: modifiers.has("default"),
      ...controlOf(attributes),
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
  ];
}

function readModifiers(cursor: Cursor): Set<string> {
  const modifiers = new Set<string>();
  while (MODIFIERS.has(lower(cursor.peek()))) {
    modifiers.add(lower(cursor.next()));
  }
  return modifiers;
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

const asWritten = (attributes: Map<string, string>): string[] =>
  [...attributes].map(([key, value]) => (value ? `${key}: ${value}` : key));

function featuresOnly(attributes: Map<string, string>): { features?: FeatureControl } {
  const { features } = controlOf(attributes);
  return features ? { features } : {};
}

/** `features` and `authorization` of `( features : instance, authorization : update )`. */
function controlOf(attributes: Map<string, string>): { features?: FeatureControl; authorization?: string } {
  const features = attributes.get("features");
  const authorization = attributes.get("authorization");
  return {
    ...(features === "instance" || features === "global" ? { features } : {}),
    ...(authorization ? { authorization } : {}),
  };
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
  let determineActionName: Name | undefined;
  const actionToken = left[2];
  if (lower(left[0]) === "determine" && lower(left[1]) === "action" && actionToken?.kind === "word") {
    determineActionName = toName(actionToken);
    const onAt = left.findIndex((token) => lower(token) === "on");
    left = onAt >= 0 ? left.slice(onAt + 1) : [];
  }
  return [
    {
      sources: parseItems(left),
      ...(determineActionName ? { determineAction: determineActionName } : {}),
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
