// The flow map panel (ARCHITECTURE.md 4.6): the shared page of packages/webview in a webview panel, and
// the host side of its bridge, as FlowMapView.java is in Eclipse.
import { randomBytes } from "node:crypto";
import type { FlowLocation, FlowMapResult, FlowObject } from "@rap-lens/core";
import type { HostMessage, ViewMessage } from "@rap-lens/webview/messages";
import * as vscode from "vscode";

/** What the panel needs from the rest of the extension. */
export interface FlowMapHost {
  /** True for a document that has a flow map. */
  hasFlowMap(document: vscode.TextDocument): boolean;
  /** `rapLens/flowMap` of the server; `refresh` reads the objects that are not open again. */
  flowMap(uri: string, refresh: boolean): Promise<FlowMapResult | null>;
  /** The file that opens an object, found from the document `near`. */
  findObject(object: FlowObject, near: string): Promise<vscode.Uri | undefined>;
  log(line: string): void;
}

export const FLOW_MAP_VIEW = "rapLens.flowMap";

/** Shows the flow map of the behavior definition in the active editor, in one panel beside the editors. */
export class FlowMapPanel implements vscode.WebviewPanelSerializer, vscode.Disposable {
  private panel: vscode.WebviewPanel | undefined;
  private pageReady = false;
  /** The behavior definition on the map, and the column of its editor, where links open. */
  private target: { uri: string; column: vscode.ViewColumn | undefined } | undefined;
  private requests = 0;

  constructor(
    private readonly extensionUri: vscode.Uri,
    private readonly host: FlowMapHost,
  ) {}

  /** Opens the panel, or brings it to the front, with the map of the active editor. */
  async show(): Promise<void> {
    this.follow(vscode.window.activeTextEditor);
    if (this.panel) {
      this.panel.reveal(undefined, true);
      return;
    }
    // Kept alive while hidden, so that the map keeps its filter and pins, as the view in Eclipse does.
    await this.fill(
      vscode.window.createWebviewPanel(
        FLOW_MAP_VIEW,
        "RAP Flow Map",
        { viewColumn: vscode.ViewColumn.Beside, preserveFocus: true },
        { enableScripts: true, retainContextWhenHidden: true, localResourceRoots: [] },
      ),
    );
  }

  /** VS Code has reopened its window, with the panel and its options as they were. */
  async deserializeWebviewPanel(panel: vscode.WebviewPanel): Promise<void> {
    if (this.panel) {
      panel.dispose();
      return;
    }
    await this.fill(panel);
  }

  private async fill(panel: vscode.WebviewPanel): Promise<void> {
    this.panel = panel;
    this.pageReady = false;
    if (!this.target) {
      vscode.window.visibleTextEditors.forEach((editor) => this.follow(editor));
    }
    const subscriptions = vscode.Disposable.from(
      panel.webview.onDidReceiveMessage((message: ViewMessage | undefined) => this.receive(message)),
      vscode.window.onDidChangeActiveTextEditor((editor) => this.follow(editor)),
      vscode.window.onDidChangeActiveColorTheme(() => this.postTheme()),
    );
    panel.onDidDispose(() => {
      subscriptions.dispose();
      this.panel = undefined;
      this.pageReady = false;
    });
    panel.iconPath = vscode.Uri.joinPath(this.extensionUri, "images", "icon.png");
    panel.webview.html = await this.page();
  }

  /** An analysis of `uri` has ended: its map may have changed. */
  analyzed(uri: string): void {
    if (uri === this.target?.uri) {
      void this.load(false);
    }
  }

  dispose(): void {
    this.panel?.dispose();
  }

  /** Switches the map to the behavior definition in the editor; other editors leave it as it is. */
  private follow(editor: vscode.TextEditor | undefined): void {
    if (editor && this.host.hasFlowMap(editor.document)) {
      this.target = { uri: editor.document.uri.toString(), column: editor.viewColumn };
      void this.load(false);
    }
  }

  /** The shared bundle, inlined into one page that loads nothing; only scripts and styles with its nonce run. */
  private async page(): Promise<string> {
    const decoder = new TextDecoder();
    const read = async (file: string) =>
      decoder.decode(
        await vscode.workspace.fs.readFile(vscode.Uri.joinPath(this.extensionUri, "dist", "web", file)),
      );
    const [style, script] = await Promise.all([read("flowmap.css"), read("flowmap.js")]);
    const nonce = randomBytes(16).toString("base64");
    return (
      '<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8">' +
      `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}';">` +
      `<style nonce="${nonce}">${style}</style></head>` +
      `<body><div id="app"></div><script nonce="${nonce}">${script}</script></body></html>`
    );
  }

  /** A message of the page: ready, refresh or reveal. Others, from a newer page, are ignored. */
  private receive(message: ViewMessage | undefined): void {
    switch (message?.type) {
      case "ready":
        this.pageReady = true;
        this.postTheme();
        void this.load(false);
        break;
      case "refresh":
        void this.load(true);
        break;
      case "reveal":
        void this.reveal(message.location);
        break;
      default:
        break;
    }
  }

  private async load(refresh: boolean): Promise<void> {
    if (!this.pageReady) {
      return;
    }
    const uri = this.target?.uri;
    if (uri === undefined) {
      this.post({ type: "empty" });
      return;
    }
    // Only the answer to the last request is shown: an earlier one may be for another BDEF.
    const request = ++this.requests;
    this.post({ type: "loading", uri });
    let message: HostMessage;
    try {
      const result = await this.host.flowMap(uri, refresh);
      message = result ? { type: "flowMap", result } : { type: "empty" };
    } catch (error) {
      message = { type: "empty", text: `RAP Lens could not build the flow map: ${messageOf(error)}` };
    }
    if (request === this.requests) {
      this.post(message);
    }
  }

  /**
   * Opens what a click on the map points at, in a tab of its own beside the BDEF (`preview: false`): the
   * object the place names if its file is found, otherwise the place.
   */
  private async reveal(location: FlowLocation): Promise<void> {
    const options = { viewColumn: this.target?.column ?? vscode.ViewColumn.One, preview: false };
    try {
      const file = location.object && (await this.host.findObject(location.object, location.uri));
      if (file) {
        await vscode.window.showTextDocument(file, options);
        return;
      }
      const uri = vscode.Uri.parse(location.uri);
      const { start, end } = location.range;
      await vscode.window.showTextDocument(uri, {
        ...options,
        selection: new vscode.Range(start.line, start.character, end.line, end.character),
      });
      if (location.object) {
        this.warn(notFound(location.object, uri));
      }
    } catch (error) {
      this.warn(`RAP Lens cannot open ${location.uri}: ${messageOf(error)}`);
    }
  }

  /** A click did not lead where it points. The log alone would not tell the user. */
  private warn(message: string): void {
    this.host.log(message);
    void vscode.window.showWarningMessage(message);
  }

  private postTheme(): void {
    const kind = vscode.window.activeColorTheme.kind;
    this.post({
      type: "theme",
      dark: kind === vscode.ColorThemeKind.Dark || kind === vscode.ColorThemeKind.HighContrast,
    });
  }

  private post(message: HostMessage): void {
    void this.panel?.webview.postMessage(message);
  }
}

/** Outside a workspace folder, the search has no more than the folder of the file that names the object. */
function notFound({ type, name }: FlowObject, namedIn: vscode.Uri): string {
  const message = `RAP Lens found no file for ${type} ${name.toUpperCase()}.`;
  return vscode.workspace.getWorkspaceFolder(namedIn)
    ? message
    : `${message} Only the folder of this file was searched: open the folder that holds all objects.`;
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
