// End-to-end tests of the packaged extension. scripts/test-vscode.mjs runs them in the extension host of a
// real VS Code, beside the stand-in for ADT. They see what a user sees: problems, hover, tabs and the page
// of the flow map.
import assert from "node:assert/strict";
import * as vscode from "vscode";
import type { System } from "./adt";
import { canSeePages, inFlowMap } from "./page";

const TIMEOUT_MS = 30_000;

/** What `look` returns, as soon as it returns something: an answer follows an edit or a click after a moment. */
async function until<T>(what: string, look: () => T | Thenable<T>): Promise<NonNullable<T>> {
  for (const end = Date.now() + TIMEOUT_MS; Date.now() < end;) {
    const found = await look();
    if (found) {
      return found;
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  assert.fail(`not seen within ${TIMEOUT_MS / 1000} seconds: ${what}`);
}

const isOpen = (editor: vscode.TextEditor | undefined, uri: vscode.Uri): editor is vscode.TextEditor =>
  editor?.document.uri.toString() === uri.toString();

/** Opens a file as one click in the Explorer does, in a preview tab. */
async function open(uri: vscode.Uri): Promise<vscode.TextEditor> {
  await vscode.commands.executeCommand("vscode.open", uri);
  return until(`an editor for ${uri.path}`, () => {
    const editor = vscode.window.activeTextEditor;
    return isOpen(editor, uri) ? editor : undefined;
  });
}

/** Waits until the hover over the first place of `element` says `expected`: at the latest when all is read. */
async function hover({ document }: vscode.TextEditor, element: string, expected: string): Promise<void> {
  const position = document.positionAt(document.getText().indexOf(element));
  await until(`"${expected}" in the hover of ${element}`, async () => {
    const hovers = await vscode.commands.executeCommand<vscode.Hover[]>(
      "vscode.executeHoverProvider",
      document.uri,
      position,
    );
    return hovers
      .flatMap(({ contents }) => contents)
      .some((content) => content instanceof vscode.MarkdownString && content.value.includes(expected));
  });
}

/** The rules that report in a document. */
const rulesAt = (uri: vscode.Uri): string[] =>
  vscode.languages
    .getDiagnostics(uri)
    .filter(({ source }) => source === "rap-lens")
    .map(({ code }) => String(typeof code === "object" ? code.value : code));

const tabOf = (matches: (input: unknown) => boolean): vscode.Tab | undefined =>
  vscode.window.tabGroups.all.flatMap(({ tabs }) => tabs).find(({ input }) => matches(input));

type Tests = Record<string, (system: System) => Promise<void>>;

const tests: Tests = {
  "links the handlers of a behavior pool in another package": async (system) => {
    const editor = await open(system.file("z_r_rl_travel.bdef.abdl"));
    assert.equal(editor.document.languageId, "plaintext");
    await hover(editor, "calculateTotalPrice", "Handler: `lhc_travel` method");
  },

  "takes the properties of a projected action from the base": async (system) => {
    const editor = await open(system.file("z_c_rl_travel.bdef.abdl"));
    await hover(editor, "acceptTravel", "features: instance");
  },

  "finds the base of an extension behind its interface": async (system) => {
    const editor = await open(system.file("z_x_rl_travel.bdef.abdl"));
    await hover(editor, "zzSetRegion", "Handler: `lhc_travel` method");
    const base = system.file("z_r_rl_travel.bdef.abdl").path;
    await until("a read of the base", () =>
      system.requests.some((request) => request === `readFile ${base}`),
    );
  },

  "reads an object of a namespace": async (system) => {
    const editor = await open(system.file("(nxf)r_rl_order.bdef.abdl"));
    await hover(editor, "release", "Handler: `lhc_order` method");
  },

  "reads no object while the setting is off": async (system) => {
    const uri = system.file("(nxf)r_rl_order.bdef.abdl");
    const setting = vscode.workspace.getConfiguration("rapLens");
    await setting.update("readObjects", false, vscode.ConfigurationTarget.Global);
    try {
      const before = system.requests.length;
      await hover(await open(uri), "release", "Handler: not known; open `/NXF/BP_RL_ORDER`");
      const read = system.requests.slice(before).filter((request) => request.startsWith("readFile"));
      assert.deepEqual([...new Set(read)], [`readFile ${uri.path}`]);
    } finally {
      await setting.update("readObjects", undefined, vscode.ConfigurationTarget.Global);
    }
  },

  "works on a local abapGit folder": async () => {
    const folder = vscode.workspace.workspaceFolders?.find(({ uri }) => uri.scheme === "file");
    assert.ok(folder);
    const editor = await open(vscode.Uri.joinPath(folder.uri, "z_r_rl_order.bdef.asbdef"));
    await hover(editor, "release", "Handler: `lhc_order` method");
  },

  "reports on text that is not saved": async (system) => {
    const editor = await open(system.file("z_r_rl_travel.bdef.abdl"));
    const { document } = editor;
    const entry = "validation validateCurrency;";
    const start = document.positionAt(document.getText().indexOf(entry));
    await editor.edit((edit) => edit.delete(new vscode.Range(start, start.translate(0, entry.length))));
    await until("RAP001 in the problems", () => rulesAt(document.uri).includes("RAP001"));
    await vscode.commands.executeCommand("undo");
    await until("no problem after undo", () => rulesAt(document.uri).length === 0);
  },

  "shows the flow map beside the editor": async (system) => {
    const { viewColumn } = await open(system.file("z_r_rl_travel.bdef.abdl"));
    await vscode.commands.executeCommand("rapLens.showFlowMap");
    const map = await until("the tab of the flow map", () =>
      tabOf((input) => input instanceof vscode.TabInputWebview && input.viewType.endsWith("rapLens.flowMap")),
    );
    assert.notEqual(map.group.viewColumn, viewColumn);
  },
};

const pageTests: Tests = {
  "opens a link of the flow map in a tab of its own": async (system) => {
    const { document } = await open(system.file("z_r_rl_travel.bdef.abdl"));
    await vscode.commands.executeCommand("rapLens.showFlowMap");
    await until("the card of a determination", () =>
      inFlowMap((page) => page.querySelector(".kind-determination") !== null),
    );
    await inFlowMap((page) =>
      Array.from(page.querySelectorAll<HTMLElement>(".kind-determination .handler"))
        .find((link) => /calculatetotalprice/i.test(link.textContent))
        ?.click(),
    );
    const pool = system.file("z_bp_rl_travel.clas.implementations.abap");
    await until("the handler method in the behavior pool", () => {
      const editor = vscode.window.activeTextEditor;
      return (
        isOpen(editor, pool) &&
        /^ *METHOD calculatetotalprice\./i.test(editor.document.lineAt(editor.selection.active).text)
      );
    });
    const isBdef = (input: unknown) =>
      input instanceof vscode.TabInputText && input.uri.toString() === document.uri.toString();
    assert.ok(tabOf(isBdef), "the link closed the behavior definition");
  },

  "shows where an object is named if there is no file for it": async (system) => {
    const { document } = await open(system.file("z_r_rl_travel.bdef.abdl"));
    await vscode.commands.executeCommand("rapLens.showFlowMap");
    await until("the click on the persistent table", () =>
      inFlowMap((page) => {
        const table = Array.from(page.querySelectorAll<HTMLElement>(".characteristic")).find((link) =>
          link.textContent.startsWith("persistent table"),
        );
        table?.click();
        return table !== undefined;
      }),
    );
    await until("the name of the table in the behavior definition", () => {
      const editor = vscode.window.activeTextEditor;
      return isOpen(editor, document.uri) && document.getText(editor.selection) === "z_rl_travel";
    });
  },

  "follows the behavior definition in the editor": async (system) => {
    await open(system.file("z_r_rl_travel.bdef.abdl"));
    await vscode.commands.executeCommand("rapLens.showFlowMap");
    await open(system.file("z_c_rl_travel.bdef.abdl"));
    await until("the map of the projection", () =>
      inFlowMap((page) => page.querySelector(".base-entity")?.textContent === "Z_R_RL_TRAVEL"),
    );
    await inFlowMap((page) => page.querySelector<HTMLElement>(".characteristic")?.click());
    const view = system.file("z_c_rl_travel.ddls.acds");
    await until("the data definition", () => isOpen(vscode.window.activeTextEditor, view));
  },
};

/** After all of them: what RAP Lens must never do. */
const lastTest: Tests = {
  "wrote nothing to the system": (system) => {
    const isRead = (request: string) => /^(stat|readDirectory|readFile) /.test(request);
    assert.deepEqual(
      system.requests.filter((request) => !isRead(request)),
      [],
    );
    return Promise.resolve();
  },
};

/** Called by VS Code. The run fails if a test fails, after all of them. */
export async function run(): Promise<void> {
  const system = await vscode.extensions.getExtension<System>("nexform-consulting.rap-lens-e2e")?.activate();
  assert.ok(system, "the stand-in for ADT is missing");
  console.log(`VS Code ${vscode.version}, Node ${process.version}`);
  let failed = 0;
  for (const [name, test] of Object.entries({ ...tests, ...pageTests, ...lastTest })) {
    if (name in pageTests && !canSeePages) {
      console.log(`skipped ${name}`);
      continue;
    }
    const started = Date.now();
    try {
      await test(system);
      console.log(`ok      ${name} (${Date.now() - started} ms)`);
    } catch (error) {
      failed++;
      console.error(`FAILED  ${name}: ${String(error)}`);
    }
    await vscode.commands.executeCommand("workbench.action.closeAllEditors");
  }
  assert.equal(failed, 0, `${failed} failed`);
}
