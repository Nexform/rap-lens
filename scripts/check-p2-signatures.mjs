// Checks the PGP signatures of the Eclipse update site: every artifact of RAP Lens must carry a
// signature that gpg verifies against the public keys in the site metadata and, if a fingerprint
// is given, that was made by that key. Artifacts of others (gson, lsp4j) are left alone: they
// carry the jar signatures of their publishers.
//
// Usage: node scripts/check-p2-signatures.mjs <update site directory> [<expected fingerprint>]
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const OWN_ID = /^io\.github\.nexform\.raplens(\.|$)/;
const FOLDER = { "osgi.bundle": "plugins", "org.eclipse.update.feature": "features" };

const [site, expectedArgument] = process.argv.slice(2);
if (!site) {
  console.error("usage: node scripts/check-p2-signatures.mjs <update site directory> [<fingerprint>]");
  process.exit(2);
}
const expected = expectedArgument?.replace(/\s/g, "").toUpperCase();

const xml = execFileSync("unzip", ["-p", join(site, "artifacts.jar"), "artifacts.xml"], { encoding: "utf8" });

const decode = (text) =>
  text
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");
const attribute = (tag, name) => new RegExp(`\\b${name}=(['"])(.*?)\\1`).exec(tag)?.[2];
const property = (block, name) => {
  const match = new RegExp(`<property name=(['"])${name}\\1 value=(['"])([\\s\\S]*?)\\2`).exec(block);
  return match ? decode(match[3]) : undefined;
};

const siteKeys = property(xml.slice(0, xml.indexOf("<artifacts")), "pgp.publicKeys");
const problems = [];
const checked = [];
const home = mkdtempSync(join(tmpdir(), "rap-lens-gpg-"));
const gpg = (...args) =>
  execFileSync("gpg", ["--batch", "--homedir", home, "--trust-model", "always", ...args], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });

try {
  for (const [, tag, body] of xml.matchAll(/(<artifact\s[^>]*>)([\s\S]*?)<\/artifact>/g)) {
    const id = attribute(tag, "id");
    if (!OWN_ID.test(id)) {
      continue;
    }
    const version = attribute(tag, "version");
    const folder = FOLDER[attribute(tag, "classifier")];
    const file = join(site, folder ?? "", `${id}_${version}.jar`);
    const signatures = property(body, "pgp.signatures");
    const keys = property(body, "pgp.publicKeys") ?? siteKeys;
    if (!folder || !existsSync(file)) {
      problems.push(`${id} ${version}: no file ${file}`);
    } else if (!signatures || !keys) {
      problems.push(`${id} ${version}: no PGP signature or no public key in the metadata`);
    } else {
      const keyFile = join(home, "keys.asc");
      const signatureFile = join(home, "artifact.asc");
      writeFileSync(keyFile, keys);
      writeFileSync(signatureFile, signatures);
      gpg("--import", keyFile);
      let status = "";
      try {
        status = gpg("--status-fd", "1", "--verify", signatureFile, file);
      } catch (error) {
        problems.push(`${id} ${version}: the signature does not verify\n${error.stderr}`);
        continue;
      }
      const fingerprints = [...status.matchAll(/^\[GNUPG:\] VALIDSIG (\S+)/gm)].map((match) => match[1]);
      if (fingerprints.length === 0) {
        problems.push(`${id} ${version}: no valid signature`);
      } else if (expected && !fingerprints.includes(expected)) {
        problems.push(`${id} ${version}: signed by ${fingerprints.join(", ")}, expected ${expected}`);
      } else {
        checked.push(`${id} ${version}: signed by ${fingerprints.join(", ")}`);
      }
    }
  }
} finally {
  rmSync(home, { recursive: true, force: true });
}

if (checked.length + problems.length < 2) {
  problems.push("the plug-in and the feature of RAP Lens were not both found in artifacts.xml");
}
checked.forEach((line) => console.log(`ok: ${line}`));
problems.forEach((line) => console.error(`error: ${line}`));
process.exit(problems.length === 0 ? 0 : 1);
