// Repository invariants from ARCHITECTURE.md section 7: ASCII-only sources and one version everywhere.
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
for (const file of files.filter((name) => /^packages\/[^/]+\/package\.json$/.test(name))) {
  expectVersion(file, JSON.parse(readFileSync(file, "utf8")).version);
}
const eclipse = [
  ["clients/eclipse/plugin/META-INF/MANIFEST.MF", /^Bundle-Version: (\d+\.\d+\.\d+)\.qualifier$/m],
  ["clients/eclipse/feature/feature.xml", /<feature[^>]*?\sversion="(\d+\.\d+\.\d+)\.qualifier"/s],
  ["clients/eclipse/pom.xml", /<version>(\d+\.\d+\.\d+)-SNAPSHOT<\/version>/],
];
for (const [file, pattern] of eclipse.filter(([name]) => existsSync(name))) {
  expectVersion(file, pattern.exec(readFileSync(file, "utf8"))?.[1]);
}

if (problems.length > 0) {
  console.error(problems.join("\n"));
  process.exit(1);
}
console.log(`ok: ${files.length} files, version ${version}`);
