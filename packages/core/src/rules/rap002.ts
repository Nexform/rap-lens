import type { Element } from "../bdef/ast";
import type { Rule } from "./rule";

const LABELS = {
  determination: "Determination",
  validation: "Validation",
  action: "Action",
  function: "Function",
};

type Implemented = Extract<Element, { kind: "determination" | "validation" | "action" }>;

const needsHandler = (element: Element): element is Implemented =>
  element.kind === "determination" ||
  element.kind === "validation" ||
  (element.kind === "action" && !element.default);

export const rap002: Rule = {
  id: "RAP002",
  title: "Declared behavior has no handler method",
  severity: "warning",
  check(bo) {
    return bo.document.entities.flatMap((entity) =>
      entity.elements.filter(needsHandler).flatMap((element) => {
        const pool = bo.poolFor(entity, element);
        if (pool.state !== "resolved" || bo.handlerFor(entity, element)) {
          return [];
        }
        const label = LABELS[element.kind === "action" ? element.flavor : element.kind];
        return [
          {
            message: `${label} ${element.name.text} has no handler method in ${pool.className?.toUpperCase()}.`,
            uri: bo.source.uri,
            range: element.name.range,
            anchor: element.name.range,
          },
        ];
      }),
    );
  },
};
