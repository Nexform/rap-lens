# RAP Lens

RAP Lens shows how an ABAP RAP business object behaves, inside the IDE:

- A **flow map** per business object: which determinations and validations
  run, on which trigger and in which phase (interaction, draft Prepare, save
  sequence), next to actions, feature control, authorization and side
  effects, each linked to its handler method.
- **RAP-specific lint** with stable rule IDs, documented in
  [docs/rules](docs/rules).

It is read-only and offline: it reads only what the IDE has already opened,
sends nothing anywhere, needs no SAP credentials and installs nothing in the
backend. RAP Lens is an open-source project by Nexform Consulting and is not
affiliated with SAP.

Status: version 0.1.0 is in development. The Eclipse client comes first; the
client for ABAP Development Tools for VS Code follows.

## Eclipse with ABAP Development Tools

Requirements: an Eclipse release that ADT supports (2026-06 or later) and
ADT itself.

1. Help > Install New Software > Add > Archive, and select the RAP Lens
   update site archive.
2. Install "RAP Lens" and restart. The Node.js runtime for the language
   server comes with the "Node.js embedder" of Wild Web Developer, which the
   installer adds from the Eclipse update sites.
3. Open a behavior definition. Findings appear in the Problems view and in
   the editor ruler.
4. Open the map with "Show RAP Flow Map" in the editor's context menu, or
   through Window > Show View > Other > RAP Lens > RAP Flow Map.

Handler methods are linked when the behavior pool is open in an editor,
with its Local Types.

## Command line

```
npm ci
npm run build
node packages/cli/dist/rap-lens.cjs [--format text|json|sarif] [--fail-on error|warning|info|never] <abapGit folder>
```

The exit code is 1 if a finding reaches the `--fail-on` severity (default:
warning), so the command fits into a CI pipeline; `--format sarif` writes
SARIF 2.1.0 for code scanning.

## Rules

| ID                            | Default | Title                                                        |
| ----------------------------- | ------- | ------------------------------------------------------------ |
| [RAP001](docs/rules/RAP001.md) | info    | Validation is not part of the draft determine action Prepare |
| [RAP002](docs/rules/RAP002.md) | info    | Declared behavior has no handler method                      |
| [RAP003](docs/rules/RAP003.md) | warning | Validation handler changes data with EML MODIFY              |

A comment in the behavior definition switches a rule off:
`// rap-lens-disable-next-line RAP001` for the next line, or
`// rap-lens-disable RAP001` for the whole behavior definition.

## Development

The design is described in [ARCHITECTURE.md](ARCHITECTURE.md). All logic
lives in TypeScript packages; the IDE clients stay thin.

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

## License

[MIT](LICENSE)
