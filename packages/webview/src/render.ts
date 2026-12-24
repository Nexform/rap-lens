import type { FlowMapResult } from "@rap-lens/core";
import { createCollapsing } from "./collapse";
import { h } from "./dom";
import { entitySection } from "./entity";
import { createFilter } from "./filter";
import { helpPanel } from "./help";
import { createSelection } from "./selection";
import { stateOf } from "./state";
import { topBar, type TopBar } from "./topbar";
import { createView, type Post } from "./view";

export function renderMessage(root: HTMLElement, text: string): void {
  root.replaceChildren(h("p", "message", text));
}

/**
 * Renders the flow map into `root`. The map is rendered anew for every result;
 * what the user has set up in the view is kept in its state and applied again.
 */
export function renderFlowMap(root: HTMLElement, result: FlowMapResult, post: Post): void {
  const { graph, findings } = result;
  if (!graph.supported) {
    renderMessage(
      root,
      `Flow maps cover managed, unmanaged, projection and interface behavior definitions. This one is of type ${graph.implementationType}.`,
    );
    return;
  }
  const [rootEntity] = graph.entities;
  if (!rootEntity) {
    renderMessage(
      root,
      "No entity found yet. The map appears once the behavior definition has a 'define behavior for' block.",
    );
    return;
  }
  const state = stateOf(root, graph.uri);
  const filter = createFilter(root, state);
  const collapsing = createCollapsing(state);
  // The bar is built last, from the sections; the selection reports to it from the start.
  const bar: { current?: TopBar } = {};
  const selection = createSelection(root, graph, state, {
    reveal(card) {
      collapsing.expand(card.closest(".entity"));
      if (card.hidden) {
        filter.clear();
      }
    },
    changed(id) {
      bar.current?.showPinned(id);
      measure();
    },
  });
  const view = createView(result, rootEntity, post, { state, selection, collapsing });
  const sections = graph.entities.map((entity, index) => entitySection(view, entity, index));
  const help = helpPanel();
  const top = topBar(view, sections, findings, filter, help, () => post({ type: "refresh" }));
  bar.current = top;
  // Scrolling to a card must leave it below the bar, however many lines the bar takes.
  function measure(): void {
    root.style.setProperty("--top-height", `${top.element.offsetHeight}px`);
  }

  const focus = focusIn(root);
  root.replaceChildren(
    top.element,
    help,
    ...sections,
    h("p", "message no-match", "Nothing on the map contains these words."),
  );
  filter.apply();
  selection.restore();
  focus?.restore();
  window.onresize = measure;
}

/** What has the keyboard focus, in terms that outlive a render: the filter, or a card. */
function focusIn(root: HTMLElement): { restore(): void } | undefined {
  const active = document.activeElement;
  if (!(active instanceof HTMLElement) || !root.contains(active)) {
    return undefined;
  }
  if (active instanceof HTMLInputElement) {
    const { selectionStart, selectionEnd } = active;
    return {
      restore() {
        const input = root.querySelector("input");
        input?.focus();
        input?.setSelectionRange(selectionStart, selectionEnd);
      },
    };
  }
  const id = active.classList.contains("card") ? active.dataset.id : undefined;
  return {
    restore() {
      [...root.querySelectorAll<HTMLElement>(".card")]
        .find((card) => card.dataset.id === id)
        ?.focus({ preventScroll: true });
    },
  };
}
