import type { HostMessage, ViewMessage } from "./messages";
import { focusFilterOnSlash } from "./filter";
import { renderFlowMap, renderMessage } from "./render";

declare global {
  interface Window {
    /** VS Code webview API. */
    acquireVsCodeApi?: () => { postMessage(message: unknown): void };
    /** Eclipse: a BrowserFunction that takes one JSON string. */
    rapLensHost?: (json: string) => void;
    /** Eclipse calls this through Browser.execute. */
    rapLensReceive?: (message: HostMessage) => void;
  }
}

const HOST_RETRIES = 50;
/** A map that takes longer is announced; a quick answer must not flicker. */
const READING_AFTER_MS = 300;
const root = document.getElementById("app") ?? document.body;
const vscode = window.acquireVsCodeApi?.();
const systemTheme = window.matchMedia("(prefers-color-scheme: dark)");
/** The IDE decides the theme. Until it has, the system does. */
let themeFromHost = false;
/** The behavior definition whose map is on the page. */
let shown: string | undefined;
let announcement: ReturnType<typeof setTimeout> | undefined;

function setTheme(dark: boolean): void {
  document.documentElement.classList.toggle("dark", dark);
}

function post(message: ViewMessage, retries = HOST_RETRIES): void {
  if (vscode) {
    vscode.postMessage(message);
  } else if (typeof window.rapLensHost === "function") {
    window.rapLensHost(JSON.stringify(message));
  } else if (retries > 0) {
    setTimeout(() => post(message, retries - 1), 100);
  }
}

/** Replaces the page by a sentence. */
function say(text: string): void {
  clearTimeout(announcement);
  shown = undefined;
  renderMessage(root, text);
}

/** Messages come from outside the bundle: whatever is not a host message is ignored. */
function receive(message: HostMessage | null | undefined): void {
  switch (message?.type) {
    case "loading":
      clearTimeout(announcement);
      // The map of the same behavior definition stays until the new one is there.
      if (message.uri !== shown) {
        announcement = setTimeout(
          () => say("Reading the behavior definition and the objects it refers to ..."),
          READING_AFTER_MS,
        );
      }
      break;
    case "flowMap":
      clearTimeout(announcement);
      shown = message.result.graph.uri;
      renderFlowMap(root, message.result, post);
      break;
    case "empty":
      say(message.text ?? "Open a behavior definition to see its flow map.");
      break;
    case "theme":
      themeFromHost = true;
      setTheme(message.dark);
      break;
    default:
      break;
  }
}

setTheme(systemTheme.matches);
systemTheme.addEventListener("change", (event) => {
  if (!themeFromHost) {
    setTheme(event.matches);
  }
});
document.addEventListener("keydown", (event) => focusFilterOnSlash(root, event));
window.rapLensReceive = receive;
window.addEventListener("message", (event) => receive(event.data as HostMessage | null | undefined));
renderMessage(root, "Open a behavior definition to see its flow map.");
post({ type: "ready" });
