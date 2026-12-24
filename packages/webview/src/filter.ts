import { h } from "./dom";
import type { ViewState } from "./state";

export interface Filter {
  /** The input and the count of what matches, for the top bar. */
  element: HTMLElement;
  /** Applies the filter text of the state to what is rendered in the root. */
  apply(): void;
  clear(): void;
}

/** What the filter can hide, and the containers that go with it when nothing in them is left. */
const ITEMS = ".card, .entity-findings .finding, .fields tbody tr, .side-effect";
const CONTAINERS = ".group, .entity-findings, .fields, .side-effects, .entity";

/**
 * Shows only what contains every word of the filter text: in its name, its
 * kind, its trigger conditions, its relations or its handler. So `bookingfee`
 * finds everything that has to do with the field, and `validation booking`
 * the validations of the bookings.
 */
export function createFilter(root: HTMLElement, state: ViewState): Filter {
  const input = h("input", "filter-input");
  input.type = "search";
  input.placeholder = "Filter";
  input.title = "Show only what contains these words. Press / to get here, Esc to clear.";
  input.setAttribute("aria-label", "Filter the flow map");
  input.value = state.filter;
  const count = h("span", "filter-count");

  const apply = (): void => {
    const words = state.filter.toLowerCase().split(/\s+/).filter(Boolean);
    const matches = (element: Element): boolean => {
      const text = element.textContent.toLowerCase();
      return words.every((word) => text.includes(word));
    };
    const cards = [...root.querySelectorAll<HTMLElement>(".card")];
    const items = [...root.querySelectorAll<HTMLElement>(ITEMS)];
    for (const item of items) {
      item.hidden = !matches(item);
    }
    // Containers go from the inside out, so an entity sees which of its parts are left.
    for (const container of [...root.querySelectorAll<HTMLElement>(CONTAINERS)].reverse()) {
      const left = [...container.querySelectorAll<HTMLElement>(ITEMS)].some((item) => !item.hidden);
      container.classList.toggle("is-filtered-out", words.length > 0 && !left);
    }
    root.classList.toggle("has-no-match", items.every((item) => item.hidden) && words.length > 0);
    count.textContent =
      words.length > 0 ? `${cards.filter((card) => !card.hidden).length} of ${cards.length}` : "";
  };
  const set = (text: string): void => {
    state.filter = text;
    input.value = text;
    apply();
  };

  input.addEventListener("input", () => set(input.value));
  input.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      set("");
      input.blur();
    }
  });
  return { element: h("span", "filter", input, count), apply, clear: () => set("") };
}

/** `/` anywhere in the view moves to the filter, as in many web applications. */
export function focusFilterOnSlash(root: HTMLElement, event: KeyboardEvent): void {
  const target = event.target as Element | null;
  const input = root.querySelector<HTMLInputElement>(".filter-input");
  if (event.key === "/" && input && target?.tagName !== "INPUT") {
    event.preventDefault();
    input.focus();
    input.select();
  }
}
