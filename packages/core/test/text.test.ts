import { describe, expect, it } from "vitest";
import { containsPosition } from "../src/index";

describe("containsPosition", () => {
  const range = { start: { line: 1, character: 4 }, end: { line: 2, character: 2 } };

  it("includes both ends", () => {
    expect(containsPosition(range, { line: 1, character: 4 })).toBe(true);
    expect(containsPosition(range, { line: 2, character: 2 })).toBe(true);
  });

  it("excludes positions outside", () => {
    expect(containsPosition(range, { line: 1, character: 3 })).toBe(false);
    expect(containsPosition(range, { line: 2, character: 3 })).toBe(false);
  });
});
