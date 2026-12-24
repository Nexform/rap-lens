# RAP Lens architecture

Status: sections 1 to 7 describe the design. Core, server, webview, CLI and
both clients are built as described; the Eclipse client is released, the
VS Code client is in preview. Section 8 is the host spike plan and section
9 records its results: the Eclipse spikes (B1 to B9, C1 to C7), the VS
Code spike (A1 to A8) and the end-to-end tests of both clients.

## 1. What RAP Lens is

RAP Lens reads a RAP business object (behavior definition plus behavior
pool) and shows two things inside the IDE:

- A flow map: which determinations and validations run, on which trigger
  and in which phase (interaction, save, draft Prepare), plus operations,
  actions, side effects, feature control, numbering, the save option and
  business events.
- RAP-specific lint with stable rule IDs (RAP001, RAP002, ...).

Hosts: SAP's ABAP Development Tools (ADT) for VS Code, ADT for Eclipse, and
local abapGit folders through a CLI.

Constraints behind every decision below:

- Read-only. RAP Lens writes nothing to SAP, holds no SAP credentials and
  opens no network connection of its own. It sees what the host IDE
  already shows the developer. In Eclipse it also reads the objects that
  an open behavior definition refers to, through ADT's own session, with
  the developer's authorizations and with GET requests only (4.7). That
  can be switched off.
- No telemetry and no backend install.
- No client code or system data in this repository. Fixtures are synthetic
  or public SAP samples with their license noted.

Not in scope: writing to SAP, auto-fixes. Every type of BDEF is mapped. Of
a projection or an interface the map shows what it exposes, and what it
leaves out of its base. Of an extension it shows what is added, and does
not merge that with what is extended. An abstract BDEF has no flow: the map
shows the structure that it describes.

## 2. Overview

```
   VS Code + ADT              Eclipse + ADT              abapGit folder / CI
 +--------------------+     +----------------------+     +------------------+
 | clients/vscode     |     | clients/eclipse      |     | packages/cli     |
 | LSP client,        |     | editor glue,         |     | reads files,     |
 | webview panel      |     | markers, SWT Browser |     | SARIF / JSON     |
 +---------+----------+     +-----------+----------+     +--------+---------+
           |                            |                         |
           +-------------+--------------+                         |
           |                            |                         |
           | LSP (stdio)                | host bridge             |
           v                            v                         |
 +--------------------+     +----------------------+              |
 | packages/server    |     | packages/webview     |              |
 | one Node bundle    |     | one UI bundle        |              |
 +---------+----------+     +----------------------+              |
           |                                                      |
           v                                                      v
 +------------------------------------------------------------------------+
 | packages/core                                                          |
 | BDEF parser -> BO model -> rules -> graph; ABAP via @abaplint/core     |
 | no IDE imports, no I/O                                                 |
 +------------------------------------------------------------------------+
```

Both IDEs run the same `server.cjs` and the same webview bundle, built once.
The clients only connect the host to these shared pieces.

## 3. Repository layout

```
packages/core       BDEF parser, BO model, rules, graph (pure TypeScript)
packages/server     language server over core, bundled to one file
packages/webview    flow-map UI bundle and host bridge
packages/cli        CLI for abapGit folders and CI
clients/vscode      VS Code extension (TypeScript)
clients/eclipse     Eclipse plug-in, feature and p2 site (Java, Tycho)
docs/rules          one page per rule: docs/rules/RAP001.md, ...
```

Rule fixtures live next to the tests in
`packages/core/test/fixtures/<RULE_ID>/` with positive and negative cases.

## 4. Packages

### 4.1 packages/core

- Input is in-memory source text with the URI the host knows it by. Core
  derives the object behind a URI (see 4.2) and does no I/O: it never opens
  a path or a URI.
- Tolerant BDEF parser. It recovers from syntax errors and keeps a source
  range on every node, so diagnostics and flow-map links point at the right
  line. A BDEF that is being edited is broken most of the time, so the
  parser must still return everything it understood. @abaplint/core has a
  BDEF parser, but it is strict: checked with 2.120.145, a single syntax
  error returns no tree, only a fallback list of entity names.
- Behavior pool via @abaplint/core. It splits the class includes into
  statements; core extracts the classes that inherit from the RAP handler
  and saver classes and their method declarations (FOR DETERMINE, FOR
  VALIDATE, FOR MODIFY ... ACTION | CREATE | UPDATE | DELETE, FOR INSTANCE
  FEATURES, FOR NUMBERING, FOR LOCK, FOR READ, ...), the statements of
  every method of these classes with the EML READ and MODIFY statements
  among them, and the RAISE ENTITY EVENT statements of every class in the
  include. A rule reads a statement as text without its literals, so a
  word in a message is not taken for code. Test methods and event handlers
  are declared with FOR as well and are not handlers. Checked with 2.120.145 on
  a synthetic pool: these declarations parse with no unknown statements.
  The last result per include is kept, because parsing ABAP is the slowest
  step and most analyses follow an edit of the BDEF only.
- BO model: entities and aliases, implementation classes, operations,
  determinations, validations, actions, side effects, feature control,
  draft actions, numbering and the save option, each with its source range.
- Rules are pure functions from model to findings. Each rule has an ID, a
  title, a default severity, a rationale, `docs/rules/<ID>.md`, fixtures,
  and can be suppressed with a BDEF comment: `// rap-lens-disable-next-line
  RAP001` for the next line, `// rap-lens-disable RAP001` for the BDEF.
- Graph: model to `FlowGraph` (nodes, edges, source ranges and unresolved
  references), with a `schemaVersion` field.
- RAP semantics follow SAP's RAP documentation. Anything uncertain is
  marked "verify in ADT" and checked on a real system before a rule ships.

Where things are in `packages/core/src`, in the order the data flows:

| Module | What it does |
| --- | --- |
| `source.ts` | Which object a URI stands for; the lookup that hands sources to an analysis. |
| `bdef/lexer.ts`, `bdef/statements.ts` | Text to tokens to generic statements (`head ;` or `head { ... }`), with recovery. |
| `bdef/elements.ts` | One small parser function per kind of statement in an entity body. |
| `bdef/parser.ts`, `bdef/ast.ts` | Header and entities; the syntax tree. |
| `abap/pool.ts`, `abap/statement.ts` | Handler, saver and helper methods of a behavior pool include with their statements, and its RAISE ENTITY EVENT. |
| `abap/eml.ts` | EML READ and MODIFY statements: entity, operations, fields, actions, IN LOCAL MODE. |
| `model.ts` | The business object: the BDEF linked to its pools, and for a projection, an interface or an extension to its base. |
| `effects.ts` | What the EML MODIFY statements of handlers set off: determinations, validations, actions. |
| `rules/` | One file per rule; `index.ts` runs them and applies suppression comments. |
| `graph/nodes.ts`, `edges.ts`, `fields.ts`, `projection.ts` | What the flow map shows: cards, relations, the field list, what a projection or an interface leaves out. |
| `graph/index.ts`, `graph/types.ts` | The assembly, and the `FlowGraph` that server, CLI and UI share. |
| `analyze.ts` | The one entry point: source and lookup in, business object, findings and graph out. |

### 4.2 Object names and file names

Three naming schemes exist, and @abaplint/core knows only one of them.
Core maps every scheme to one identity in a single place
(`identifyDocument`): the object type, the candidate object names and the
scope inside which documents see each other.

| Part                         | ADT for VS Code (AFF)              | abapGit                        |
| ---------------------------- | ---------------------------------- | ------------------------------ |
| BDEF source                  | `<name>.bdef.abdl`                 | `<name>.bdef.asbdef`           |
| Class main include           | `<name>.clas.abap`                 | `<name>.clas.abap`             |
| Local type definitions       | `<name>.clas.definitions.abap`     | `<name>.clas.locals_def.abap`  |
| Local implementations        | `<name>.clas.implementations.abap` | `<name>.clas.locals_imp.abap`  |
| Single local include         | `<name>.clas.locals.abap`          | -                              |
| Test classes                 | `<name>.clas.testclasses.abap`     | `<name>.clas.testclasses.abap` |
| Data definition              | `<name>.ddls.acds`                 | `<name>.ddls.asddls`           |
| Database table               | `<name>.tabl.ddic`                 | `<name>.tabl.xml`              |
| Namespace `/DMO/X`           | `(dmo)x`                           | `#dmo#x`                       |

ADT for Eclipse keeps each open object as an `IFile` in its semantic file
system (B1). A BDEF is
`semanticfs:/<project>/.adt/wbobj2/bo/bdef/<name>/<name>.asbdef`, with the
name in lower case. Each include of a class is a file of its own below a
folder that carries the class name; core matches a class by that name in
the path, so it does not depend on the names of the include files.

- ADT for VS Code uses the AFF column (A3 in 9). A document there has the
  URI `abap:/repotree-v1/<dest>/<folders>/<OBJECT>/<file>`: one workspace
  folder per system, then the folders of its Explorer tree, one folder per
  object below folders per object type. A `.json` file with the object's
  metadata sits beside each source, and a database table is
  `<name>.tabl.ddic`. Core gives neither an identity; `opensObject` knows
  the file of a table, for the links of the flow map (4.6).
- @abaplint/core 2.120.145 recognizes `.asbdef` and `.clas.locals_imp.abap`
  and does not parse `.bdef.abdl`. Core parses BDEFs itself and hands every
  class include to abaplint under one abapGit file name, whatever the host
  calls it.
- Object identity of an opened document comes from its URI: from the file
  name for abapGit and AFF, from the semantic file system path in Eclipse
  (B1).
- A source that the Eclipse client reads through ADT carries the URI
  `adt://<project><resource>`, with the ADT resource of 9 (C4), for
  example `adt://<project>/sap/bc/adt/oo/classes/<name>/includes/implementations`.
  The server does not need an identity for it: it is the answer to a
  question by type and name.

### 4.3 packages/server

- Built on vscode-languageserver, talks LSP over stdio, bundled by esbuild
  into one `server.cjs` used by both IDEs.
- Standard LSP: `initialize`, `textDocument/didOpen`, `didChange`,
  `didClose`, `publishDiagnostics`, `hover`.
- Custom requests and notifications:
  - `rapLens/flowMap`, client to server. Params `{ uri, refresh? }`.
    Result `{ graph, findings }` or `null`.
  - `rapLens/analyzed`, server to client, a notification. Params `{ uri }`:
    an analysis of the open BDEF `uri` has ended and its diagnostics are
    published, so its flow map may have changed. A client gets it only if
    it sets `capabilities.experimental.rapLens.analyzed` to `true` in
    `initialize`; others would log it as an unknown method. The Eclipse
    client does not set it yet and refreshes its map on the diagnostics of
    the BDEF.
  - `rapLens/readObject`, server to client. Params
    `{ type, name, near }`, where `type` is `CLAS`, `DDLS` or `BDEF` and
    `near` is the URI of the document that needs it. Result: a list of
    `{ uri, text }`, one per source of the object that the client can
    reach and that is not open. The server asks by identity and each client
    maps that to its host; core finds the handler classes in whatever comes
    back. An empty list or `null` means "nothing more reachable here". An
    object without any source, open or read, is marked as unresolved in the
    graph and no error is raised.
  - A projection needs two more objects than its class: its projection
    views (`DDLS`), whose `as projection on` names the base, and the base
    BDEF. An interface is built the same way, without a class. An
    extension names the interface that it uses, and what it extends is
    behind that interface: interface, view, base BDEF. Each is only known
    after the one before, so an analysis runs in up to four rounds:
    analyze, ask for what was missing, analyze again.
- Clients synchronize every ABAP source that is open, not only BDEFs. An
  object can be open in part, for example a class with only its global
  class include open. So the server asks `readObject` for every object an
  analysis needs, takes the open sources from its documents, with their
  unsaved edits, and adds what the client answers. The client leaves out
  what is open. A source that comes back under the URI of an open document
  is ignored, so the open text wins even then; a client whose reads and
  open documents share URIs, such as one that reads the files it opens,
  need not filter. A client with URIs of its own for what it reads, such as
  `adt://` in Eclipse (4.2), still leaves out what is open, because only it
  knows which of its open documents a read stands for. Its answer is kept
  per BDEF until a document that can belong to the object opens or closes;
  an answer that was on its way while that happened is dropped and asked
  for again.
- The server records what each analysis asked for, and a change of a source
  re-analyzes only the open BDEFs that asked for it: as a class, as a
  projection view or as a base BDEF.
- Documents see each other only inside one scope: one ABAP project in
  Eclipse.
- The server never reads disk or network. Its only inputs are the text from
  `didOpen` and `didChange` and the results of `rapLens/readObject`.
  Objects read with `readObject` are read again when the flow map is
  refreshed with `refresh`.

### 4.4 packages/webview

- One bundle (script and style) loaded by both IDEs, no network access:
  the page sets a strict Content Security Policy with no remote sources.
- Small host bridge, the only host-specific seam in the UI:
  - host to view: `loading { uri }`, `flowMap { result }`,
    `empty { text? }`, `theme { dark }`. `loading` precedes every answer:
    the page says that it is reading if the answer takes a moment and the
    map of another BDEF, or none, is on it.
  - view to host: `ready`, `refresh`, `reveal { location }`. A location
    is `{ uri, range, object? }`. `object` is `{ type, name }` with the
    type `CLAS`, `DDLS`, `BDEF` or `TABL`, and is set if the text at that
    place names an object: a table, the data definition of an entity, the
    implementation class. A host that can open objects opens it; any other
    host shows the place, from where the IDE's own navigation leads on.
- VS Code implements the bridge with `acquireVsCodeApi().postMessage`,
  Eclipse with `BrowserFunction` and `Browser.execute`.
- No graph layout library. The map is plain DOM: one lane per phase, one
  card per element, relations as rows on the cards and as highlighting.
- The map is rendered anew for every result, which arrives after every
  edit of the BDEF. What the user has set up is kept in a small state per
  view and behavior definition (`state.ts`): the pinned card, the filter
  text, what is folded. Each render applies it again, and puts the keyboard
  focus back where it was.
- Modules: `render.ts` assembles a map from `topbar.ts`, `entity.ts`,
  `lanes.ts` and `card.ts`. `selection.ts`, `filter.ts` and `collapse.ts`
  each own one kind of interaction. `view.ts` is what all of them share
  while one result is rendered.

### 4.5 packages/cli

- The only component that reads files itself: it walks an abapGit folder,
  runs core, and writes text, JSON, SARIF 2.1.0 or annotations of GitHub
  Actions (`formats.ts`).
- Exit code depends on a severity threshold, for use in CI.
- `action.yml` in the root of the repository makes it a GitHub Action, a
  composite one: it installs only what the CLI needs, builds the bundle and
  runs it. So no bundle is committed, and the action is always the code of
  its tag. CI runs the action on fixtures, on Linux and Windows.

### 4.6 clients/vscode

The decisions below follow from spike A (A1 to A8 in 9).

- vscode-languageclient starts `server.cjs` on the extension host's own
  Node, so the developer needs no Node install. The extension activates
  after startup and starts the server with the first BDEF that opens, as
  the Eclipse client does. It has no `workspaceContains` activation: that
  would have VS Code search the file system of ADT for VS Code.
- Documents are selected by file name, in both naming schemes of 4.2, in
  the `abap` file system of ADT for VS Code and in local files:
  `*.bdef.abdl` and `*.bdef.asbdef`, `*.clas*.abap`, `*.ddls.acds` and
  `*.ddls.asddls`. ADT for VS Code has no language ID for a BDEF and opens
  it as `plaintext` (A2), so a selector by language would miss it.
- The extension declares that it runs in restricted and in virtual
  workspaces: it only reads, and the workspace of ADT for VS Code is a
  virtual file system.
- `rapLens/readObject` resolves objects through `vscode.workspace.fs` only.
  ADT for VS Code exports no API (A5), and `workspace.findFiles` does not
  answer for its file system (A4). The client first lists the folders
  from the workspace folder that holds `near` down to the folder of
  `near`, as the Explorer does: ADT for VS Code took 25 s to fail on the
  folder of a BDEF that it had reopened before any folder above it was
  listed (9). Then it lists one folder after the other, within a time limit
  that starts after the walk down: first a folder with the name of the
  object, then the folders in which ADT keeps the objects of its type
  (`Source Code Library/Classes`, ...), then the rest from the folder of
  `near` upwards, and last the folders for other types and other objects.
  So a package costs three listings, however many objects it holds, the
  package comes before other packages and the System Library, and no other
  system is searched. The names of ADT's folders only set the order: with
  others the search needs more listings, and still leaves the folders of
  other objects to the end once it has seen one of them. It reads only the
  local definitions and implementations of a class, in parallel, leaves
  out what is open, and keeps folder listings for a short
  time. Each request leaves one line in the output RAP Lens, with its time
  and folder listings. The setting `rapLens.readObjects` switches reading
  off, as the preference in Eclipse does (4.7); the server then sees
  nothing that is not open, and links of the flow map still open objects,
  since they follow a click.
- The flow map is a webview panel beside the editors, opened by the
  command Show RAP Flow Map, also on the title bar of a BDEF editor. It
  shows the page of packages/webview, inlined with a nonce for its one
  script and one style, and stays alive while hidden, so that it keeps its
  filter and pins as the view in Eclipse does. It follows the BDEF in the
  active editor and reloads on `rapLens/analyzed` (4.3), which the client
  declares in `initialize`; the diagnostics stay with
  vscode-languageclient. Only the answer to the last request is shown.
  VS Code reopens the panel with its window and hands it to the extension
  (`WebviewPanelSerializer`); it then shows the BDEF of a visible editor.
  `reveal` opens with `window.showTextDocument` in the column of the BDEF,
  with a selection and `preview: false`: a BDEF opened with one click sits
  in a preview tab, which the next preview would replace and close (A7). A
  link to an object opens its file, found the same way as
  `rapLens/readObject` finds sources; core's `opensObject` names that file
  (4.2). If no file is found, the link shows the place that names the
  object.
- All host-specific URI and naming logic sits in one module,
  `src/objects.ts`, which works on a small file tree interface so that its
  tests run without VS Code. Which files hold the local types of a class is
  naming of 4.2 and lives in core (`isLocalTypesInclude`). ADT for VS Code
  is young (first release June 2026) and may change its folders.
- End-to-end tests (`test/e2e`, `npm run test:vscode`) run in the extension
  host of a real VS Code, with the packaged VSIX installed as a user
  installs it. ADT for VS Code cannot be part of them, so an extension
  stands in for it: `adt.ts` serves fixtures of core as the file system
  `abap`, with the folders, the file names and the manners that the spike
  saw (A1, A3 and "Also seen" in 9). The tests read diagnostics, hover and
  tabs through the API of VS Code, and the page of the flow map through
  the DevTools port of the VS Code they started. They show that the client
  works with an ADT that behaves as recorded in 9, not that ADT still
  does: that stays a check of the maintainer before each release.

### 4.7 clients/eclipse

- Java 21 bytecode, so the plug-in runs on Java 21 and 25. Maven Tycho
  builds the plug-in, a feature and a p2 update site.
- Target platform baseline: Eclipse 2026-06 (4.40), the oldest release ADT
  currently supports. Verified to install and run on Eclipse 2026-12 (4.42)
  with Java 25 and ADT 3.62.1 (B9).
- Editor integration is our own glue, not LSP4E (B3). ADT keeps every open
  source, including each include of a class, in a text file buffer below
  the project's `.adt` folder. The client follows file buffers
  (`IFileBufferListener`) and sends their documents to the server. For
  that it uses only the Eclipse text and resource API.
- Diagnostics are markers of our own problem marker type on the `IFile`
  behind the ADT editor. They show in the Problems view, the ruler and the
  ruler hover (B5).
- Flow map in a view with an SWT Browser (Edge on Windows), loading
  packages/webview from the plug-in; JavaScript calls Java through
  `BrowserFunction` (B8).
- Node runtime: the Wild Web Developer Node.js embedder, a p2 dependency
  (B7). The server starts with the first open BDEF and is shut down when
  the plug-in stops.
- `rapLens/readObject` is answered by reading through ADT (spike C, 9), so
  that opening the behavior definition is enough. Of a class the client
  reads the local definitions and the local implementations, of a data
  definition and of a behavior definition the source, each with
  `?version=inactive`: what an editor would show. It leaves out what is
  open as a file of the same project; ADT names those files after the
  object and the include (4.2). Requests go one after the other on a
  thread of their own.
- Reading has three conditions: the ADT bundles are there, ADT has a
  session for the project (RAP Lens never opens a logon dialog), and the
  preference "Read objects that are not open through ADT" is on, which is
  the default. Otherwise, and for an object the user may not read (HTTP
  403), the answer is empty and the object shows as unresolved, with a
  hint to open it.
- `reveal` for a document that is open selects the range in its editor.
  For a source that was read through ADT (`adt://`, 4.2) and for a
  location that names an object, the client asks ADT's navigation service
  to open the resource, with `#start=<line>,<column>` for a place in a
  source (C5). That follows a click and does not depend on the preference
  for reading. Once the editor is open, its file buffer reaches the server
  as a document and replaces what was read.
- ADT is an optional dependency of the plug-in, compiled against SAP's
  update site and never packaged. Every ADT call is in one class,
  `Adt.java`, which uses only packages that the ADT bundles export as API
  (C1). In an Eclipse without ADT, or with an ADT whose API differs, the
  first call fails with a `LinkageError`; the client then works from open
  editors only.
- ADT is not a build dependency, and ADT bundles are never redistributed.

## 5. Request flow

1. The developer opens a BDEF. The client sends `didOpen` with its text.
2. The server parses it and publishes BDEF-only diagnostics at once.
3. The server reads `implementation in class` from the BDEF and sends
   `rapLens/readObject` for the parts of the behavior pool it needs.
4. The client resolves each part through its host and returns the text or
   `null`.
5. The server parses the pool, cross-checks handlers against the BDEF and
   publishes the full diagnostics.
6. The developer opens the flow map. The client sends `rapLens/flowMap`,
   the webview renders the graph with unresolved parts marked, and a click
   on a node sends `reveal` to jump to the source.

## 6. Build, CI and release

- npm workspaces, TypeScript strict, esbuild, Vitest, ESLint and Prettier.
- `npm run build` produces `server.cjs` and the webview bundle once. The
  VSIX and the Eclipse plug-in copy the same files, so both IDEs ship
  identical server and UI code.
- CI on every pull request: check, lint, test and build, then `mvn verify`
  in `clients/eclipse` to build the p2 site, which is kept as a workflow
  artifact. The same job that builds the packages stages the server into
  `clients/vscode` and packages the VSIX with @vscode/vsce, on Linux and
  Windows; the Linux run checks what the VSIX contains and keeps it as a
  workflow artifact. Both run the end-to-end tests of 4.6 with it in the
  latest VS Code, the Linux run also in the oldest that the extension
  allows. `scripts/stage.mjs` stages for both clients, and
  `scripts/check-package.mjs` checks what the VSIX and the update site
  contain, in CI and in the release.
- One SemVer version for all packages and both clients, and one
  CHANGELOG.md. Publishing is done by the maintainer; the steps are in
  `docs/RELEASING.md`.
- The Eclipse update site is published by the workflow `release`, which
  only the maintainer starts, with a tag. It builds from the tag, creates a
  draft GitHub release with the update site as a zip file, and waits. After
  the maintainer has tested that zip file and approved the `github-pages`
  environment, the same build goes to GitHub Pages
  (`https://nexform.github.io/rap-lens/updates/`) and the release is
  published. The site holds the latest release; older ones stay as zip
  files in the GitHub releases. The plug-in and the feature are signed
  with the PGP key of Nexform Consulting (`tycho-gpg-plugin`, profile
  `sign`); pull requests sign with a throwaway key, and
  `scripts/check-p2-signatures.mjs` checks the signatures in both.
- The same run packages the VS Code extension and attaches it to the draft
  release as `rap-lens-vscode-x.y.z.vsix`; the notes give the SHA-256 of
  both files. After the maintainer has tested it and approved the
  environment `vscode-marketplaces`, the job `publish-vscode` publishes
  that file unchanged to the Visual Studio Marketplace (vsce) and to Open
  VSX (ovsx). Both registries trust this workflow in this environment
  (trusted publishing): they take a short-lived OIDC token of GitHub
  Actions, and no publishing token is stored anywhere.

## 7. Invariants and how they are enforced

- Core has no IDE imports and no I/O: ESLint `no-restricted-imports` in
  packages/core (`vscode*`, `fs`, `net`, `http*`, `child_process`).
- The server reads no disk and no network: the same ESLint rule in
  packages/server (`fs`, `node:fs`, `net`, `http`, `https`, `dns`,
  `child_process`).
- Read-only: no edit requests, so no `workspace/applyEdit` and no code
  actions in v1. An end-to-end test of the VS Code client fails if a write
  reaches the system (4.6).
- No telemetry: no telemetry dependency, and every new dependency is
  justified in one line in its pull request.
- Nothing of SAP is redistributed: CI fails if the update site contains a
  bundle of SAP. In the Eclipse client only `Adt.java` imports ADT
  packages.
- ASCII-only source files: a CI check for non-ASCII bytes.
- One version everywhere: a CI check that the package.json files,
  MANIFEST.MF, feature.xml and the pom.xml files carry the same version.
- One license text: the same check compares feature.xml with LICENSE.
- One code style: Prettier formats and checks TypeScript and Java.
- Types that hold at the seams: TypeScript with `noUncheckedIndexedAccess`
  and `exactOptionalPropertyTypes`, and the type-checked strict rule set of
  typescript-eslint. What comes from another process (the client's answer
  to `rapLens/readObject`, messages of the host to the UI) is typed
  `unknown` until it is checked. A `switch` without `default` must name
  every case, so a new kind of element cannot be forgotten in one place.
- Every rule has its documentation page and a positive and a negative
  fixture: a test fails otherwise.
- The packages are checked on Linux and on Windows.

## 8. Spike plan

The spike answers the host questions that shape clients/vscode and
clients/eclipse before any product code is written. Core, server, webview
and CLI do not depend on its answers.

### 8.1 Setup

- Two throwaway branches, `spike/vscode-adt` and `spike/eclipse-adt`. They
  are never merged. Only the findings come back, into section 9.
- A shared stub server on both branches: it logs every LSP message,
  publishes one diagnostic on line 1 of any BDEF, answers hover, and sends
  `rapLens/readObject` for the class named in `implementation in class`.
- From each branch a VSIX and a zipped p2 site are built and handed to the
  maintainer, who installs them on his systems.
- Test objects: one draft-enabled travel BO from SAP's ABAP Flight
  Reference Scenario (`/DMO/` namespace, so namespace naming gets tested)
  and one BO without a namespace in a sandbox package. Neither is committed.
  Findings use placeholders such as `<dest>`, `<package>`, `<object>`.
- Each report names the ADT version, IDE version and OS.
- Timebox: two test rounds per IDE. A question still open after that takes
  its fallback.

### 8.2 Spike A: ADT for VS Code

Extension `SAPSE.adt-vscode`, 1.2.x at the time of writing. Answered in
9: the spike ran on the branch `spike/vscode-adt-real` with the real
server and flow map, in place of the stub of 8.1.

- A1. Workspace URIs. URI scheme, authority and path shape of a BDEF and of
  its behavior pool, and how a package added to the workspace maps to that
  path. Check: a spike command logs `workspace.workspaceFolders` and the
  active document URI. Decides: the URI module in clients/vscode.
- A2. Language IDs. `document.languageId` of a BDEF and of a class include.
  Decides: the LSP document selector and the activation events.
- A3. File names. Confirm the AFF names in 4.2, including the single
  `.clas.locals.abap` case and `/DMO/` objects. Decides: the naming table.
- A4. Reading an object that is not open. Does `workspace.fs.readFile`
  return the behavior pool's implementations include without an editor
  open? Test three cases: same package, another package in the workspace,
  a package not in the workspace. Note the latency of a first and a
  repeated read. Decides: `readObject` in VS Code. Fallback: resolve only
  objects in workspace folders and show the rest as unresolved, with a
  hint to add the package.
- A5. ADT extension API. Does `extensions.getExtension("SAPSE.adt-vscode")`
  export anything, and is it documented? Decides: nothing unless it is
  documented; we do not use undocumented APIs.
- A6. Coexistence. Our diagnostic and hover appear next to ADT's own,
  without conflicts or duplicates; `didChange` arrives for unsaved edits.
  Decides: hover scope and text sync kind.
- A7. Webview and navigation. A webview panel opens beside an ADT editor
  and a click selects a BDEF line through `window.showTextDocument`. Check
  light and dark themes. Decides: the VS Code side of the host bridge.
- A8. Extension host. Both extensions run in the same local extension host,
  also on a corporate Windows machine. Remote setups (SSH, WSL, dev
  containers) are out of scope for v1. Decides: `extensionKind`.

Exit: A1 to A8 answered on one system; the stub diagnostic and hover are
visible on a BDEF; the behavior pool is read through `workspace.fs`, or the
reason why not is recorded with the chosen fallback.

### 8.3 Spike B: ADT for Eclipse

Known before the spike:

- ADT supports Eclipse 2026-06 (4.40), 2026-09 (4.41) and 2026-12 (4.42),
  on JRE 21 or 25; Eclipse 2026-09 and later require Java 25.
- LSP4E binds a language server to Eclipse content types and is built
  around the Generic Editor. ADT opens BDEFs in its own editors.
- Since Eclipse 4.35, SWT's Browser uses Edge (WebView2) by default on
  Windows.
- The ADT SDK is SAP's public API for extending ADT (navigation, search,
  markers on ABAP development objects) under SAP's own license.
- Wild Web Developer publishes a Node.js embedder
  (`org.eclipse.wildwebdeveloper.embedder.node`) with one fragment per
  platform.

Questions:

- B1. Editor and document. For an open BDEF and class include: the editor
  part class, its `ITextEditor` adapter, the `IDocument` from the document
  provider, the editor input type, and the `IFile` adapter and path, if
  any. Check: a spike part listener logs these. Decides: how the client
  gets text, change events and object identity.
- B2. Content types. Does ADT declare content types for BDEF and class
  sources, what are their IDs, and do they descend from
  `org.eclipse.core.runtime.text`? Check: Preferences > General > Content
  Types and the content description of the `IFile` from B1. Decides:
  whether LSP4E can bind at all.
- B3. LSP4E path. Is LSP4E already part of a stock ADT install (Help >
  About > Installation Details > Plug-ins, filter "lsp4e"), and which
  version? With a content type mapping to ADT's BDEF content type, does the
  stub server get `didOpen` and `didChange` when ADT opens and edits a
  BDEF? Do ADT's own features (highlighting, completion, hover, F2) stay
  intact?
- B4. Glue path. Our own part and document listeners on ADT editors, LSP4J
  to talk to the Node server over stdio, diagnostics written as our own
  markers. Here, hover content moves to the flow map, because the ADT
  editor's hover is not ours to extend.
  Decision rule for B3 and B4: LSP4E if B3 delivers `didOpen` and
  `didChange` for ADT editors without breaking ADT features; otherwise
  glue.
- B5. Markers. Can our plug-in create a custom problem marker on the
  resource behind an ADT editor so that it shows in the Problems view and
  the editor ruler? If there is no resource, does the ADT SDK marker API
  do it? Check: a dummy marker on line 1. Decides: the marker strategy.
- B6. Reading an object that is not open. In order of preference: (a) a
  public ADT SDK API that finds an object by name in the ABAP project and
  reads its source through ADT's existing session, so RAP Lens still holds
  no credentials; (b) a workspace resource, if ADT exposes sources as
  resources; (c) unresolved. Check against the ADT SDK Javadoc
  (com.sap.adt.core.apidoc); packages named `internal` are not used.
  Decides: `readObject` in Eclipse and whether ADT becomes a build
  dependency (see 4.7).
- B7. Node runtime. Candidates: (a) the Wild Web Developer embedder as a p2
  dependency; (b) our own per-platform fragments with Node LTS; (c) `node`
  from PATH, only as a preference override. Check the embedder's Node
  version against our `engines` field, the install size, an install from
  our p2 site into Eclipse 2026-12 with ADT, and that `node.exe` may run
  from the Eclipse install folder under corporate Windows policies.
  Decision rule: (a) if its Node version satisfies `engines` and it
  installs and starts in the corporate setup; otherwise (b).
- B8. Flow map view. An SWT Browser view loads the webview bundle from the
  plug-in, JavaScript calls Java through `BrowserFunction`, and a click
  selects a BDEF line in the ADT editor through
  `ITextEditor.selectAndReveal`. Check the dark theme and that WebView2 is
  present on the corporate Windows machine. Decides: the Eclipse side of
  the host bridge.
- B9. Build and install. Tycho resolves against the Eclipse 2026-06 release
  repository plus LSP4E (and the embedder if B7 picks it), and the p2 site
  installs into Eclipse 2026-12 with the latest ADT. Decides: the target
  platform definition and the CI job.

Exit: on Eclipse 2026-12 with ADT, the stub server gets `didOpen` for a
BDEF, a dummy marker shows in the Problems view and the ruler, the flow-map
view renders and navigates, and the server starts without a system Node.
Where one of these fails, the reason and the chosen fallback are recorded.

### 8.4 After the spike

The Eclipse client ships first; the VS Code client follows with its own
spike (A1 to A8). `spike/eclipse-adt` and `spike/vscode-adt` can be
deleted; `spike/vscode-adt-real` stays until the VS Code client ships.
Product work follows in
small slices, each planned and approved before code:

1. Repository skeleton and CI, including the Tycho build of
   `clients/eclipse`.
2. core: tolerant BDEF parser with positions.
3. core: BO model, behavior pool through @abaplint/core, name normalizer.
4. core: flow graph with phases.
5. cli: core over abapGit folders, the corpus runner for rule precision.
6. server: diagnostics, hover, `rapLens/flowMap`, `rapLens/readObject`.
7. webview: the flow-map UI.
8. clients/eclipse.
9. First rules.
10. Release 0.1.0 for Eclipse.

### 8.5 Spike C: reading and navigation through ADT

Why: with the Eclipse client of 4.7 a developer has to open the behavior
pool with its Local Types before handlers are linked, and for a projection
the data definition and the base BDEF as well. A link works only into a
source that is open. The goal is that opening the behavior definition is
enough: every object it refers to is found, and every link opens its object
in ADT.

Core, server and UI are ready for this: the server already asks the client
for what is not open with `rapLens/readObject` (4.3), in up to three
rounds. Only the Eclipse client answers "not here". Answering needs ADT,
which B6 decided against for v1. This spike reopens that decision.

What would change, and stays the maintainer's decision until the spike is
done:

- `clients/eclipse` would call ADT's Java API, and ADT would become a
  build dependency. ADT bundles are still never redistributed.
- RAP Lens would read sources that the developer has not opened. It would
  do so through ADT's own session, with the developer's authorizations. It
  still holds no credentials, opens no connection of its own, and writes
  nothing.

Known before the spike, from the open-source ADT plug-in of abapGit, which
is built with Tycho against SAP's ADT update site:

- `AdtProjectServiceFactory` gives the destination of an ABAP project.
- `AdtRestResourceFactory` gives a resource in a stateless session of that
  destination; `IRestResource.get` reads it.
- `AdtNavigationServiceFactory` opens an object reference in its ADT
  editor.
- The URIs of ADT's own resources, such as the source of a class include,
  are not documented by SAP. Third-party tools use them as they are.

Questions:

- C1. API status and license. For every ADT package the client would call:
  is it exported without `x-internal` and without `x-friends`? Check: the
  spike prints the `Export-Package` entries of the installed ADT bundles
  for these packages, and the public methods of the interfaces it uses.
  The maintainer reads the license of the SDK for ADT. Decides: whether
  RAP Lens may depend on ADT at all.
- C2. Build. Tycho resolves the ADT bundles from SAP's update site in CI,
  and the p2 site that is built contains none of them. Decides: the target
  platform and the CI job.
- C3. Project and session. From the `IFile` behind a BDEF editor to the
  ABAP project, its destination and the state of the logon. Reading must
  never open a logon dialog; without a session, objects stay unresolved.
  Decides: when the client may read.
- C4. Reading what is not open. For the behavior pool (local
  implementations, local definitions, global class), the data definition of
  each entity and a BDEF, each by name: the URI, the result or the HTTP
  status, the size, and the time of a first and of a repeated read. Also a
  namespaced object, an object the user may not read (HTTP 403), and an
  object with an inactive version. Decides: `readObject` in Eclipse.
- C5. Navigation. `IAdtNavigationService` opens, without the object being
  open: a class, the local implementations at a line, a data definition, a
  BDEF and a database table. Decides: `reveal` for sources that are not
  open, and the links of the entity characteristics.
- C6. Manners. Reads are GET requests in a stateless session: no lock, no
  change of the object. How many requests does one business object with
  several entities cost, and do they show in ADT's communication log?
  Decides: caching, and whether reading needs a switch in the preferences.
- C7. Without ADT. RAP Lens must still load in an Eclipse without ADT, and
  with an ADT whose API differs. Decides: an optional dependency, and one
  class that holds every ADT call.

Decision rule: reading and navigation go into the product if C1 shows
exported API for every call, C2 builds in CI, and C4 and C5 work on the
maintainer's system. If only C5 works, navigation alone goes in. That the
resource URIs are undocumented is recorded with the result of C4; whether
that is acceptable is the maintainer's decision, not the spike's.

Exit: C1 to C6 answered on one system, with the output of the spike
console; C7 answered by design. The spike prints no system, project or user
name.

The spike plug-in lives on the branch `spike/eclipse-adt-sdk`, is built by
its own workflow and is never merged.

## 9. Spike results and decisions

Environment: Eclipse IDE for Java Developers 2026-12 (4.42.0), Java 25.0.5
(Temurin), ADT 3.62.1, Windows x86_64, a corporate machine without Node.js.
Test objects: SAP-delivered BDEFs that were read-only for the test user,
and a synthetic test BO (`Z_R_RL_TRAVEL`).

### Eclipse (B1 to B9)

- **B1 Editor and document.** A BDEF opens in
  `com.sap.adt.bdef.ui.internal.editor.BdefSourceEditor`, a multi-page
  editor (id `com.sap.wbobj.bdef.ui.editors.BdefSourceEditor`). Its page
  `BdefSourcePage` is the `ITextEditor`. The input is a `FileEditorInput`
  on an `IFile` in ADT's semantic file system; the document is a file-buffer
  `SynchronizableDocument`; the annotation model is
  `ResourceMarkerAnnotationModel`. Decision: read text and changes through
  `ITextEditor` and `IDocument`; take object identity from the `IFile`
  path. Class includes: each include is a file buffer of its own and is
  matched by the class name in its path; confirmed on the test BO.
- **B2 Content types.** ADT declares no content type for BDEF sources; the
  `IFile` has none. ADT's only related content types are generic XML and
  JSON object types, not text. Decision: LSP4E can bind only through a
  content type of our own (B3).
- **B3 LSP4E.** LSP4E 0.20.1 ships with Eclipse IDE for Java Developers
  2026-12, but it has nothing to bind to (B2), and ADT's own editors would
  show none of its editor features such as hover. Decision: glue. It needs
  one dependency less and already gives us documents, markers and
  navigation.
- **B4 Glue.** Our part and document listeners plus LSP4J over stdio work:
  `didOpen` with a `semanticfs:` URI, diagnostics back to the editor, hover
  on request. ADT's editor shows no tooltip from us, which the ruler hover
  of our markers covers. Unsaved edits in ADT editors reach the server
  through the document listener; confirmed on the test BO.
- **B5 Markers.** Our own problem marker type on the `IFile` shows in the
  Problems view, in the ruler and in the ruler hover, next to ADT's own
  markers. Decision: own marker type, no ADT SDK.
- **B6 Objects that are not open.** The workspace holds only objects that
  were opened (18 resources in the test project), so a workspace search
  does not find a behavior pool that is not open. Reading an object the
  user may not read fails with HTTP 403 from the backend. The ADT SDK has a
  resource framework that could read sources through ADT's own connection,
  but it means a compile dependency on SAP bundles and a license check.
  Decision: no ADT SDK in v1; see 4.7.
- **B7 Node runtime.** No Node.js on PATH on the corporate machine. The Wild
  Web Developer Node.js embedder 1.0.9 installed and ran Node v26.13.1 from
  the Eclipse folder; the server initialized in 572 ms. Decision: depend on
  the embedder. Still to check: an Eclipse installed in a read-only folder.
- **B8 Flow map view.** The SWT Browser is Edge. The page talks to Java
  through `BrowserFunction`, and a click selects the line in the ADT editor
  through `ITextEditor.selectAndReveal`. Decision: as in 4.7.
- **B9 Build and install.** Tycho 5.0.3 builds against Eclipse 2026-06; the
  p2 archive installs into Eclipse 2026-12 with ADT 3.62.1 and brings LSP4J
  1.0.0 and Gson 2.14.0. On one machine an Eclipse 2026-09 stopped starting
  after an install on the same day (SWT not resolved); a clean Eclipse
  2026-12 worked, and the cause was not isolated.

### Eclipse, reading and navigation through ADT (C1 to C7)

Run twice by the maintainer with the spike plug-in of
`spike/eclipse-adt-sdk`, on the environment above and the synthetic draft
BO, with only the behavior definition open.

- **C1 API status.** Every package the client needs is exported without
  `x-internal` and without `x-friends`:

  | Package                                | Bundle                        | Used for                       |
  | -------------------------------------- | ----------------------------- | ------------------------------ |
  | `com.sap.adt.tools.core.project`       | `com.sap.adt.tools.core.base` | destination of an ABAP project |
  | `com.sap.adt.destinations.logon`       | `com.sap.adt.destinations`    | is there a session             |
  | `com.sap.adt.communication.resources`  | `com.sap.adt.communication`   | stateless resource, GET        |
  | `com.sap.adt.communication.message`    | `com.sap.adt.communication`   | body of the response           |
  | `com.sap.adt.compatibility.filter`     | `com.sap.adt.compatibility`   | content type of the request    |
  | `com.sap.adt.tools.core.model.adtcore` | `com.sap.adt.tools.core.base` | object reference               |
  | `com.sap.adt.tools.core.ui.navigation` | `com.sap.adt.tools.core.ui`   | open an object in its editor   |

  Also exported and not used by the spike:
  `com.sap.adt.tools.core.urimapping` (ADT URI of a workspace resource),
  `com.sap.adt.project` and `com.sap.adt.ris.search`.
  Not API: `com.sap.adt.tools.core.AdtObjectReference` and
  `com.sap.adt.tools.core.model.util.AdtObjectReferenceAdapterFactory` are
  exported to friends only. The abapGit plug-in uses them; RAP Lens must
  not. The reference is created with
  `IAdtCoreFactory.eINSTANCE.createAdtObjectReference()` instead, and
  navigation works with it.
  "Exported" is what the bundle manifests of ADT 3.62.1 say. It is not a
  promise by SAP that the API stays as it is. The license of the SDK for
  ADT is the maintainer's to read: open.
- **C2 Build.** Tycho 5.0.3 resolves the ADT bundles from
  `https://tools.hana.ondemand.com/latest/` in CI. The p2 site that is
  built contains our plug-in and our feature and nothing of SAP; the
  workflow fails if it does. The spike also builds against the product
  baseline, Eclipse 2026-06 with Java 21, so the baseline of 4.7 can stay.
  The compiler reported no access restriction, also not for the two
  friends-only types of the first run: the build does not guard C1, the
  manifest check of the spike does.
- **C3 Project and session.** `IFile` of the BDEF editor, its `IProject`,
  `IAbapProjectService.getDestinationId`, `IAdtLogonService.isLoggedOn`:
  the project had a destination and a session, and no read opened a logon
  dialog. Decision: the client reads only while `isLoggedOn` is true. Not
  run: a project without a session.
- **C4 Reading what is not open.** Every read below succeeded, as
  `text/plain`, in 190 to 310 ms:

  | Object                       | URI below `/sap/bc/adt`                       |
  | ---------------------------- | --------------------------------------------- |
  | Behavior definition          | `/bo/behaviordefinitions/<name>/source/main`  |
  | Class, local implementations | `/oo/classes/<name>/includes/implementations` |
  | Class, local definitions     | `/oo/classes/<name>/includes/definitions`     |
  | Class, global class          | `/oo/classes/<name>/source/main`              |
  | Data definition              | `/ddic/ddl/sources/<name>/source/main`        |
  | Database table               | `/ddic/tables/<name>/source/main`             |

  The handler class was found in the local implementations that were read.
  The BDEF that was read is identical to the saved text of the editor.
  With `?version=inactive` the BDEF and the local implementations came
  back with the same text; neither had an inactive version at the time.
  These URIs are not documented by SAP.
  Not run: a namespaced object, an object the user may not read (HTTP
  403), and an object that has an inactive version. Until the last one is
  run it is open which version a read without `version` returns.
- **C5 Navigation.**
  `IAdtNavigationService.navigate(project, reference, true)` opened,
  without the object being open: the class, the local implementations at
  a line (`/oo/classes/<name>/includes/implementations#start=10,0`), the
  data definition and the database table (`/ddic/tables/<name>`). The
  first run used the friends-only reference type for all four. The second
  run repeated the class and the line in the local implementations with
  the public reference of C1. Not run: a BDEF that is not open.
- **C6 Manners.** Reads are GET requests in a stateless session: no lock
  and no change of an object. Seven requests took 1.5 s one after the
  other and 1.3 s at the same time, so reading at the same time gains
  nothing; one object costs about 0.2 s. A business object would cost two
  requests per implementation class (local definitions and local
  implementations), and a projection one more per projection view plus
  the base BDEF. Not checked: whether the requests show in ADT's
  communication log.
- **C7 Without ADT.** By design, not run: the ADT bundles are an optional
  dependency of the plug-in, every ADT call sits in one class, and the
  client asks for that class only when the ADT bundles are resolved. In
  an Eclipse without ADT, and after an error from that class, the client
  behaves as in 4.7.

Result against the decision rule of 8.5: C1 shows exported API for every
call, C2 builds in CI, C4 and C5 work on the maintainer's system. Reading
and navigation can go into the product. Left with the maintainer: the
license of the SDK for ADT, and that RAP Lens then reads sources the
developer has not opened, through URIs that SAP does not document.

### Other findings

- ADT already reports some RAP issues itself, for example the obsolete
  `lock dependent ( <ForeignKeys> )`. Rules must not repeat ADT's checks.
- `implementation in class` can sit in a comment. The parser ignores
  comments.
- Abstract BDEFs for action parameters exist in large numbers. The model
  handles a BDEF without an implementation class.

### End-to-end test of the Eclipse client

Run by the maintainer on Eclipse 2026-12, Java 25 and ADT 3.62.1, on a
synthetic draft BO with one entity and its behavior pool. Only what was
seen there is listed; the rest of the test plan is still open.

First round, with the plug-in built from `main` before the flow map showed
relations on the cards:

- The flow map shows the three lanes, links every element to its handler
  method once the pool is open with its Local Types, and lists the feature
  control and authorization handlers.
- Links reveal the element in the BDEF editor and the handler method in the
  Local Types include of the class editor.
- RAP001, RAP002 and RAP003 report on unsaved edits, as markers and on the
  cards of the map, and the map refreshes after each analysis. RAP003 also
  reports while the MODIFY statement is still being typed.
- A save option that is typed into the BDEF and not saved changes the text
  of the save step.
- The bar stays in view while the map scrolls, and on a very wide monitor
  the lanes keep a readable width.
- Table source syntax differs by release: the test system needs
  `@AbapCatalog.enhancementCategory`. Fixtures stay release-neutral.
- The ABAP syntax check reports a determination without a handler method
  itself, as a warning on the implementation class. RAP002 overlaps with
  it and is therefore informational; it stays because the CLI has no
  syntax check to rely on.

Second round, with the plug-in built from `main` after the restructuring of
core and UI:

- The map, the links into the BDEF and into the class, and the linked
  handlers work as before.
- The light and the dark Eclipse theme both render correctly. The UI now
  takes the theme from one class that it sets itself.
- The relation rows show on the cards: what `create` triggers, `run by` on
  the validations, `called by` on an action that a handler executes.
- The field list shows characteristics, triggers and writers, and the
  controls of the bar end where the entity ends on a very wide monitor.

Third round, with the plug-in that reads and navigates through ADT (4.7),
and only the behavior definition open:

- Handler methods are linked without the class being open, and stay linked
  with the class open on its Global Class tab only.
- With the Local Types open, the map follows unsaved text and shows every
  handler once; the same with the Class-relevant Local Types open as well.
  So ADT names the file of the local definitions `definitions`, as it
  names the file of the local implementations `implementations`.
- With the preference switched off and a Refresh, the map asks for the
  Local Types again.
- After a restart of Eclipse with the behavior definition open, RAP Lens
  opens no logon dialog; after the logon, Refresh links the handlers.
- A click on a handler method opens the class on its Local Types with the
  cursor on the method, so `#start=<line>,<column>` counts lines from 1. A
  second click goes to the same method through the open editor.
- `persistent table`, `draft table`, `data definition` and the class in the
  header of the entity open their objects; the title of the entity still
  brings the behavior definition to the front.

The maintainer then ran the rest of the test plan and reported it as
complete, without a failure: selecting a card through a relation and the
scrolling that follows, filter and folding, events, the narrow layout, and
that no Node.js process is left when Eclipse closes. For reading and
navigation through ADT: a class with an inactive version that is not open,
a namespaced object, a class the user may not read (HTTP 403), and a
projection with neither its data definition nor its base BDEF open,
including the links into the base BDEF.

Still to verify in ADT:

- what an EML MODIFY in a validation does at runtime (RAP003);
- how the UI shows messages without a state area on a draft (RAP008);
- whether writing the value that a field already has triggers a
  determination on that field again (RAP010);
- which statements before the save a release rejects, by language version
  and strict mode (RAP013);
- whether a `default factory action` needs a handler method.

### VS Code (A1 to A8)

Environment: VS Code 1.151.1 on Windows x64, ADT for VS Code 1.2.1,
extension host Node 24.22.3. Test objects: the synthetic draft BO with its
behavior pool, data definition and tables in a local package. The spike
extension ran the real `server.cjs` and flow map of `main` after #48, and
logged what it saw (`spike/vscode-adt-real`, version 0.0.4).

- **A1 Workspace URIs.** Each system is one workspace folder,
  `abap:/repotree-v1/<dest>`, with a writable file system. Below it the
  path follows the Explorer tree: `Local Objects ($TMP)/<package>/`, then
  folders per object type (`Core Data Services/Behavior Definitions`,
  `Core Data Services/Data Definitions`, `Source Code Library/Classes`,
  `Dictionary/Database Tables`), then one folder per object. The
  `System Library` sits beside `Local Objects`. Path segments are
  percent-encoded. Core identifies the BDEF, the class includes and the
  data definition from these URIs, with an empty scope.
- **A2 Language IDs.** A BDEF opens as `plaintext`. ADT contributes
  `abap`, `abap-signature`, `acds`, `ddic`, `abap-xslt` and `abap-sql`,
  none for a BDEF. Class includes open as `abap`, data definitions as
  `acds`, tables as `ddic`, all in text editors. Its only custom editor is
  for feed entries.
- **A3 File names.** The AFF names of 4.2: `.bdef.abdl`, `.clas.abap`,
  `.clas.definitions.abap`, `.clas.implementations.abap`,
  `.clas.macros.abap`, `.clas.testclasses.abap`, `.ddls.acds` and
  `.tabl.ddic`, each with a `.json` file beside it. Not seen: a namespaced
  object, the single `.clas.locals.abap`.
- **A4 Reading what is not open.** `workspace.fs.readFile` reads the
  includes of a class that is not open. A search from the folder of the
  BDEF upwards found the class under the package folder after 11 folders,
  in 1.1 to 2.6 s; one `readDirectory` takes 100 to 240 ms and one file
  0.17 to 0.8 s, less when repeated. A first version that searched
  breadth-first from the workspace folder, which also holds the System
  Library, used its whole limit of 5 s. `workspace.findFiles` had not
  answered after a minute. Not tested: a pool in another package or
  outside the workspace.
- **A5 ADT extension API.** `SAPSE.adt-vscode` exports nothing. RAP Lens
  uses no ADT API in VS Code.
- **A6 Coexistence.** Diagnostics and hover show beside ADT's own.
  `didChange` arrives for unsaved edits in the BDEF and in a class include,
  and every edit is followed by an analysis: RAP001, RAP002 and RAP003
  appear and go away as the text changes. Hover answers in 1 to 5 ms.
- **A7 Webview and navigation.** The flow map renders in a webview panel
  beside the ADT editors, in light and dark themes. Links open the handler
  method in the implementations include, the data definition and both
  tables, and lines of the BDEF. With the default `preview`, a link
  replaced the BDEF's preview tab and so closed the BDEF; with
  `preview: false` every link opens its own tab.
- **A8 Extension host.** Both extensions run in the local extension host,
  without a remote. ADT declares `extensionKind: ["workspace"]`.

Also seen: `rapLens/analyzed` (#47) arrives right after the diagnostics.
A class include that is open and also read arrives under the URI of the
open document, and the server leaves the read one out (#48): every handler
shows once.

Seen while testing the client (#50) on the same system: after Developer:
Reload Window with only the BDEF open, VS Code reopened the BDEF before the
Explorer had listed any folder. `readDirectory` on the folder of the BDEF
took 25 s and then failed with `EntryNotFound`; the server had stopped
waiting after 20 s and analyzed without the behavior pool, which it keeps
until the BDEF closes. The same BDEF opened from the Explorer found its
pool. So the client lists the folders from the workspace folder down
before it searches (4.6). With that (#51), the same reload found the pool
in 1.7 s: 13 folders listed, the slowest in 259 ms.

Seen later without a system, by counting listings on a simulated tree at
150 ms each: the search of 0.2.0 went breadth-first through the folder of
every object on its way, so its limit of 5 s ended after 34 folders. In a
package with 10 BDEFs and 20 classes it did not find the behavior pool.
The search of 4.6 finds it after 9 folders in a package of any size, 6 of
them the walk down, and needs 3 more for every other package that it has
to try.

### End-to-end test of the VS Code client

Run by the maintainer on the system of spike A, on the synthetic draft BO,
with the client of #50 to #52 and only the behavior definition open:

- Hover over an element of the BDEF names its phase, trigger, handler and
  what runs it. The handler is linked without the class being open, also
  after Developer: Reload Window with only the BDEF open (#51).
- RAP001, RAP002 and RAP003 appear on unsaved edits of the BDEF and of the
  local implementations, and go away with undo.
- Show RAP Flow Map, on the title bar of the editor, opens the map beside
  the editor. The map refreshes after each edit and with Refresh.
- Links open in tabs of their own beside the BDEF, which stays open: a
  handler method, the data definition, both tables, the class in the
  header of the entity, and lines of the BDEF.
- The map stays on its BDEF when a class editor becomes active, follows a
  change between the light and the dark theme, and can be closed and
  opened again.

Not seen yet in ADT for VS Code: a namespaced object, a projection, an
interface or an extension with its base, and a behavior pool in another
package. The end-to-end tests cover them with the stand-in for ADT (4.6).
It names the file of a namespaced object as the ABAP file formats do,
`(nxf)r_rl_order.bdef.abdl`; that ADT does so too is an assumption. A
release repeats the checks above, and these, with the VSIX of the draft
release.

## 10. References

- ADT for VS Code on the Visual Studio Marketplace:
  https://marketplace.visualstudio.com/items?itemName=SAPSE.adt-vscode
- ADT for Eclipse, supported Eclipse and Java versions:
  https://tools.hana.ondemand.com/#abap
- ABAP file formats (AFF), BDEF and CLAS file structure and namespaces:
  https://github.com/SAP/abap-file-formats
- Eclipse 4.35 news, Edge as the default SWT Browser on Windows:
  https://eclipse.dev/eclipse/news/4.35/platform.php
- LSP4E: https://github.com/eclipse-lsp4e/lsp4e
- Wild Web Developer Node.js embedder:
  https://download.eclipse.org/wildwebdeveloper/updates/
