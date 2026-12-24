import type { Range } from "../text";

/** A statement inside a method. Comments are left out. */
export interface BodyStatement {
  /** As written, with the white space between two tokens reduced to one blank. */
  text: string;
  /** `text` without string literals and templates: a word in a message is not code. */
  code: string;
  range: Range;
  /** The statement stands inside a LOOP AT or a SELECT loop. */
  inLoop: boolean;
}
