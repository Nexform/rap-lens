// The page of the flow map as the user has it on the screen. The API of VS Code does not show what a webview
// holds, so the tests look at it through the DevTools protocol of VS Code itself.

/** Set by scripts/test-vscode.mjs, which starts VS Code with this port. */
const PORT = process.env.RAP_LENS_DEVTOOLS_PORT;

/** The extension host of an old VS Code runs on a Node without WebSocket. */
export const canSeePages = PORT !== undefined && typeof WebSocket !== "undefined";

interface Target {
  url: string;
  webSocketDebuggerUrl: string;
}

/** Runs a function in the page and returns its result. It gets the document and must not use anything else. */
export async function inFlowMap<T>(look: (page: Document) => T): Promise<T | undefined> {
  const response = await fetch(`http://127.0.0.1:${PORT}/json/list`);
  const targets = (await response.json()) as Target[];
  const target = targets.find(
    ({ url }) => url.startsWith("vscode-webview:") && url.includes("nexform-consulting.rap-lens"),
  );
  // VS Code shows the page of an extension in a frame of its own page.
  const expression = `(() => {
    const page = document.getElementById("active-frame")?.contentDocument;
    return page ? (${look.toString()})(page) : undefined;
  })()`;
  return target && ((await evaluate(target.webSocketDebuggerUrl, expression)) as T | undefined);
}

function evaluate(url: string, expression: string): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(url);
    socket.onopen = () =>
      socket.send(
        JSON.stringify({ id: 1, method: "Runtime.evaluate", params: { expression, returnByValue: true } }),
      );
    socket.onerror = () => reject(new Error(`no connection to ${url}`));
    socket.onmessage = ({ data }) => {
      socket.close();
      const { result } = JSON.parse(String(data)) as {
        result: { result: { value?: unknown }; exceptionDetails?: { exception?: { description?: string } } };
      };
      if (result.exceptionDetails) {
        reject(new Error(`in the page: ${result.exceptionDetails.exception?.description}`));
      } else {
        resolve(result.result.value);
      }
    };
  });
}
