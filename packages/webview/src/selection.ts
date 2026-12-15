import type { FlowGraph } from "@rap-lens/core";
import { scrollTo } from "./dom";
import type { ViewState } from "./state";

/**
 * Which card the user looks at. Pointing at a card or focusing it lights up
 * the cards it is related to; a click pins that, so it stays while the pointer
 * moves on.
 */
export interface Selection {
  /** Makes an element the card of a node: it reacts to pointer, focus, click and keyboard. */
  attach(id: string, card: HTMLElement): void;
  /** Pins the card of a node and scrolls to it. */
  select(id: string): void;
  clear(): void;
  /** The cards with the given ids, in the order of the ids. */
  cardsOf(ids: string[]): HTMLElement[];
  /** Call once all cards exist: applies the pin that a render of the same BDEF left behind. */
  restore(): void;
}

export interface SelectionHooks {
  /** Before a card is selected from elsewhere: whatever hides it has to give way. */
  reveal: (card: HTMLElement) => void;
  /** After the pinned card has changed. */
  changed: (id: string | undefined) => void;
}

export function createSelection(
  root: HTMLElement,
  graph: FlowGraph,
  state: ViewState,
  hooks: SelectionHooks,
): Selection {
  const cards = new Map<string, HTMLElement>();

  const highlight = (id: string | undefined): void => {
    const edges = id ? graph.edges.filter((edge) => (edge.from === id) !== (edge.to === id)) : [];
    const related = new Set(edges.map((edge) => (edge.from === id ? edge.to : edge.from)));
    // What made a card light up: the operation among its trigger conditions, or its reference to the card.
    const triggers = new Map(
      edges
        .filter((edge) => edge.kind === "triggers" && edge.from === id)
        .map((edge) => [edge.to, edge.label]),
    );
    for (const [cardId, card] of cards) {
      card.classList.toggle("is-active", cardId === id);
      card.classList.toggle("is-related", related.has(cardId));
      card.classList.toggle("is-dim", id !== undefined && cardId !== id && !related.has(cardId));
      const trigger = triggers.get(cardId);
      for (const part of card.querySelectorAll<HTMLElement>("[data-ref], [data-trigger]")) {
        const { ref, trigger: condition } = part.dataset;
        part.classList.toggle(
          "is-current",
          related.has(cardId) && (ref === undefined ? condition === trigger : ref === id),
        );
      }
    }
  };

  const pin = (id: string | undefined): void => {
    state.pinned = id;
    cards.forEach((card, cardId) => card.toggleAttribute("aria-current", cardId === id));
    highlight(id);
    hooks.changed(id);
  };

  return {
    attach(id, card) {
      card.tabIndex = 0;
      card.dataset.id = id;
      card.addEventListener("mouseenter", () => highlight(id));
      card.addEventListener("mouseleave", () => highlight(state.pinned));
      card.addEventListener("focusin", () => highlight(id));
      card.addEventListener("focusout", () => highlight(state.pinned));
      const toggle = (): void => pin(state.pinned === id ? undefined : id);
      card.addEventListener("click", toggle);
      card.addEventListener("keydown", (event) => {
        if (event.target === card && (event.key === "Enter" || event.key === " ")) {
          event.preventDefault();
          toggle();
        }
      });
      cards.set(id, card);
    },
    select(id) {
      const card = cards.get(id);
      if (card) {
        hooks.reveal(card);
        pin(id);
        scrollTo(card);
      }
    },
    clear: () => pin(undefined),
    cardsOf: (ids) => ids.flatMap((id) => cards.get(id) ?? []),
    restore() {
      pin(state.pinned !== undefined && cards.has(state.pinned) ? state.pinned : undefined);
      // Assigned, not added: every render replaces the handler of the one before.
      root.onclick = (event) => {
        if (event.target === root) {
          pin(undefined);
        }
      };
    },
  };
}
