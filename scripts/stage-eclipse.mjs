// Copies the built server and UI bundles into the Eclipse plug-in, where Tycho packages them.
import { cpSync, mkdirSync } from "node:fs";

const plugin = "clients/eclipse/plugin";
mkdirSync(`${plugin}/server`, { recursive: true });
mkdirSync(`${plugin}/web`, { recursive: true });
cpSync("packages/server/dist/server.cjs", `${plugin}/server/server.cjs`);
// The server bundle contains third-party packages; their notices are packaged next to it.
cpSync("packages/server/dist/THIRD-PARTY-NOTICES.txt", `${plugin}/server/THIRD-PARTY-NOTICES.txt`);
cpSync("packages/webview/dist/flowmap.js", `${plugin}/web/flowmap.js`);
cpSync("packages/webview/dist/flowmap.css", `${plugin}/web/flowmap.css`);
console.log("staged server and web bundles for the Eclipse plug-in");
