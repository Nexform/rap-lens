# Security

## Supported versions

The latest release is supported. Fixes are not ported back to older
releases.

## Reporting a vulnerability

Please do not open a public issue. Use "Report a vulnerability" on the
Security tab of the repository
(https://github.com/Nexform/rap-lens/security/advisories/new). The report
stays private until a fix is released.

## Signed releases

From version 0.1.1 on, the plug-in and the feature of RAP Lens on the
update site are signed with this PGP key:

```
Nexform Consulting (RAP Lens release signing) <greltel15@gmail.com>
Fingerprint: BFC1 876C 68D1 28A4 538E  4A8B 25E9 E4E4 D770 46B4
Expires:     2028-12-16 (extended before that date)
```

Eclipse shows the key on the first installation and asks whether to trust
it. Accept it only if the fingerprint is the same. The key is also on
https://keys.openpgp.org. The other bundles of the update site and the
Node.js embedder of Wild Web Developer keep the signatures of their
publishers.

If the key is ever replaced, this section says so, and the old key is
revoked on keys.openpgp.org.

The VS Code extension is published by the release workflow, after the
maintainer's approval, through trusted publishing: the Visual Studio
Marketplace and Open VSX accept it only from that workflow, and no
publishing token exists. The Marketplace signs the extension when it is
published there, and VS Code checks that signature when it installs from
the Marketplace. The file `rap-lens-vscode-<version>.vsix` of a GitHub
release is the same package; compare its SHA-256 with the one in the
release notes before installing it.

## What RAP Lens does and does not do

- It reads source text that the IDE has open, the objects a behavior
  definition refers to through ABAP Development Tools with its session
  (switchable: in Eclipse under Window > Preferences > RAP Lens, in VS Code
  with the setting `rapLens.readObjects`), or files
  of an abapGit folder given to the command line.
- It opens no network connection and collects no telemetry.
- It writes nothing to an SAP system and needs no SAP credentials.
- It starts one local Node.js process, the language server, and talks to
  it over standard input and output: in Eclipse with the Node.js embedder
  of Wild Web Developer, in VS Code with the Node.js of VS Code.
- In VS Code the flow map is a webview whose content security policy lets
  only its own script and style run and loads nothing.

A report is welcome for anything that breaks one of these statements.
