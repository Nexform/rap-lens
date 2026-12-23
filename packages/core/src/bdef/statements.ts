import type { Range } from "../text";
import type { Name, ParseIssue } from "./ast";
import type { Token } from "./lexer";

/** A generic statement: `head ;` or `head { ... }`. Every BDEF statement has this shape. */
export interface Statement {
  head: Token[];
  block?: Statement[];
  range: Range;
}

export const lower = (token: Token | undefined): string =>
  token?.kind === "word" ? token.text.toLowerCase() : "";
export const isPunct = (token: Token | undefined, char: string): boolean =>
  token?.kind === "punct" && token.text === char;
export const toName = (token: Token): Name => ({ text: token.text, range: token.range });
/** `define behavior for`, and `extend behavior for` in an extension. */
export const startsEntity = (tokens: Token[], at: number): boolean =>
  ["define", "extend"].includes(lower(tokens[at])) &&
  lower(tokens[at + 1]) === "behavior" &&
  lower(tokens[at + 2]) === "for";

/**
 * Splits the tokens into statements. It never fails: it recovers at `;`, `}`
 * and `define behavior for`, and notes what was missing.
 */
export function readStatements(tokens: Token[], issues: ParseIssue[]): Statement[] {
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
export class Cursor {
  private index = 0;

  constructor(private readonly tokens: Token[]) {}

  peek(offset = 0): Token | undefined {
    return this.tokens[this.index + offset];
  }

  next(): Token | undefined {
    return this.tokens[this.index++];
  }

  /** The token that was consumed last. */
  previous(): Token | undefined {
    return this.tokens[this.index - 1];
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
