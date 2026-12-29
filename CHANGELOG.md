# Changelog

All notable changes to RAP Lens are recorded here. The project follows
[Semantic Versioning](https://semver.org/); one version covers all packages
and both IDE clients.

## Unreleased

## 0.3.0 - 2026-12-30

### Rules

- Ten new rules, thirteen in all.
  - What handler and saver methods do: [RAP004] for EML inside a loop,
    [RAP005] for `SELECT` on the tables and views of the own business object,
    and [RAP006] for EML on the own business object without `IN LOCAL MODE`.
  - Validations and trigger conditions: [RAP007] for a validation that
    rejects without a message or reports an error without rejecting, [RAP008]
    for messages on a draft without a state area, and [RAP009] for a handler
    that depends on a field that does not trigger it.
  - The flow and the phases of the transaction: [RAP010] for a determination
    that triggers itself, also through other determinations and actions,
    [RAP011] for instance feature control that is declared and never set,
    [RAP012] for `COMMIT`, `ROLLBACK` and an update task that is registered
    before the save, and [RAP013] for a database change or an event before
    the save.
- [RAP003] is now an error, because the statement ends in a runtime error. It
  also reports EML `MODIFY` in the handlers of feature control,
  authorization, prechecks, `LOCK`, `READ` and functions, and in the saver
  methods after `finalize`.

### Flow map

- Interface behavior definitions: what they expose, and what they leave out
  of the business object behind them. A projection on an interface is
  compared with that interface.
- Extensions of behavior definitions, for which the rules run as well: what
  an extension adds to the entities of a business object, with links to its
  handlers and to what it extends, and its new entities in full. Extensions
  of projections are mapped too.
- Abstract behavior definitions are shown as the structure that they
  describe: their entities, associations and fields.
- A finding that belongs to no card, such as one in a feature control or
  saver method, is shown at the head of its entity, and the count in the bar
  goes there as well. What a rule finds at several places of a method is said
  once, with a link to each place.
- The map says when it is reading a behavior definition and its objects, also
  on the Refresh button. Before, it asked to open a behavior definition until
  everything was read.
- The filter also hides the lanes in which nothing matches, and says how many
  of the fields and side effects do.
- Handlers in the older form `FOR FEATURES` and `FOR AUTHORIZATION` are
  recognized as those for instance features and instance authorization, and
  handlers in the class of an implementation group are shown with their
  entity.
- A managed event names the event it is raised with, and is no longer said to
  lack a `RAISE ENTITY EVENT`.
- Field names and characteristics in the Fields table no longer break in the
  middle when the view is narrow, and the name of the business object behind
  a projection, an interface or an extension has the color of a link.

### VS Code

- RAP Lens for VS Code is no longer a preview. The extension brings this
  changelog along.
- The behavior pool, the projection view and the base of a behavior
  definition are now found in packages with many objects, in packages inside
  the package and in other packages. The search of 0.2.0 gave up after a few
  dozen folders, which a package of ordinary size already has; the map then
  asked to open the behavior pool.
- The flow map is where it was after a restart or a reload of the window, and
  its tab has an icon.
- A click on the flow map says so if there is no file for the object, and,
  for a file opened on its own, that only its folder was searched. Before,
  only the Output view had it.

### GitHub Action and command line

- `uses: Nexform/rap-lens@v0` checks the behavior definitions of an abapGit
  repository, marks the findings in the pull request, lists them in the
  summary of the run and hands them on as a SARIF file.
- `--format github` for annotations of GitHub Actions, and `--sarif` and
  `--summary` to write the findings also to files. Files are named relative
  to the working directory if the folder is inside it, so that GitHub and
  editors find them, and SARIF names the files of namespaced objects as valid
  URIs.

[RAP003]: https://github.com/Nexform/rap-lens/blob/main/docs/rules/RAP003.md
[RAP004]: https://github.com/Nexform/rap-lens/blob/main/docs/rules/RAP004.md
[RAP005]: https://github.com/Nexform/rap-lens/blob/main/docs/rules/RAP005.md
[RAP006]: https://github.com/Nexform/rap-lens/blob/main/docs/rules/RAP006.md
[RAP007]: https://github.com/Nexform/rap-lens/blob/main/docs/rules/RAP007.md
[RAP008]: https://github.com/Nexform/rap-lens/blob/main/docs/rules/RAP008.md
[RAP009]: https://github.com/Nexform/rap-lens/blob/main/docs/rules/RAP009.md
[RAP010]: https://github.com/Nexform/rap-lens/blob/main/docs/rules/RAP010.md
[RAP011]: https://github.com/Nexform/rap-lens/blob/main/docs/rules/RAP011.md
[RAP012]: https://github.com/Nexform/rap-lens/blob/main/docs/rules/RAP012.md
[RAP013]: https://github.com/Nexform/rap-lens/blob/main/docs/rules/RAP013.md

## 0.2.0 - 2026-12-19

- RAP Lens for ABAP Development Tools for VS Code, as a preview on the
  Visual Studio Marketplace and Open VSX: findings, hover and the flow map
  of a behavior definition, with its behavior pool read from the same
  system without being open. The setting `rapLens.readObjects` switches
  that reading off. Also for local abapGit folders.
- The Eclipse client works as in 0.1.1.

## 0.1.1 - 2026-12-17

- The Eclipse update site is signed with the PGP key of Nexform
  Consulting. Eclipse shows that key on the first installation, with its
  fingerprint, instead of a warning about unsigned content.

## 0.1.0 - 2026-12-15

First release: RAP Lens for ABAP Development Tools for Eclipse, and a
command line for abapGit folders. The client for ABAP Development Tools for
VS Code follows.

Flow map of a RAP business object, managed or unmanaged, and of its
projections:

- Lanes for the interaction phase, for the draft actions with Prepare, and
  for the save sequence with its save option, late numbering and saver
  methods.
- On every card: its trigger conditions, feature control and authorization,
  parameter and result, its handler method, and in both directions what it
  runs, calls and triggers.
- Per entity: the data definition, tables, locking, ETags and
  authorization; a field list with what each field triggers and which
  handlers write it; side effects; business events with the methods that
  raise them.
- Projections: what is exposed with `use`, where the projection augments,
  and what it leaves out of its base.
- A filter, entities and lists that fold, a help panel, and a count of
  findings that goes from finding to finding. The view keeps its state
  while the behavior definition is edited.

Lint with stable rule IDs, documented in `docs/rules`:

- RAP001: Validation is not part of the draft determine action Prepare
- RAP002: Declared behavior has no handler method
- RAP003: Validation handler changes data with EML MODIFY

Eclipse:

- Findings as problem markers, also for text that is not saved yet, and
  the flow map in a view that follows the behavior definition in the
  active editor.
- Opening the behavior definition is enough. The local types of the
  behavior pool and, for a projection, its projection views and the base
  behavior definition are read through the session of ABAP Development
  Tools, with read requests only. Preferences > RAP Lens switches this off.
- A link opens its target in ADT, also when it is not open: a handler
  method, a table, a data definition, the implementation class.
- Update site at `https://nexform.github.io/rap-lens/updates/`; every
  release also as a zip file in the GitHub releases.
- Needs Eclipse 2026-06 or later with ADT, and Java 21 or later.

Command line:

- `rap-lens <folder>` analyzes an abapGit folder and writes text, JSON or
  SARIF; `--fail-on` sets the severity that fails a pipeline.

RAP Lens is read-only: it writes nothing to SAP and has no telemetry. The
license notices of the third-party packages in the server and CLI bundles
ship with them as `THIRD-PARTY-NOTICES.txt`.
