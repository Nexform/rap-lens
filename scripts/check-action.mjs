// Checks the SARIF file that the action of this repository wrote for the fixtures of RAP001 (ci.yml).
// usage: node scripts/check-action.mjs <file.sarif>
import { readFileSync } from "node:fs";

const EXPECTED = Array(2).fill("RAP001 packages/core/test/fixtures/RAP001/positive.bdef.asbdef");

const [{ results }] = JSON.parse(readFileSync(process.argv[2], "utf8")).runs;
const found = results.map(
  ({ ruleId, locations: [{ physicalLocation }] }) => `${ruleId} ${physicalLocation.artifactLocation.uri}`,
);
if (found.join() !== EXPECTED.join()) {
  console.error(`expected:\n${EXPECTED.join("\n")}\nfound:\n${found.join("\n")}`);
  process.exit(1);
}
console.log(`the action found ${found.length} findings, as expected`);
