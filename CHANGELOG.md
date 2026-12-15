# Changelog

All notable changes to RAP Lens are recorded here. The project follows
[Semantic Versioning](https://semver.org/); one version covers all packages
and both IDE clients.

## Unreleased

- Repository skeleton: npm workspaces, strict TypeScript, ESLint import bans
  for core and server, Prettier, Vitest and CI.
- core: tolerant BDEF parser with source positions for every element.
- core: behavior pool handlers through @abaplint/core, name normalizer for
  abapGit, ABAP file formats and ADT for Eclipse, BO model and flow graph.
- Rules RAP001, RAP002 and RAP003 with fixtures and documentation. RAP002
  is informational, because the ABAP syntax check reports the same gap on
  the implementation class.
- cli: `rap-lens <folder>` for abapGit folders with text, JSON and SARIF
  output and `--fail-on`.
- server: language server with diagnostics, hover, `rapLens/flowMap` and
  `rapLens/readObject`; sources come only from the client.
- webview: flow-map UI with lanes for interaction, draft and the save
  sequence, related-element highlighting and links into the sources.
- Flow map for unmanaged business objects: standard operations and creates
  by association link to their handler methods; early numbering, lock and
  read handlers are listed with the entity.
- Flow map: the save sequence names the save option (managed, additional or
  unmanaged save), late numbering and the saver methods of each step.
- Flow map: business events appear in the save step, with their parameter
  and the methods that raise them with RAISE ENTITY EVENT.
- Flow map: a field list per entity with the characteristics of each field,
  what it triggers and which handlers write it; locking, ETags,
  authorization and tables of the entity; parameter, result and default
  functions on the cards.
- Flow map for projection behavior definitions: what is exposed with `use`,
  augment methods, and what the projection leaves out of its base.
- Flow map: every card names what it leads to and what leads to it (runs
  and run by, calls and called by, triggers and triggered by). A name in
  such a row selects that card, also in another entity.
- Flow map: `authorization` of operations and actions as a badge, and the
  strict mode with its number.
- Flow map: the characteristics of an entity lead to their place in the
  behavior definition, with the table, field or association selected, so
  that F3 in the editor opens it.
- Flow map: a filter (press `/`), entities and field lists that fold, a
  count of findings that goes from finding to finding, and a help panel.
  Filter, folded parts and the selected card are kept while the behavior
  definition is edited.
- Flow map: lanes lie in one column where the view is too narrow for them
  side by side; on wide views the controls end where the entities end. A
  projection has no empty save lane.
- The license notices of the third-party packages in the server and CLI
  bundles ship with them as `THIRD-PARTY-NOTICES.txt`.
- Eclipse client: follows the file buffers of ADT editors, shows findings as
  problem markers and the flow map in a view; built with Tycho in CI.
- Contributor documentation: CONTRIBUTING.md, SECURITY.md, issue forms and
  the release steps in docs/RELEASING.md.
- Eclipse: opening the behavior definition is enough. The local types of
  the behavior pool and, for a projection, its projection views and the
  base behavior definition are read through the session of ABAP Development
  Tools, with read requests only. Preferences > RAP Lens switches this off.
- Eclipse: a link opens its target in ADT also when it is not open. The
  data definition, the tables and the implementation class of an entity
  open in their own editors.
- Eclipse: update site at `https://nexform.github.io/rap-lens/updates/`;
  every release also as a zip file in the GitHub releases.
