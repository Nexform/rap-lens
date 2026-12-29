# Contributing to RAP Lens

Thank you for helping. This page says how the project is built and what a
change needs before it can be merged.

## No client code, no system data

RAP Lens is developed in the open. Never put customer code, SAP system
names, user names, or anything copied from a productive system into an
issue, a pull request, a fixture or a screenshot. Use a synthetic example,
or a public SAP sample and name its license.

## Setup

Node.js 22 or later, for the end-to-end tests in VS Code 24.5 or later; for
the Eclipse client also Java 21 and Maven.

```
npm ci
npm run check       # ASCII-only sources, one version, one license text
npm run lint        # ESLint and Prettier, TypeScript and Java
npm run typecheck
npm test
npm run build
npm run smoke       # starts the bundled language server once
```

The Eclipse plug-in is built with Tycho and needs network access to the
Eclipse update sites and to SAP's update site for ADT
(`https://tools.hana.ondemand.com/latest/`). The ADT bundles are only
compiled against and never packaged:

```
npm run build && npm run stage:eclipse
cd clients/eclipse && mvn verify
```

The update site is then in `clients/eclipse/site/target/repository`.

The VS Code extension is packaged with @vscode/vsce:

```
npm run build && npm run stage:vscode
npm run package --workspace clients/vscode
```

The VSIX is then `clients/vscode/rap-lens-<version>.vsix`; VS Code installs
it with Extensions > ... > Install from VSIX. CI checks that it holds
exactly the files it should, with
`node scripts/check-package.mjs vsix <file>`; a new file in the extension
goes into `.vscodeignore` and into that script.

The end-to-end tests run that VSIX in a real VS Code, which they download,
beside a stand-in for ADT. With `oldest` they take the oldest VS Code that
the extension allows; without a display, put `xvfb-run -a` in front:

```
npm run test:vscode
npm run test:vscode oldest
```

## Where a change belongs

[ARCHITECTURE.md](ARCHITECTURE.md) describes the design. In short:

- All logic is in `packages/core`: BDEF parser, behavior pool reader, model,
  rules and flow graph. Core has no IDE imports and does no I/O.
- `packages/server` wires core to LSP. It never reads disk or network; every
  source comes from the client.
- `packages/webview` is the flow-map UI, one bundle for every IDE.
- `clients/*` stay thin: they connect an IDE to the server and the UI.

If a change needs logic in a client, it is probably in the wrong place.

ARCHITECTURE.md section 4.1 has a table of the modules of core. The usual
changes touch these places:

- **A BDEF statement that is not read yet**: a field in `bdef/ast.ts`, a
  parser function in `bdef/elements.ts` with an entry in its list, a test
  in `parser.test.ts`. The parser never throws; a statement it cannot read
  stays in the tree as `unknown`.
- **Something new on a card**: derive it in `graph/nodes.ts` (or
  `edges.ts` for a relation), add it to `graph/types.ts`, show it in
  `packages/webview/src/card.ts`. The hover text of the language server in
  `packages/server/src/hover.ts` reads the same graph.
- **A handler declaration or an EML statement that is not recognized**:
  `abap/pool.ts` or `abap/eml.ts`, with a test in `pool.test.ts`.
- **A control of the map**: its own module next to `filter.ts` and
  `collapse.ts`; what it must remember across renders goes into
  `state.ts`.

Before and after a change that should not alter behavior, render the
fixtures and compare: the tests in `packages/webview/test` build maps from
the fixtures of core, so a difference shows there.

## Rules

Precision comes before recall: a wrong finding costs more trust than a
missing one.

A rule needs, in the same pull request:

- an ID (`RAP004`, ...), a title, a default severity and a rationale;
- `docs/rules/<ID>.md`, with a "Limits" section;
- fixtures in `packages/core/test/fixtures/<ID>/`: at least `positive` and
  one `negative*`, all synthetic;
- no finding on the public SAP samples that is not checked by hand and
  explained in the pull request;
- suppression through the BDEF comment, which the rule runner provides.

If a RAP semantic is not certain, write "Verify in ADT" in the rule page
and say in the pull request what has to be checked on a system. If in
doubt, lower the severity or do not ship the rule.

## Pull requests

- Small, one topic each. Describe what changed and how it was tested.
- Tests for every fix: a fix without a test that fails before it is not
  done.
- Source files are ASCII only. Code, comments and documentation are in
  English.
- Every new dependency is justified in one line in the pull request.
- RAP Lens stays read-only: no writing to SAP, no telemetry and no network
  access of its own. The Eclipse client reads through ADT's session, and
  every call into ADT is in `Adt.java`.
- Add a line to `CHANGELOG.md` under "Unreleased" for anything a user
  notices.

Nothing counts as tested in an IDE until the maintainer has run it in
Eclipse with ADT; say in the pull request what should be tried there.
