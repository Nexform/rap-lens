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

function receive(message: HostMessage): void {
  if (message?.type === "flowMap") {
    renderFlowMap(root, message.result, post);
  } else if (message?.type === "empty") {
    renderMessage(root, message.text ?? "Open a behavior definition to see its flow map.");
  } else if (message?.type === "theme") {
    document.body.classList.toggle("dark", message.dark);
    document.body.classList.toggle("light", !message.dark);
  }
}

window.rapLensReceive = receive;
window.addEventListener("message", (event) => receive(event.data as HostMessage));
renderMessage(root, "Open a behavior definition to see its flow map.");
post({ type: "ready" });
