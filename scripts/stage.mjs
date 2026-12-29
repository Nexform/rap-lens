// Copies the built server and UI bundles into a client, which packages them: both IDEs ship the
// same files (ARCHITECTURE.md section 6).
// usage: node scripts/stage.mjs eclipse|vscode
import { cpSync } from "node:fs";

const SERVER = ["packages/server/dist/server.cjs", "packages/server/dist/THIRD-PARTY-NOTICES.txt"];
const WEB = ["packages/webview/dist/flowmap.js", "packages/webview/dist/flowmap.css"];
const TARGETS = {
  // Tycho packages the plug-in folder.
  eclipse: [
    [SERVER, "clients/eclipse/plugin/server"],
    [WEB, "clients/eclipse/plugin/web"],
  ],
  // vsce packages the extension folder; Marketplace and Open VSX show its LICENSE and its changelog.
  vscode: [
    [SERVER, "clients/vscode/dist/server"],
    [WEB, "clients/vscode/dist/web"],
    [["LICENSE", "CHANGELOG.md"], "clients/vscode"],
  ],
};

const target = process.argv[2];
if (!(target in TARGETS)) {
  console.error(`usage: node scripts/stage.mjs ${Object.keys(TARGETS).join("|")}`);
  process.exit(1);
}
for (const [files, folder] of TARGETS[target]) {
  for (const file of files) {
    cpSync(file, `${folder}/${file.split("/").at(-1)}`);
  }
}
console.log(`staged the bundles for ${target}`);
