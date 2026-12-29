// Checks what a package for users holds: the bundles that both IDEs ship, their notices and the license,
// and nothing that must stay out (sources, node_modules, bundles of SAP). CI and the release run it.
// usage: node scripts/check-package.mjs vsix <file.vsix> | eclipse <p2 repository folder>
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";

/** The VSIX holds exactly these files; vsce adds the first two. */
const VSIX = [
  "[Content_Types].xml",
  "extension.vsixmanifest",
  "extension/package.json",
  "extension/readme.md",
  "extension/changelog.md",
  "extension/LICENSE.txt",
  "extension/images/icon.png",
  "extension/dist/extension.js",
  "extension/dist/THIRD-PARTY-NOTICES.txt",
  "extension/dist/server/server.cjs",
  "extension/dist/server/THIRD-PARTY-NOTICES.txt",
  "extension/dist/web/flowmap.js",
  "extension/dist/web/flowmap.css",
];
/** The Eclipse plug-in holds these files beside its classes. */
const PLUGIN = ["server/server.cjs", "server/THIRD-PARTY-NOTICES.txt", "web/flowmap.js", "web/flowmap.css"];
const SITE = ["p2.index", "content.jar", "artifacts.jar"];

const entries = (zip) =>
  execFileSync("unzip", ["-Z1", zip], { encoding: "utf8" }).split("\n").filter(Boolean);

function checkVsix(file) {
  const found = entries(file);
  return [
    ...VSIX.filter((entry) => !found.includes(entry)).map((entry) => `${entry} is missing from the VSIX`),
    ...found.filter((entry) => !VSIX.includes(entry)).map((entry) => `${entry} must not be in the VSIX`),
  ];
}

function checkSite(repository) {
  if (!existsSync(`${repository}/plugins`)) {
    return [`${repository} is not a p2 repository with plug-ins`];
  }
  const bundles = ["plugins", "features"].flatMap((folder) => readdirSync(`${repository}/${folder}`));
  const plugin = bundles.find((name) => /^io\.github\.nexform\.raplens_.+\.jar$/.test(name));
  const found = plugin ? entries(`${repository}/plugins/${plugin}`) : [];
  return [
    ...(plugin ? [] : ["the plug-in is missing from the update site"]),
    ...(plugin
      ? PLUGIN.filter((entry) => !found.includes(entry)).map(
          (entry) => `${entry} is missing from the plug-in`,
        )
      : []),
    // ADT is only compiled against: nothing of SAP may end up in the update site.
    ...bundles
      .filter((name) => /com\.sap/i.test(name))
      .map((name) => `${name}: the update site must not contain SAP bundles`),
    ...SITE.filter((file) => !existsSync(`${repository}/${file}`)).map(
      (file) => `${file} is missing from the update site`,
    ),
  ];
}

const [kind, path] = process.argv.slice(2);
const check = { vsix: checkVsix, eclipse: checkSite }[kind];
if (!check || !path) {
  console.error("usage: node scripts/check-package.mjs vsix <file.vsix> | eclipse <p2 repository folder>");
  process.exit(2);
}
const problems = check(path);
for (const problem of problems) {
  console.log(`::error::${problem}`);
}
if (problems.length > 0) {
  process.exit(1);
}
console.log(`${path}: ok`);
