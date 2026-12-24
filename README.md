# RAP Lens

RAP Lens shows how an ABAP RAP business object behaves, inside the IDE.

![Flow map of a draft-enabled travel business object. The validation validateDates is selected; the operation that triggers it and the determine actions that run it are lit up.](docs/images/flow-map.png)

- A **flow map** per business object: which determinations and validations
  run, on which trigger and in which phase (interaction, draft Prepare, save
  sequence), next to operations, actions, feature control, authorization,
  numbering and side effects. Every element links to its declaration in the
  behavior definition and to its handler method in the behavior pool.
- **RAP-specific lint** with stable rule IDs, documented in
  [docs/rules](docs/rules).

It is read-only: it writes nothing to SAP, has no telemetry, needs no SAP
credentials of its own and installs nothing in the backend. It reads what a
behavior definition refers to through ABAP Development Tools, with its
session; see [What RAP Lens reads](#what-rap-lens-reads) for Eclipse and
[for VS Code](#what-rap-lens-reads-in-vs-code). RAP Lens is an open-source
project by Nexform Consulting and is not affiliated with SAP.

Status: the Eclipse client is released and listed on the
[Eclipse Marketplace](https://marketplace.eclipse.org/content/rap-lens). The
client for ABAP Development Tools for VS Code is a preview from version
0.2.0 on, on the
[Visual Studio Marketplace](https://marketplace.visualstudio.com/items?itemName=nexform-consulting.rap-lens)
and [Open VSX](https://open-vsx.org/extension/nexform-consulting/rap-lens).

## What the flow map shows

- **Interaction**: standard operations and creates by association, actions,
  functions and determine actions, and determinations on modify with their
  trigger operations and trigger fields.
- **Draft**: the draft actions, and what the draft determine action Prepare
  executes.
- **Save sequence**, in order: determinations on save, validations, late
  numbering, the save itself (managed, additional or unmanaged save) and the
  methods of the saver class.
- **Business events**: every event of the behavior definition, with its
  parameter and the methods that raise it with `RAISE ENTITY EVENT`.
- **Relations**, on every card and in both directions: what an operation
  triggers, what a determine action or Prepare runs and what it is run by,
  and what a handler calls or triggers with EML, with the field it writes.
  A name in such a row selects that card. Point at a card to light up
  everything it is related to; click it to keep that.
- **Fields**: for every field that the behavior definition or a handler
  names, its characteristics (readonly, mandatory, ...), the determinations
  and validations it triggers, and the handlers that write it.
- **Entity characteristics**: the data definition, locking, ETags,
  authorization and tables. The data definition, a table and the
  implementation class in the header of the entity open in their own
  editors. Every other characteristic leads to its place in the behavior
  definition, with the name it refers to selected; from there the
  navigation of the IDE leads on, in Eclipse F3 to the field or the
  association.
- **Projections and interfaces**: what a projection or interface behavior
  definition exposes with `use`, where a projection augments, and what is
  left out of the base. The comparison needs the projection view (data
  definition) and the base behavior definition; if RAP Lens cannot read
  them, the map says which one to open.
- **Extensions**: what an extension adds to the entities of a business
  object and which entities it adds to it, with a link to what it extends.
  RAP Lens finds that through the interface behind `using interface`. The
  source of an extension without it, such as an extension of a projection,
  does not name what it extends.
- **Abstract behavior definitions**, for deep parameters and results of
  actions: the structure they describe, with its associations and mandatory
  fields. They have no flow.

Working with the map:

- **Filter**: press `/` and type. The map shows only what contains every
  word: in its name, its kind, its trigger conditions, its relations or its
  handler. The name of a field shows everything that has to do with it.
- **Fold** an entity to its header, or its field list and side effects, and
  jump between entities from the bar at the top.
- **Findings**: the count in the bar goes from finding to finding.
- **Help** in the bar explains lanes, colors and the words of the relations.
- The view keeps filter, folded parts and the selected card while you edit
  the behavior definition.

## Eclipse with ABAP Development Tools

Requirements: an Eclipse release that ADT supports (2026-06 or later), ADT
itself, and Java 21 or later.

1. Install from the Eclipse Marketplace: Help > Eclipse Marketplace, search
   for "RAP Lens" and press Install, or drag this button into a running
   Eclipse:

   [![Drag to your running Eclipse workspace. Requires Eclipse Marketplace Client](https://marketplace.eclipse.org/modules/custom/eclipsefdn/eclipsefdn_marketplace/images/btn-install.svg)](https://marketplace.eclipse.org/marketplace-client-intro?mpc_install=7588871 "Drag to your running Eclipse workspace. Requires Eclipse Marketplace Client")

   Without the Marketplace client: Help > Install New Software > Add, with
   the location `https://nexform.github.io/rap-lens/updates/`. On a machine
   that cannot reach this address, download
   `rap-lens-eclipse-site-<version>.zip` from the
   [releases](https://github.com/Nexform/rap-lens/releases) and choose
   Add > Archive instead.
2. Install "RAP Lens" and restart. RAP Lens is signed with the PGP key of
   Nexform Consulting. On the first installation Eclipse shows the key and
   asks whether to trust it: accept it only if its fingerprint is the one
   in [SECURITY.md](SECURITY.md#signed-releases). The Node.js runtime for
   the language server comes with the "Node.js embedder" of Wild Web
   Developer, which the installer adds from the Eclipse update sites.
3. Open a behavior definition. Findings appear in the Problems view and in
   the editor ruler, also for text that is not saved yet.
4. Open the map with "Show RAP Flow Map" in the editor's context menu, or
   through Window > Show View > Other > RAP Lens > RAP Flow Map. The map
   follows the behavior definition in the active editor.

Opening the behavior definition is enough: RAP Lens reads the objects it
refers to, so handler methods are linked without the behavior pool being
open. A link opens its target in ADT, also when it is not open yet: a
handler method in the Local Types of its class, an element of the base
behavior definition, a table, a data definition.

### What RAP Lens reads

- The local types of the behavior pool and, for a projection or an
  interface, its projection views and the base behavior definition; for an
  extension, the interface that it uses and what is behind that. Nothing
  else.
- Through the session of ABAP Development Tools, with your authorizations
  and with read requests only: no lock and no change. RAP Lens has no
  credentials and no connection of its own.
- Only while ADT is logged on to the system. RAP Lens never asks you to log
  on; after you have logged on, "Refresh" in the map reads again.
- A source that is open in an editor is taken from the editor, with its
  unsaved changes. What is not open is read once per behavior definition
  and again with "Refresh".
- An object that you may not read stays unresolved, and the map says which
  class to open.
- To switch reading off: Window > Preferences > RAP Lens. Handler methods
  are then linked when the behavior pool is open with its Local Types.

RAP Lens reads through the resource addresses that ADT itself uses. SAP
does not document them; if a release of ADT changes them, objects stay
unresolved until they are open in an editor.

### If something does not work

- The view says that the language server did not start: check that the
  "Node.js embedder" feature is installed (Help > About > Installation
  Details). To use another Node.js, start Eclipse with
  `-Draplens.node=/path/to/node`. "Refresh" in the view tries again.
- Errors are written to the Eclipse error log (Window > Show View > Error
  Log) with the prefix "RAP Lens".

## VS Code with ABAP Development Tools

Requirements: VS Code 1.95 or later and ABAP Development Tools for VS Code,
which you install from SAP. A local abapGit folder works without it.

![A behavior definition in ABAP Development Tools for VS Code with its flow map beside it.](docs/images/flow-map-vscode.png)

1. In the Extensions view, search for "RAP Lens" by Nexform Consulting and
   press Install. RAP Lens is on the Visual Studio Marketplace and on Open
   VSX, for editors that install from there. On a machine that reaches
   neither, download `rap-lens-vscode-<version>.vsix` from the
   [releases](https://github.com/Nexform/rap-lens/releases), compare its
   SHA-256 with the one in the release notes, and choose Extensions > ... >
   Install from VSIX. The language server runs on the Node.js of VS Code
   itself.
2. Open a behavior definition. Findings appear in the Problems view and in
   the editor, also for text that is not saved yet, and hovering over an
   element explains it.
3. Open the map with "Show RAP Flow Map" on the title bar of the editor, or
   in the Command Palette. The map opens beside the editor and follows the
   behavior definition in the active editor.

A link opens its target in a tab of its own, beside the behavior definition:
a handler method in the local types of its class, an element of the base
behavior definition, a table, a data definition.

### What RAP Lens reads in VS Code

- The same objects as in Eclipse: the local types of the behavior pool and,
  for a projection or an interface, its projection views and the base
  behavior definition; for an extension, the interface that it uses and
  what is behind that.
- Through the file system of ABAP Development Tools for VS Code, with its
  session and your authorizations: RAP Lens lists the folders of the system
  from the package of the behavior definition, as the Explorer does, and
  reads the files it needs. It has no credentials and no connection of its
  own.
- A source that is open in an editor is taken from the editor, with its
  unsaved changes. What is not open is read once per behavior definition
  and again with "Refresh" in the map.
- To switch reading off: the setting `rapLens.readObjects` (Settings >
  RAP Lens > Read Objects), applied with the next "Refresh". Handler
  methods are then linked when the local types of the behavior pool are
  open. A click on the map still opens the object it names.

If something does not work, View > Output, channel "RAP Lens", shows one
line per object read, with its time, and any error. The setting
`rapLens.trace.server` adds the messages between VS Code and the language
server.

## GitHub Action

The rules also run on an abapGit repository, without an SAP system. One line
in a workflow, after the checkout:

```yaml
name: RAP Lens
on: [push, pull_request]
permissions:
  contents: read
jobs:
  rap-lens:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
      - uses: Nexform/rap-lens@v0
```

It checks every behavior definition with its behavior pool, marks the
findings at their lines of the pull request, and lists all of them in the
summary of the run. GitHub shows at most ten marks per severity.

| Input     | Default   | Meaning                                                              |
| --------- | --------- | -------------------------------------------------------------------- |
| `path`    | `.`       | Folder with the ABAP sources                                         |
| `fail-on` | `warning` | Lowest severity that fails the job: `error`, `warning`, `info`, `never` |

The output `sarif` is the path of a SARIF 2.1.0 file with the findings. To
keep them under Security > Code scanning, where GitHub also tells new
findings from known ones, upload it:

```yaml
permissions:
  contents: read
  security-events: write
jobs:
  rap-lens:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
      - uses: Nexform/rap-lens@v0
        id: rap-lens
        with:
          fail-on: never
      - uses: github/codeql-action/upload-sarif@v4
        with:
          sarif_file: ${{ steps.rap-lens.outputs.sarif }}
          category: rap-lens
```

`v0` is the latest 0.x release; a full version, such as `v0.3.0`, or a commit
stays on one release. The action builds the command line below from this
repository, with packages from npm at the versions of the lockfile.

## Command line

The same for other pipelines and on your own machine, with Node.js 22 or
later:

```
npm ci --workspace packages/cli
npm run build --workspace packages/cli
node packages/cli/dist/rap-lens.cjs [options] <abapGit folder>
```

- `--format text|json|sarif|github`: what is written to the output. `github`
  writes the annotations that the action uses.
- `--sarif <file>` and `--summary <file>`: write the findings also to a file,
  as SARIF 2.1.0 or appended as a Markdown table.
- `--fail-on error|warning|info|never`: the exit code is 1 if a finding
  reaches this severity (default: `warning`), and 2 if the command could not
  run.

## Rules

| ID                            | Default | Title                                                        |
| ----------------------------- | ------- | ------------------------------------------------------------ |
| [RAP001](docs/rules/RAP001.md) | info    | Validation is not part of the draft determine action Prepare |
| [RAP002](docs/rules/RAP002.md) | info    | Declared behavior has no handler method                      |
| [RAP003](docs/rules/RAP003.md) | error   | EML MODIFY in a method that must not change data             |
| [RAP004](docs/rules/RAP004.md) | warning | EML statement inside a loop                                  |
| [RAP005](docs/rules/RAP005.md) | warning | Handler reads data of its own business object with SELECT    |
| [RAP006](docs/rules/RAP006.md) | info    | EML on the own business object without IN LOCAL MODE         |
| [RAP007](docs/rules/RAP007.md) | warning | Validation fills only one of failed and reported             |
| [RAP008](docs/rules/RAP008.md) | info    | Draft validation reports messages without a state area       |
| [RAP009](docs/rules/RAP009.md) | info    | Handler depends on a field that does not trigger it          |
| [RAP010](docs/rules/RAP010.md) | warning | Determination triggers itself                                |
| [RAP011](docs/rules/RAP011.md) | warning | Instance feature control is declared but never set           |
| [RAP012](docs/rules/RAP012.md) | error   | COMMIT, ROLLBACK or early update task in a behavior pool     |
| [RAP013](docs/rules/RAP013.md) | warning | Database change or event before the save                     |

The rules check managed and unmanaged business objects and extensions of
them. A rule ships only with positive and negative fixtures and without a
known false positive on the public SAP samples it is tested against.

### Switching a rule off

A comment in the behavior definition switches rules off, also for findings
in the behavior pool:

- `// rap-lens-disable RAP001, RAP004` for the whole behavior definition;
- `// rap-lens-disable-next-line RAP001` for the next line only. That is
  the line with the name of what the finding is about: the element that a
  handler method implements, the entity for a method that serves the whole
  entity, such as feature control, or the implementation class for a saver
  method or a method without `FOR ...` in its declaration.

## Development

The design is described in [ARCHITECTURE.md](ARCHITECTURE.md). All logic
lives in TypeScript packages; the IDE clients stay thin.
[CONTRIBUTING.md](CONTRIBUTING.md) explains how to build, test and add a
rule.

```
npm ci
npm run check && npm run lint && npm run typecheck && npm test
npm run build && npm run smoke
```

The Eclipse client is built with Maven Tycho:

```
npm run build && npm run stage:eclipse
cd clients/eclipse && mvn verify
```

The VS Code extension is packaged with vsce:

```
npm run build && npm run stage:vscode
npm run package --workspace clients/vscode
```

## Security and privacy

RAP Lens opens no network connection, collects no telemetry and writes
nothing to the SAP system. See [SECURITY.md](SECURITY.md) for how to report
a vulnerability.

## License

[MIT](LICENSE)

The language server and the command line tool are bundles that include
third-party packages, all under the MIT license. Their notices are
generated with every build and ship next to each bundle as
`THIRD-PARTY-NOTICES.txt`; in the Eclipse plug-in the file is in the
`server` folder, in the VS Code extension in `dist` and `dist/server`.
