# 0029 · Commands, the command stack and undo by recording

## Context

Phase 3 starts with the editing domain: commands, a command stack and read-only resources, which every user edit goes through and the sync client re-executes on rebase. The specification asks for EMF.Edit's commands (`SetCommand`, `AddCommand`, `RemoveCommand`, `MoveCommand`, `ReplaceCommand`, `DeleteCommand`, `CompoundCommand`) and for "recording, not hand-written undo": each command runs inside a change recorder and undo applies the reversed description.

Java EMF.Edit undoes its commands by hand-written inverse operations. Its undo sends other notifications than applying a recorded change description does: for example a touch for undoing a set to the same value, and items removed one by one where the change model makes a list equal to its earlier value. So EMF.Edit alone is not the oracle for Sapwood's undo.

## Decision

- **A separate package**, `@emf-sapwood/edit`, depending on the core and on `@emf-sapwood/change`, as the specification drafts it.
- **`RecordingCommand`** is the base of every command: a command says in `prepare` whether it can run and in `doExecute` what it changes; `execute` runs `doExecute` inside a `ChangeRecorder`, and `undo` and `redo` call `applyAndReverse` on what was recorded. A command of an application's own gets undo for free. The recorder watches the domain's resource set and the root of any object the command names that is outside it.
- **The oracle is split** in the conformance harness. Each EMF.Edit command runs inside EMF.Edit's own `ChangeCommand`, which records it with Java EMF's change model and undoes and redoes by applying what it recorded, on the same roots as Sapwood. So what a command does is EMF.Edit's, and how it is undone is Java EMF's change model, both recorded on Java EMF.
- **What EMF.Edit does on execute**, as recorded, and followed:
  - `SetCommand` on a single-valued reference with an opposite: when the old object's opposite is a list, the owner is first removed from that list; when the new object's opposite is single-valued and holds something else, the new object lets go of it first; then the reference is set (with a touch when it was set to null this way).
  - `SetCommand` on a many-valued reference with an opposite: with a many-valued opposite, each value now held first lets go of the owner; with a single-valued one, each new value first lets go of what it holds and then has its opposite set to null. Then the list is set.
  - `RemoveCommand` removes values one at a time from the last position to the first.
  - `DeleteCommand` removes each object from its container (or resource), then clears every reference in the resource set to the deleted objects and their contents, in content order. Objects outside the resource set keep theirs. Its affected objects are the container of each deleted object, once per object.
  - `canExecute`, `result` and `affectedObjects` as `edit/can-execute` and the other scenarios record them; an owner in a read-only resource cannot be changed, a value taken out of one can be.
- **The command stack** is EMF.Edit's `BasicCommandStack` as recorded: executing drops what could be redone, a command that cannot execute is disposed and leaves the stack as it is, listeners hear of execute, undo, redo and flush but not of `saveIsDone`, and `isSaveNeeded` compares the command on top with the one saved at.
- **Read-only resources**: the domain's `setReadOnly` decides; otherwise a resource loaded read-only (an older version, ADR 0024) is read-only.

## Two corrections found on the way

- **Core**: setting a container reference to null on an object that has no container is a touch, as Java EMF reports it (`containment/set-lists-with-inverses`, which also records `eSet` on lists with inverses).
- **Change**: a touch counts for the order in which the recorder keeps changed objects, as in Java EMF, so a description applies its changes in Java's order. A touch on a containment does not count as an object joining or leaving.

## Consequences

- Undo notifications follow Java EMF's change model, not EMF.Edit's own undo. A user interface sees the same final state either way.
- Some of EMF.Edit's steps for references with opposites are fitted to recordings, not documented. A `SetCommand` on a many-valued reference whose opposite is single-valued, where values leave the list, is not recorded.
- EMF.Edit commands work out some state the first time `canExecute` is asked, so an unset made before another change can restore a stale value on its own undo. Sapwood's commands read the model when they execute, and scenarios make each command just before it runs.
- `DeleteCommand` on EMF.Edit needs item providers; the harness's domain uses EMF.Edit's reflective ones.
- Every command attaches a recorder to the whole resource set while it runs, which costs time on very large models. One long-lived recorder per domain is the obvious improvement if that shows.
- Not here yet: validation, `StrictCompoundCommand`, `CopyCommand` and drag-and-drop commands, and notifications sent once per command instead of as they happen.
