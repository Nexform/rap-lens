import type { Action, Determination } from "../bdef/ast";
import { effectsOf, writesOf, type Effect, type Write } from "../effects";
import type { Rule } from "./rule";

/** One statement of a handler, and one determination or action that it sets off. */
interface Step {
  write: Write;
  effect: Effect;
  next: Determination | Action;
}

export const rap010: Rule = {
  id: "RAP010",
  title: "Determination triggers itself",
  severity: "warning",
  check(bo) {
    const steps = writesOf(bo)
      .filter((write) => !testsWhatItWrites(write))
      .flatMap((write) =>
        effectsOf(write).flatMap((effect): Step[] => {
          const next = effect.target;
          return next.kind === "validation" ? [] : [{ write, effect, next }];
        }),
      );
    const reported = new Set<Determination | Action>();
    return steps.flatMap(({ write: { element } }) => {
      if (element.kind !== "determination" || reported.has(element)) {
        return [];
      }
      const cycle = cycleFrom(element, steps);
      // Every determination of a cycle triggers itself: the cycle is reported once, at the first of them.
      cycle.forEach(({ write }) => reported.add(write.element));
      return cycle.slice(0, 1).map(({ write }) => ({
        message: `Determination ${element.name.text} triggers itself: its handler ${cycle.map(describe).join(", which ")}. Without a check whether the value has to change, this is an endless loop.`,
        uri: write.handler.uri,
        range: write.modify.range,
        anchor: element.name.range,
      }));
    });
  },
};

/** The shortest way from an element back to itself; empty if there is none. */
function cycleFrom(start: Determination | Action, steps: Step[]): Step[] {
  const reached = new Set<Determination | Action>();
  let ways: Step[][] = [[]];
  while (ways.length > 0) {
    const longer = ways.flatMap((way) => {
      const from = way.at(-1)?.next ?? start;
      return steps.filter(({ write }) => write.element === from).map((step) => [...way, step]);
    });
    const cycle = longer.find((way) => way.at(-1)?.next === start);
    if (cycle) {
      return cycle;
    }
    ways = longer.filter((way) => {
      const { next } = way.at(-1) as Step;
      return !reached.has(next) && reached.add(next);
    });
  }
  return [];
}

/** What follows the keyword of a condition, in any statement but a SELECT: that one compares columns. */
const CONDITION = /^(?!SELECT\b).*?\b(?:CASE|CHECK|COND|ELSEIF|FILTER|IF|SWITCH|WHEN|WHERE|XSDBOOL)\b(.*)/is;

/**
 * True if the handler has a condition on a field that the statement writes,
 * such as `CHECK order-Status IS INITIAL`, so that it can leave the field as
 * it is. If the statement does not list its fields, any condition counts.
 */
function testsWhatItWrites({ handler, modify: { fields } }: Write): boolean {
  return handler.body.some(({ code }) => {
    const tested = CONDITION.exec(code)?.[1]
      ?.toLowerCase()
      .split(/[^\w/]+/);
    return (
      tested !== undefined &&
      (fields.length === 0 || fields.some((field) => tested.includes(field.toLowerCase())))
    );
  });
}

function describe({ write, effect, next }: Step): string {
  if (effect.kind === "executes") {
    return `executes ${next.name.text}`;
  }
  const { fields, operation } = effect;
  const { name, alias } = write.written;
  const cause = fields.length > 0 ? `writes ${fields.join(", ")}` : `${operation}s ${(alias ?? name).text}`;
  return `${cause} and triggers ${next.name.text}`;
}
