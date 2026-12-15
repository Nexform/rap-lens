import type { FlowGraph } from "@rap-lens/core";
import { scrollTo } from "./dom";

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
  /** Call once all cards exist: applies the pin that a render of the same BDEF left behind. */
  restore(): void;
}

/** The pinned card of each view. It is the only state of a view and survives a refresh of the same BDEF. */
const pins = new WeakMap<HTMLElement, { uri: string; id: string }>();

export function createSelection(root: HTMLElement, graph: FlowGraph): Selection {
  const cards = new Map<string, HTMLElement>();
  const pin = pins.get(root);
  let pinned = pin?.uri === graph.uri ? pin.id : undefined;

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

  const setPinned = (id: string | undefined): void => {
    pinned = id;
    if (id === undefined) {
      pins.delete(root);
    } else {
      pins.set(root, { uri: graph.uri, id });
    }
    highlight(pinned);
  };

  return {
    attach(id, card) {
      card.tabIndex = 0;
      card.addEventListener("mouseenter", () => highlight(id));
      card.addEventListener("mouseleave", () => highlight(pinned));
      card.addEventListener("focusin", () => highlight(id));
      card.addEventListener("focusout", () => highlight(pinned));
      const togglePin = (): void => setPinned(pinned === id ? undefined : id);
      card.addEventListener("click", togglePin);
      card.addEventListener("keydown", (event) => {
        if (event.target === card && (event.key === "Enter" || event.key === " ")) {
          event.preventDefault();
          togglePin();
        }
      });
      cards.set(id, card);
    },
    select(id) {
      setPinned(id);
      scrollTo(cards.get(id));
    },
    restore() {
      if (pinned !== undefined && !cards.has(pinned)) {
        setPinned(undefined);
      }
      highlight(pinned);
      // Assigned, not added: every render replaces the handler of the one before.
      root.onclick = (event) => {
        if (event.target === root) {
          setPinned(undefined);
        }
      };
    },
  };
}
