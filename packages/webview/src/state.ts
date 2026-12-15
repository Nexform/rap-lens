/**
 * What a view remembers while it shows one behavior definition. The map is
 * rendered again after every edit of the BDEF; without this, each keystroke in
 * the editor would reset what the user has set up in the view.
 */
export interface ViewState {
  uri: string;
  /** The id of the pinned card. */
  pinned: string | undefined;
  filter: string;
  /** Keys of what the user has collapsed: entities, field lists and side effects. */
  collapsed: Set<string>;
  /** Whether the explanation of the map is open. Kept when the view moves to another BDEF. */
  help: boolean;
}

const states = new WeakMap<HTMLElement, ViewState>();

export function stateOf(root: HTMLElement, uri: string): ViewState {
  const known = states.get(root);
  if (known?.uri === uri) {
    return known;
  }
  const state: ViewState = {
    uri,
    pinned: undefined,
    filter: "",
    collapsed: new Set(),
    help: known?.help ?? false,
  };
  states.set(root, state);
  return state;
}
