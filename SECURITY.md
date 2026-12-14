# Security

## Supported versions

The latest release is supported. Fixes are not ported back to older
releases.

## Reporting a vulnerability

Please do not open a public issue. Use "Report a vulnerability" on the
Security tab of the repository
(https://github.com/Nexform/rap-lens/security/advisories/new). The report
stays private until a fix is released.

## What RAP Lens does and does not do

- It reads source text that the IDE has already opened, or files of an
  abapGit folder given to the command line.
- It opens no network connection and collects no telemetry.
- It writes nothing to an SAP system and needs no SAP credentials.
- In Eclipse it starts one local Node.js process, the language server, and
  talks to it over standard input and output.

A report is welcome for anything that breaks one of these statements.
