import type { HostMessage, ViewMessage } from "./messages";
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
const root = document.getElementById("app") ?? document.body;
const vscode = window.acquireVsCodeApi?.();

function post(message: ViewMessage, retries = HOST_RETRIES): void {
  if (vscode) {
    vscode.postMessage(message);
  } else if (typeof window.rapLensHost === "function") {
    window.rapLensHost(JSON.stringify(message));
  } else if (retries > 0) {
    setTimeout(() => post(message, retries - 1), 100);
  }
}

/** Messages come from outside the bundle: whatever is not a host message is ignored. */
function receive(message: HostMessage | null | undefined): void {
  switch (message?.type) {
    case "flowMap":
      renderFlowMap(root, message.result, post);
      break;
    case "empty":
      renderMessage(root, message.text ?? "Open a behavior definition to see its flow map.");
      break;
    case "theme":
      document.body.classList.toggle("dark", message.dark);
      document.body.classList.toggle("light", !message.dark);
      break;
    default:
      break;
  }
}

window.rapLensReceive = receive;
window.addEventListener("message", (event) => receive(event.data as HostMessage | null | undefined));
renderMessage(root, "Open a behavior definition to see its flow map.");
post({ type: "ready" });
