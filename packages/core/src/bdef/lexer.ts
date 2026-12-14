import type { Position } from "../text";
import type { Comment } from "./ast";

export interface Token {
  kind: "word" | "string" | "punct";
  text: string;
  range: { start: Position; end: Position };
}

export interface LexResult {
  tokens: Token[];
  comments: Comment[];
}

// Words include namespaces (/DMO/R_Travel), paths (_Travel.TotalPrice),
// child references (Booking~validate) and $self.
const WORD = /[A-Za-z0-9_$/~.]/;
const WHITESPACE = /\s/;

/** Splits BDEF source into tokens and comments. Never fails: unknown characters become punctuation. */
export function lex(source: string): LexResult {
  const tokens: Token[] = [];
  const comments: Comment[] = [];
  let offset = 0;
  let line = 0;
  let character = 0;

  const position = (): Position => ({ line, character });
  const advanceTo = (end: number): void => {
    for (; offset < end; offset++) {
      if (source[offset] === "\n") {
        line++;
        character = 0;
      } else {
        character++;
      }
    }
  };
  const startsComment = (at: number): boolean => source.startsWith("//", at) || source.startsWith("/*", at);

  while (offset < source.length) {
    const char = source[offset] as string;
    if (WHITESPACE.test(char)) {
      advanceTo(offset + 1);
      continue;
    }
    const start = position();
    const from = offset;
    if (startsComment(offset)) {
      const terminator = char === "/" && source[offset + 1] === "/" ? "\n" : "*/";
      const found = source.indexOf(terminator, offset + 2);
      advanceTo(found < 0 ? source.length : terminator === "\n" ? found : found + 2);
      comments.push({ text: source.slice(from, offset).trimEnd(), range: { start, end: position() } });
      continue;
    }
    let kind: Token["kind"] = "punct";
    let end = offset + 1;
    if (char === "'") {
      kind = "string";
      while (end < source.length && source[end] !== "\n") {
        if (source[end] === "'" && source[end + 1] !== "'") {
          end++;
          break;
        }
        end += source[end] === "'" ? 2 : 1;
      }
    } else if (WORD.test(char)) {
      kind = "word";
      while (end < source.length && WORD.test(source[end] as string) && !startsComment(end)) {
        end++;
      }
    }
    advanceTo(Math.min(end, source.length));
    tokens.push({ kind, text: source.slice(from, offset), range: { start, end: position() } });
  }
  return { tokens, comments };
}
