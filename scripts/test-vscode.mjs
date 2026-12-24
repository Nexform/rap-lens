// Runs the end-to-end tests of clients/vscode in a real VS Code, with the VSIX installed as a user does it
// and a stand-in for ADT for VS Code beside it (ARCHITECTURE.md 4.6). Downloads VS Code if it is not there.
// usage: node scripts/test-vscode.mjs [oldest]   the oldest VS Code that the extension allows, else the latest
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { runTests, runVSCodeCommand } from "@vscode/test-electron";
import { build } from "esbuild";

const DEVTOOLS_PORT = 9333;
const client = resolve("clients/vscode");
const tests = join(client, "test/e2e");
const { version, engines } = JSON.parse(readFileSync(join(client, "package.json"), "utf8"));
// A new profile for every run: nothing that an earlier run left can decide a test.
const profile = mkdtempSync(join(tmpdir(), "rap-lens-"));
const profileArgs = [`--user-data-dir=${join(profile, "user")}`, `--extensions-dir=${join(profile, "ext")}`];
const vscode = {
  version: process.argv[2] === "oldest" ? engines.vscode.replace("^", "") : "stable",
  cachePath: join(tmpdir(), "rap-lens-vscode"),
};

try {
  await build({
    entryPoints: [join(tests, "adt.ts"), join(tests, "tests.ts")],
    outdir: join(tests, "dist"),
    bundle: true,
    platform: "node",
    target: "node20",
    external: ["vscode"],
  });
  const vsix = join(client, `rap-lens-${version}.vsix`);
  await runVSCodeCommand([...profileArgs, "--install-extension", vsix], vscode);
  await runTests({
    ...vscode,
    extensionDevelopmentPath: tests,
    extensionTestsPath: join(tests, "dist/tests.js"),
    extensionTestsEnv: { RAP_LENS_DEVTOOLS_PORT: String(DEVTOOLS_PORT) },
    launchArgs: [
      join(tests, "e2e.code-workspace"),
      ...profileArgs,
      `--remote-debugging-port=${DEVTOOLS_PORT}`,
    ],
  });
} catch (error) {
  // The output "RAP Lens" of the failed run, which goes with the profile.
  for (const file of readdirSync(profile, { recursive: true }).filter((name) =>
    /RAP Lens\.log$/.test(name),
  )) {
    console.error(readFileSync(join(profile, file), "utf8"));
  }
  throw error;
} finally {
  rmSync(profile, { recursive: true, force: true, maxRetries: 5 });
}
