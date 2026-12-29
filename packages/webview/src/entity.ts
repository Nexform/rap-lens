import type { FlowAssociation, FlowEntity, FlowObject } from "@rap-lens/core";
import { findingLinks } from "./card";
import { button, h, type Child } from "./dom";
import { exposes, lanes } from "./lanes";
import type { View } from "./view";

/** One entity of the business object: its header, its lanes, its fields and its side effects. */
export function entitySection(view: View, model: FlowEntity, index: number): HTMLElement {
  const { link } = view;
  const pool = model.implementationClass?.toUpperCase();
  const hints: Record<FlowEntity["poolState"], string> = {
    none: "",
    resolved: "",
    unresolved: `Open ${pool} to link handler methods.`,
    partial: `Open the Local Types of ${pool} to link handler methods.`,
  };
  const findings = findingLinks(view, view.findingsBeside(model));
  const section = h("section", "entity");
  section.append(
    h(
      "header",
      "entity-head",
      view.collapsing.toggleOf(section, `entity:${index}`),
      h("h2", "", link(model.alias ?? model.name, model.location, "link entity-title")),
      model.alias !== undefined && h("span", "entity-name", model.name),
      pool !== undefined &&
        (model.implementationClassLocation
          ? link(pool, model.implementationClassLocation, `link chip pool pool-${model.poolState}`)
          : h("span", `chip pool pool-${model.poolState}`, pool)),
      // The handler link below says the same once the pool is known.
      model.numbering === "early" &&
        !model.entityHandlers.some((handler) => handler.label.startsWith("early numbering")) &&
        h("span", "chip badge", "early numbering"),
      ...model.entityHandlers.map((handler) =>
        link(handler.label, handler.handler.location, "link chip entity-handler"),
      ),
    ),
    ...[
      model.characteristics.length > 0 &&
        h(
          "p",
          "characteristics",
          // Each one leads to the object it names, or to its place in the behavior definition.
          ...model.characteristics.flatMap(({ text, location }, index) => [
            index > 0 && " \u00b7 ",
            link(text, location, "link characteristic"),
          ]),
        ),
      hints[model.poolState] !== "" && h("p", "hint", hints[model.poolState]),
      findings.length > 0 && h("div", "entity-findings", ...findings),
      view.graph.projection !== undefined && baseOf(view, model),
      model.extended && extendedBase(view, model),
      model.associations ? structure(view, model, model.associations) : lanes(view, model),
      exposes(view.graph) && h("p", "lane-note", "The save sequence runs in the base business object."),
      model.fields.length > 0 && fieldTable(view, model, index),
      model.sideEffects.length > 0 &&
        foldable(
          view,
          `sideEffects:${index}`,
          "side-effects",
          "Side effects",
          model.sideEffects.length,
          ...model.sideEffects.map((effect) =>
            link(`${effect.when} \u2192 ${effect.then}`, effect.location, "link side-effect"),
          ),
        ),
    ].filter((part) => part !== false),
  );
  return section;
}

/** A list in an entity that the user can fold away; the view remembers it for this behavior definition. */
function foldable(
  view: View,
  key: string,
  className: string,
  title: string,
  count: number,
  ...children: Child[]
): HTMLDetailsElement {
  const { collapsed } = view.state;
  const summary = h("summary", "", `${title} `, h("span", "fold-count", `(${count})`));
  const element = h("details", className, summary, ...children);
  element.open = !collapsed.has(key);
  element.addEventListener("toggle", () => {
    if (element.open) {
      collapsed.delete(key);
    } else {
      collapsed.add(key);
    }
  });
  return element;
}

/** Projections and interfaces: the base entity and what is left out of it, or what to open to find out. */
function baseOf(view: View, model: FlowEntity): HTMLElement | false {
  const { link } = view;
  const { projection, implementationType } = view.graph;
  if (model.base) {
    const { name, location, notExposed } = model.base;
    return h(
      "div",
      "base",
      h("span", "base-label", implementationType === "interface" ? "Interface of" : "Projection of"),
      link(name, location, "link base-entity"),
      h("span", "base-label", notExposed.length > 0 ? "Not exposed:" : "Everything it offers is exposed."),
      ...notExposed.map((element) => link(element.label, element.location, "link chip not-exposed")),
    );
  }
  // The base is found through the projection views, then in the base BDEF. Say which one is missing.
  const isRoot = model === view.rootEntity;
  const hint = !projection?.viewFound
    ? isRoot && `Open the data definition ${model.name} to compare this ${implementationType} with its base.`
    : !projection.baseFound
      ? isRoot &&
        `Open the behavior definition ${projection.base} to see what this ${implementationType} does not expose.`
      : !isRoot && `Open the data definition ${model.name} to compare this entity with its base.`;
  return hint ? h("p", "hint", hint) : false;
}

/** Abstract BDEFs: what is below the entity in the structure, instead of a flow. That there is none is said once. */
function structure(view: View, model: FlowEntity, associations: FlowAssociation[]): HTMLElement {
  return h(
    "div",
    "",
    model === view.rootEntity &&
      h(
        "p",
        "lane-note",
        "An abstract behavior definition describes the structure of a parameter or a result. Nothing runs here.",
      ),
    associations.length > 0 &&
      h(
        "div",
        "base",
        h("span", "base-label", "Consists of"),
        ...associations.map(({ name, attributes, location }) =>
          view.link(
            attributes.length > 0 ? `${name} (${attributes.join(", ")})` : name,
            location,
            "link chip",
          ),
        ),
      ),
  );
}

const SOURCES: Record<FlowObject["type"], string> = {
  BDEF: "behavior definition",
  DDLS: "data definition",
  CLAS: "class",
  TABL: "table",
};

/** Extensions: the entity that is extended, or why it is not known. That is said once, at the first entity. */
function extendedBase(view: View, model: FlowEntity): HTMLElement | false {
  if (model.base) {
    return h(
      "div",
      "base",
      h("span", "base-label", "Extends"),
      view.link(model.base.name, model.base.location, "link base-entity"),
    );
  }
  if (model !== view.rootEntity) {
    return false;
  }
  const missing = view.graph.extension?.missing;
  return missing
    ? h("p", "hint", `Open the ${SOURCES[missing.type]} ${missing.name} to find what is extended.`)
    : h("p", "lane-note", "The source does not name the behavior definition that it extends.");
}

/** The fields the BDEF and the handlers name: what each one triggers and which handlers write it. */
function fieldTable(view: View, model: FlowEntity, index: number): HTMLElement {
  const references = (ids: string[]): Child[] =>
    ids.map((id) =>
      button("link field-ref", view.nameFrom(id, model), "Show this element on the map", () =>
        view.selection.select(id),
      ),
    );
  const cell = (...children: Child[]): HTMLElement => h("td", "", ...children);
  // Nothing runs in an abstract BDEF, so there is nothing to say about triggers and handlers.
  const columns = model.associations ? 2 : 4;
  return foldable(
    view,
    `fields:${index}`,
    "fields",
    "Fields",
    model.fields.length,
    !model.associations &&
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
          ...["Field", "Characteristics", "Triggers", "Written by"]
            .slice(0, columns)
            .map((title) => h("th", "", title)),
        ),
      ),
      h(
        "tbody",
        "",
        ...model.fields.map((field) =>
          h(
            "tr",
            "",
            ...[
              cell(field.location ? view.link(field.name, field.location, "link field-name") : field.name),
              cell(...field.characteristics.map((characteristic) => h("span", "chip badge", characteristic))),
              cell(...references(field.triggers)),
              cell(...references(field.writtenBy)),
            ].slice(0, columns),
          ),
        ),
      ),
    ),
  );
}
