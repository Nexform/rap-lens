# RAP Lens

**See how an ABAP RAP business object behaves, inside ADT for VS Code.**
Open a behavior definition and RAP Lens draws a flow map of its
determinations, validations, actions and side effects, and checks it with
RAP-specific lint.

![A behavior definition in ABAP Development Tools for VS Code with its flow map beside it: the operations, actions and determinations of the interaction phase, the draft actions and Prepare, and the determinations and validations of the save sequence.](https://raw.githubusercontent.com/Nexform/rap-lens/main/docs/images/flow-map-vscode.png)

- **Flow map**: which determinations and validations run, on which trigger
  and in which phase (interaction, draft Prepare, save sequence), next to
  operations, actions, feature control, authorization, numbering, side
  effects and business events.
- **Links** from every element to its declaration in the behavior
  definition and to its handler method in the behavior pool, also when the
  class is not open.
- **Fields and projections**: what each field triggers and which handlers
  write it; what a projection or an interface exposes and what it leaves out
  of its base; what an extension adds.
- **RAP-specific lint** with stable rule IDs, in the Problems view.

**Read-only.** RAP Lens reads through ABAP Development Tools for VS Code,
with its session and your authorizations. It writes nothing to SAP,
collects no telemetry and installs nothing in the backend.

**Requirements:** VS Code 1.95 or later and ABAP Development Tools for VS
Code, installed from SAP. RAP Lens does not contain or redistribute it. A
local abapGit folder works without it.

## Getting started

1. Open a behavior definition. Findings appear in the Problems view and in
   the editor, also for text that is not saved yet, and hovering over an
   element explains it.
2. Open the map with "Show RAP Flow Map" on the title bar of the editor,
   or in the Command Palette. The map opens beside the editor and follows
   the behavior definition in the active editor.

Opening the behavior definition is enough: RAP Lens reads the objects it
refers to, so handler methods are linked without the behavior pool being
open. A click on the map opens its target in a tab of its own: an element
of the behavior definition, a handler method in the local types of its
class, a data definition, a table.

## What RAP Lens reads

- The local types of the behavior pool and, for a projection or an
  interface, its projection views and the base behavior definition; for an
  extension, the interface that it uses and what is behind that. Nothing
  else.
- Through the file system of ABAP Development Tools for VS Code, with its
  session: RAP Lens lists the folders of the system from the package of
  the behavior definition, as the Explorer does, and reads the files it
  needs. It has no credentials and no connection of its own.
- A source that is open in an editor is taken from the editor, with its
  unsaved changes. What is not open is read once per behavior definition
  and again with "Refresh" in the map.
- To switch reading off: the setting `rapLens.readObjects` (Settings >
  RAP Lens > Read Objects), applied with the next "Refresh". Handler
  methods are then linked when the local types of the behavior pool are
  open. A click on the map still opens the object it names.

## If something does not work

- View > Output, channel "RAP Lens": one line per object read, with its
  time, and any error.
- The setting `rapLens.trace.server` logs the messages between VS Code and
  the language server in the same channel.
- Report an issue at
  [github.com/Nexform/rap-lens/issues](https://github.com/Nexform/rap-lens/issues).

This is a preview. Open source (MIT) by Nexform Consulting. Documentation,
rules and issues:
[github.com/Nexform/rap-lens](https://github.com/Nexform/rap-lens). Not
affiliated with SAP. SAP and ABAP are trademarks of SAP SE.
