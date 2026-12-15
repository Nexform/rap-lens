// Writes the license notices of every third-party package that esbuild put into a bundle.
// The bundles are minified, which removes the notices from the code; the licenses ask for them
// to travel with every copy.
// usage, from the folder esbuild ran in: node third-party-notices.mjs <metafile> <out>
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const [metafile, out] = process.argv.slice(2);
const MARKER = "node_modules/";
const NOTICE_FILE = /^(licen[sc]e|notice|thirdpartynotices)/i;
const RULE = "=".repeat(80);

/** Package name to its folder, for every input of the bundle that comes from node_modules. */
const packages = new Map();
for (const input of Object.keys(JSON.parse(readFileSync(metafile, "utf8")).inputs)) {
  const at = input.lastIndexOf(MARKER);
  if (at >= 0) {
    const [scope, name] = input.slice(at + MARKER.length).split("/");
    const full = scope.startsWith("@") ? `${scope}/${name}` : scope;
    packages.set(full, join(input.slice(0, at), MARKER, full));
  }
}

const sections = [...packages].sort().map(([name, folder]) => {
  const manifest = JSON.parse(readFileSync(join(folder, "package.json"), "utf8"));
  const repository = typeof manifest.repository === "string" ? manifest.repository : manifest.repository?.url;
  const author = typeof manifest.author === "string" ? manifest.author : manifest.author?.name;
  const notices = readdirSync(folder)
    .filter((file) => NOTICE_FILE.test(file))
    .sort()
    .map((file) => readFileSync(join(folder, file), "utf8").trim());
  return [
    RULE,
    `${name} ${manifest.version}`,
    `License: ${manifest.license ?? "see below"}`,
    ...(author ? [`Author: ${author}`] : []),
    ...(repository ? [`Source: ${repository}`] : []),
    RULE,
    // A package without a license file is still named with its license and where its text is.
    ...(notices.length > 0 ? notices : ["The package contains no license file; see its source."]),
    "",
  ].join("\n");
});

// Both bundles contain third-party code; none found means the metafile is not what it should be.
if (sections.length === 0) {
  console.error(`no third-party packages found in ${metafile}`);
  process.exit(1);
}
writeFileSync(
  out,
  [
    "RAP Lens includes the following third-party packages in this bundle.",
    "Each is listed with its version, its license and the notices it ships.",
    "",
    ...sections,
  ].join("\n"),
);
console.log(`${out}: ${sections.length} packages`);
