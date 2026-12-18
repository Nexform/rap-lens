# RAP Lens Spike (throwaway)

Host spike for RAP Lens on ABAP Development Tools for VS Code: questions A1 to
A8 of ARCHITECTURE.md section 8.2, on the real language server and the real
flow map. Not for distribution, never merged. The findings go into
ARCHITECTURE.md section 9.

On top of A1 to A8 it shows:

- whether core identifies the URIs of ADT for VS Code (`identity=` in the log),
- whether a file read through `workspace.fs` has the URI of the open document
  (`[open, same URI]`), which the server relies on since #48,
- whether the real flow map bundle works in a VS Code webview,
- whether `server.cjs` runs on the Node of the extension host.

Build: `npm ci && npm run build` in the repository root, then in this folder
`npm install && npm run build && npm run package`.

Everything goes to the output channel "RAP Lens Spike". The setting
`rapLensSpike.trace.server` (default `messages`) logs the LSP traffic there;
`verbose` also logs source text, so do not use it with customer code.
