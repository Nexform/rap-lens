# RAP Lens for VS Code

A flow map and RAP-specific lint for ABAP RAP business objects, in ABAP
Development Tools for VS Code and in local abapGit folders.

This client is in development and not published yet. RAP Lens for ABAP
Development Tools for Eclipse is released: see the
[repository](https://github.com/Nexform/rap-lens).

## What it does

- Open a behavior definition: RAP Lens reports its findings in the editor
  and in the Problems view, and explains each element of the BDEF on hover.
- Show RAP Flow Map, on the title bar of a behavior definition or in the
  Command Palette, opens its flow map beside the editor: which
  determinations and validations run on which trigger and in which phase,
  with actions, side effects, feature control and fields. The map follows
  the behavior definition you work on, and a click opens the place in the
  source.
- The behavior pool does not need to be open. RAP Lens reads its local
  types from the same system, with the session of ABAP Development Tools.
- RAP Lens only reads. It has no network connection of its own, no
  telemetry and nothing to install on the ABAP system.

Not affiliated with SAP. SAP and ABAP are trademarks of SAP SE.
