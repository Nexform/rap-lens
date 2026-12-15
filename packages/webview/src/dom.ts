/** What can be put into an element; `false` and `undefined` are skipped, so conditions can be written inline. */
export type Child = Node | string | false | undefined;

export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className: string,
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  element.className = className;
  element.append(
    ...children.filter((child): child is Node | string => child !== false && child !== undefined),
  );
  return element;
}

export function button(
  className: string,
  text: string,
  title: string,
  onClick: (event: MouseEvent) => void,
): HTMLButtonElement {
  const element = h("button", className, text);
  element.type = "button";
  element.title = title;
  element.addEventListener("click", onClick);
  return element;
}

/** Scrolls smoothly unless the user has asked the system for less motion: the style sheet decides. */
export function scrollTo(element: Element | null | undefined): void {
  element?.scrollIntoView({ block: "start" });
}
