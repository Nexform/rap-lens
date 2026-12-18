// Bundles the spike extension and copies the real server and flow map bundles next to it.
// Run `npm run build` in the repository root first.
import { cpSync, existsSync, mkdirSync } from "node:fs";
import { build } from "esbuild";

const assets = [
  ["../../packages/server/dist/server.cjs", "dist/server.cjs"],
  ["../../packages/server/dist/THIRD-PARTY-NOTICES.txt", "dist/THIRD-PARTY-NOTICES.txt"],
  ["../../packages/webview/dist/flowmap.js", "dist/web/flowmap.js"],
  ["../../packages/webview/dist/flowmap.css", "dist/web/flowmap.css"],
];
for (const [from] of assets) {
  if (!existsSync(from)) {
    console.error(`${from} is missing: run "npm run build" in the repository root first`);
    process.exit(1);
  }
}

await build({
  entryPoints: ["src/extension.ts"],
  bundle: true,
  platform: "node",
  target: "node20",
  format: "cjs",
  external: ["vscode"],
  outfile: "dist/extension.js",
});
mkdirSync("dist/web", { recursive: true });
for (const [from, to] of assets) {
  cpSync(from, to);
}
console.log("built dist/extension.js with the server and flow map bundles");
