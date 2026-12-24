import type { Finding } from "@rap-lens/core";
import { button, h, scrollTo } from "./dom";
import type { Filter } from "./filter";
import type { View } from "./view";

export interface TopBar {
  element: HTMLElement;
  /** Shows which card is pinned, or that none is. */
  showPinned(id: string | undefined): void;
}

/**
 * The bar that stays in view: what the behavior definition is, where its
 * entities are, and the controls of the map.
 */
export function topBar(
  view: View,
  sections: HTMLElement[],
  findings: Finding[],
  filter: Filter,
  help: HTMLElement,
  refresh: () => void,
): TopBar {
  const { graph, rootEntity, selection, collapsing, state } = view;
  const pinned = button("chip pinned", "", "Let go of the selected card", () => selection.clear());
  // Each click goes on to the next place with findings: a card, or the head of an entity.
  let nextFinding = 0;
  const count = `${findings.length} finding${findings.length === 1 ? "" : "s"}`;
  const toFinding = (): void => {
    const places = sections.flatMap((section) => [
      ...section.querySelectorAll<HTMLElement>(".card, .entity-findings"),
    ]);
    const withFindings = places.filter((place) => place.querySelector(".finding"));
    const place = withFindings[nextFinding++ % withFindings.length];
    if (place?.dataset.id !== undefined) {
      selection.select(place.dataset.id);
    } else if (place) {
      filter.clear();
      collapsing.expand(place.closest(".entity"));
      scrollTo(place);
    }
  };
  const helpButton = button("link help-toggle", "Help", "How to read the map", () => {
    state.help = !state.help;
    help.hidden = !state.help;
    helpButton.setAttribute("aria-expanded", String(state.help));
  });
  helpButton.setAttribute("aria-expanded", String(state.help));
  help.hidden = !state.help;
  // The next result renders the bar anew, with the button as it was.
  const refreshButton = button("refresh", "Refresh", "Analyze again and read the behavior pool again", () => {
    refreshButton.textContent = "Reading ...";
    refresh();
  });

  const element = h(
    "header",
    "top",
    h("h1", "", rootEntity.alias ?? rootEntity.name),
    h(
      "span",
      "chip",
      `${graph.implementationType}${graph.extension?.of ? ` for ${graph.extension.of}` : ""}`,
    ),
    graph.draft && h("span", "chip", graph.collaborativeDraft ? "collaborative draft" : "draft"),
    graph.strict && h("span", "chip", graph.strictMode ? `strict(${graph.strictMode})` : "strict"),
    graph.hierarchy && h("span", "chip", "with hierarchy"),
    graph.entities.length > 1 &&
      h(
        "nav",
        "jump",
        ...graph.entities.map((entity, index) =>
          button("link jump-to", entity.alias ?? entity.name, "Scroll to this entity", () => {
            collapsing.expand(sections[index] ?? null);
            scrollTo(sections[index]);
          }),
        ),
      ),
    h(
      "div",
      "controls",
      pinned,
      filter.element,
      findings.length > 0
        ? button("link summary has-findings", count, "Go to the next finding", toFinding)
        : h("span", "summary", count),
      graph.entities.length > 1 && collapsing.allButton(),
      helpButton,
      refreshButton,
    ),
  );
  return {
    element,
    showPinned(id) {
      pinned.hidden = id === undefined;
      pinned.textContent = id === undefined ? "" : `${view.nameFrom(id, rootEntity)} \u00d7`;
    },
  };
}
