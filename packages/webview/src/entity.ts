import type { FlowEntity } from "@rap-lens/core";
import { button, h, type Child } from "./dom";
import { lanes } from "./lanes";
import type { View } from "./view";

/** One entity of the business object: its header, its lanes, its fields and its side effects. */
export function entitySection(view: View, model: FlowEntity): HTMLElement {
  const { link } = view;
  const pool = model.implementationClass?.toUpperCase();
  const hints: Record<FlowEntity["poolState"], string> = {
    none: "",
    resolved: "",
    unresolved: `Open ${pool} to link handler methods.`,
    partial: `Open the Local Types of ${pool} to link handler methods.`,
  };
  return h(
    "section",
    "entity",
    h(
      "header",
      "entity-head",
      link(model.alias ?? model.name, model.location, "link entity-title"),
      model.alias !== undefined && h("span", "entity-name", model.name),
      pool !== undefined && h("span", `chip pool pool-${model.poolState}`, pool),
      // The handler link below says the same once the pool is known.
      model.numbering === "early" &&
        !model.entityHandlers.some((handler) => handler.label.startsWith("early numbering")) &&
        h("span", "chip badge", "early numbering"),
      ...model.entityHandlers.map((handler) =>
        link(handler.label, handler.handler.location, "link chip entity-handler"),
      ),
    ),
    model.characteristics.length > 0 && h("p", "characteristics", model.characteristics.join(" \u00b7 ")),
    hints[model.poolState] !== "" && h("p", "hint", hints[model.poolState]),
    view.graph.projection !== undefined && baseOf(view, model),
    lanes(view, model),
    model.fields.length > 0 && fieldTable(view, model),
    model.sideEffects.length > 0 &&
      h(
        "section",
        "side-effects",
        h("h4", "", "Side effects"),
        ...model.sideEffects.map((effect) =>
          link(`${effect.when} \u2192 ${effect.then}`, effect.location, "link side-effect"),
        ),
      ),
  );
}

/** Projections: the base entity and what is left out of it, or what to open to find out. */
function baseOf(view: View, model: FlowEntity): HTMLElement | false {
  const { link } = view;
  const projection = view.graph.projection;
  if (model.base) {
    const { name, location, notExposed } = model.base;
    return h(
      "div",
      "base",
      h("span", "base-label", "Projection of"),
      link(name, location, "link base-entity"),
      h("span", "base-label", notExposed.length > 0 ? "Not exposed:" : "Everything it offers is exposed."),
      ...notExposed.map((element) => link(element.label, element.location, "link chip not-exposed")),
    );
  }
  // The base is found through the projection views, then in the base BDEF. Say which one is missing.
  const isRoot = model === view.rootEntity;
  const hint = !projection?.viewFound
    ? isRoot && `Open the data definition ${model.name} to compare this projection with its base.`
    : !projection.baseFound
      ? isRoot &&
        `Open the behavior definition ${projection.base} to see what this projection does not expose.`
      : !isRoot && `Open the data definition ${model.name} to compare this entity with its base.`;
  return hint ? h("p", "hint", hint) : false;
}

/** The fields the BDEF and the handlers name: what each one triggers and which handlers write it. */
function fieldTable(view: View, model: FlowEntity): HTMLElement {
  const references = (ids: string[]): Child[] =>
    ids.map((id) =>
      button("link field-ref", view.nameFrom(id, model), "Show this element on the map", () =>
        view.selection.select(id),
      ),
    );
  const cell = (...children: Child[]): HTMLElement => h("td", "", ...children);
  return h(
    "section",
    "fields",
    h("h4", "", "Fields"),
    h("p", "lane-note", "Fields that the behavior definition or a handler method names."),
    h(
      "table",
      "",
      h(
        "thead",
        "",
        h(
          "tr",
          "",
          ...["Field", "Characteristics", "Triggers", "Written by"].map((title) => h("th", "", title)),
        ),
      ),
      h(
        "tbody",
        "",
        ...model.fields.map((field) =>
          h(
            "tr",
            "",
            cell(field.location ? view.link(field.name, field.location, "link field-name") : field.name),
            cell(...field.characteristics.map((characteristic) => h("span", "chip badge", characteristic))),
            cell(...references(field.triggers)),
            cell(...references(field.writtenBy)),
          ),
        ),
      ),
    ),
  );
}
