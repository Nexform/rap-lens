import { button } from "./dom";
import type { ViewState } from "./state";

/** Collapsing and expanding the entities of the map; a collapsed entity shows only its header. */
export interface Collapsing {
  /** The button at the start of an entity header. Also applies what the state remembers. */
  toggleOf(section: HTMLElement, key: string): HTMLButtonElement;
  /** One button for all entities: it collapses them, or expands them if none is left open. */
  allButton(): HTMLButtonElement;
  expand(section: Element | null): void;
}

export function createCollapsing(state: ViewState): Collapsing {
  const sections = new Map<HTMLElement, { key: string; toggle: HTMLButtonElement }>();
  const all = button("link collapse-all", "", "Fold every entity to its header, or open them all", () => {
    const collapse = anyOpen();
    sections.forEach((_, section) => set(section, collapse));
  });
  const anyOpen = (): boolean => [...sections.values()].some(({ key }) => !state.collapsed.has(key));

  const set = (section: HTMLElement, collapsed: boolean): void => {
    const entry = sections.get(section);
    if (!entry) {
      return;
    }
    if (collapsed) {
      state.collapsed.add(entry.key);
    } else {
      state.collapsed.delete(entry.key);
    }
    section.classList.toggle("is-collapsed", collapsed);
    const label = collapsed ? "Expand this entity" : "Collapse this entity";
    entry.toggle.title = label;
    entry.toggle.setAttribute("aria-label", label);
    entry.toggle.setAttribute("aria-expanded", String(!collapsed));
    all.textContent = anyOpen() ? "Collapse all" : "Expand all";
  };

  return {
    toggleOf(section, key) {
      const toggle = button("toggle", "", "", () => set(section, !state.collapsed.has(key)));
      sections.set(section, { key, toggle });
      set(section, state.collapsed.has(key));
      return toggle;
    },
    allButton: () => all,
    expand(section) {
      if (section instanceof HTMLElement) {
        set(section, false);
      }
    },
  };
}
