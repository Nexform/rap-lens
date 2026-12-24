import type { Element, Name } from "../bdef/ast";
import type { Rule } from "./rule";

export const rap011: Rule = {
  id: "RAP011",
  title: "Instance feature control is declared but never set",
  severity: "warning",
  check(bo) {
    return bo.document.entities.flatMap((entity) => {
      const features = bo
        .entityHandlersFor(entity)
        .filter(({ kind, scope }) => kind === "features" && scope === "instance");
      return entity.elements.flatMap((element) => {
        const pool = bo.poolFor(entity, element);
        const handlers = features.filter((handler) => pool.handlers.includes(handler));
        const code = handlers.flatMap(({ body }) => body.map((statement) => statement.code)).join("\n");
        // An empty handler, or one that leaves the work to others, says nothing about a single element.
        if (!SETS_FEATURES.test(code) || /\bASSIGN\s+COMPONENT\b/i.test(code)) {
          return [];
        }
        return controlled(element)
          .filter(({ component }) => !new RegExp(String.raw`%${component}(?![\w/])`, "i").test(code))
          .map(({ name, label }) => ({
            message: `${label} is declared with features : instance, but ${handlers.map(({ method }) => method.text).join(", ")} never sets its feature control: it is always enabled.`,
            uri: bo.source.uri,
            range: name.range,
            anchor: name.range,
          }));
      });
    });
  },
};

const SETS_FEATURES = /%(?:action|function|field|assoc|update|delete)\b/i;

/** What an element declares `features : instance` for, and the component of the result that controls it. */
function controlled(element: Element): { name: Name; label: string; component: string }[] {
  if (!("features" in element) || element.features !== "instance") {
    return [];
  }
  switch (element.kind) {
    case "field":
      return element.fields.map((name) => ({
        name,
        label: `Field ${name.text}`,
        component: `field-${name.text}`,
      }));
    case "operation":
      return [
        {
          name: element.name,
          label: `Operation ${element.operation}`,
          component: element.operation,
        },
      ];
    case "association":
      return [
        {
          name: element.name,
          label: `Create by association ${element.name.text}`,
          component: `assoc-${element.name.text}`,
        },
      ];
    default:
      return [
        {
          name: element.name,
          label: `${element.kind === "action" && element.flavor === "function" ? "Function" : "Action"} ${element.name.text}`,
          component: `(?:action|function)-${element.name.text}`,
        },
      ];
  }
}
