// Repository invariants from ARCHITECTURE.md section 7: ASCII-only sources, one version everywhere,
// and one license text.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";

const SOURCE = /\.(ts|mjs|js|json|java|xml|css|html|yml|md|MF|properties|target|asbdef|abap)$/;
const files = execFileSync("git", ["ls-files"], { encoding: "utf8" }).split("\n").filter(Boolean);
const problems = [];

for (const file of files.filter((name) => SOURCE.test(name) && name !== "package-lock.json")) {
  const lines = readFileSync(file, "utf8").split("\n");
  lines.forEach((line, index) => {
    // eslint-disable-next-line no-control-regex
    if (/[^\x00-\x7F]/.test(line)) {
      problems.push(`${file}:${index + 1}: non-ASCII character`);
    }
  });
}

const version = JSON.parse(readFileSync("package.json", "utf8")).version;
const expectVersion = (file, actual) => {
  if (actual !== version) {
    problems.push(`${file}: version ${actual ?? "(none)"} differs from ${version}`);
  }
};
for (const file of files.filter((name) => /^(packages\/[^/]+|clients\/vscode)\/package\.json$/.test(name))) {
  expectVersion(file, JSON.parse(readFileSync(file, "utf8")).version);
}
const eclipse = [
  ["clients/eclipse/plugin/META-INF/MANIFEST.MF", /^Bundle-Version: (\d+\.\d+\.\d+)\.qualifier$/m],
  ["clients/eclipse/feature/feature.xml", /<feature[^>]*?\sversion="(\d+\.\d+\.\d+)\.qualifier"/s],
  ["clients/eclipse/pom.xml", /<version>(\d+\.\d+\.\d+)-SNAPSHOT<\/version>/],
  // The modules name the version of their parent.
  ...["plugin", "feature", "site"].map((module) => [
    `clients/eclipse/${module}/pom.xml`,
    /<parent>.*?<version>(\d+\.\d+\.\d+)-SNAPSHOT<\/version>/s,
  ]),
];
for (const [file, pattern] of eclipse.filter(([name]) => existsSync(name))) {
  expectVersion(file, pattern.exec(readFileSync(file, "utf8"))?.[1]);
}

// The install wizard shows the license from feature.xml, so it must be the text of LICENSE.
const feature = "clients/eclipse/feature/feature.xml";
if (existsSync(feature)) {
  const shown = readFileSync(feature, "utf8");
  const license = readFileSync("LICENSE", "utf8")
    .split("\n")
    .filter((line) => line.trim() !== "");
  if (!license.every((line) => shown.includes(line))) {
    problems.push(`${feature}: the license text differs from LICENSE`);
  }
}

if (problems.length > 0) {
  console.error(problems.join("\n"));
  process.exit(1);
}
console.log(`ok: ${files.length} files, version ${version}`);
