import type { FlowMapResult } from "@rap-lens/core";
import { button, h, scrollTo } from "./dom";
import { entitySection } from "./entity";
import { createView, type Post } from "./view";

export function renderMessage(root: HTMLElement, text: string): void {
  root.replaceChildren(h("p", "message", text));
}

/** Renders the flow map into `root`. */
export function renderFlowMap(root: HTMLElement, result: FlowMapResult, post: Post): void {
  const { graph, findings } = result;
  if (!graph.supported) {
    renderMessage(
      root,
      `Flow maps cover managed, unmanaged and projection behavior definitions. This one is of type ${graph.implementationType}.`,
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
  const view = createView(root, result, rootEntity, post);
  const sections = graph.entities.map((entity) => entitySection(view, entity));
  const count = `${findings.length} finding${findings.length === 1 ? "" : "s"}`;
  root.replaceChildren(
    h(
      "header",
      "top",
      h("h1", "", rootEntity.alias ?? rootEntity.name),
      h("span", "chip", graph.implementationType),
      graph.draft && h("span", "chip", graph.collaborativeDraft ? "collaborative draft" : "draft"),
      graph.strict && h("span", "chip", graph.strictMode ? `strict(${graph.strictMode})` : "strict"),
      graph.entities.length > 1 &&
        h(
          "nav",
          "jump",
          ...graph.entities.map((entity, index) =>
            button("link jump-to", entity.alias ?? entity.name, "Scroll to this entity", () =>
              scrollTo(sections[index]),
            ),
          ),
        ),
      findings.length > 0
        ? button("link summary has-findings", count, "Scroll to the first finding", () =>
            scrollTo(root.querySelector(".finding")?.closest(".card")),
          )
        : h("span", "summary", count),
      button("refresh", "Refresh", "Analyze again and read the behavior pool again", () =>
        post({ type: "refresh" }),
      ),
    ),
    ...sections,
  );
  view.selection.restore();
}
