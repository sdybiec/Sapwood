# @emf-sapwood/edit

The editing domain for **Sapwood for TypeScript**: commands, a command stack and read-only resources, shaped like Java EMF.Edit. One model. Every platform.

Status: phase 3. Commands and the command stack are here and checked against traces recorded on Java EMF (`conformance/scenarios/edit`).

```ts
import { AddCommand, EditingDomain, SetCommand } from "@emf-sapwood/edit";

const domain = new EditingDomain(resourceSet);
domain.execute(new SetCommand(domain, book, titleFeature, "Sapwood"));
domain.execute(new AddCommand(domain, shelf, booksFeature, [book]));

domain.commandStack.undo();
domain.commandStack.redo();
domain.commandStack.isSaveNeeded; // since the last saveIsDone()
```

Undo is recorded, not written: each command runs inside a `ChangeRecorder` from `@emf-sapwood/change`, and undo and redo apply what was recorded. A command of your own only says what it does:

```ts
import { RecordingCommand } from "@emf-sapwood/edit";

class RenameAll extends RecordingCommand {
  protected prepare(): boolean {
    return true;
  }
  protected doExecute(): void {
    // change the model; undo comes for free
  }
}
```

- Commands: `SetCommand` (with `UNSET_VALUE` to unset), `AddCommand`, `RemoveCommand`, `MoveCommand`, `ReplaceCommand`, `DeleteCommand` (removes objects and clears every reference to them in the resource set) and `CompoundCommand`, each with `canExecute`, `execute`, `undo`, `redo`, `result` and `affectedObjects`.
- `CommandStack`: linear undo and redo, a save point, listeners.
- `EditingDomain`: a resource set and its command stack; `setReadOnly(resource, flag)`, and resources loaded read-only are read-only.

Validation is in [`@emf-sapwood/validation`](../validation/README.md).

See [ADR 0029](https://github.com/sdybiec/Sapwood/blob/main/docs/decisions/0029-commands-and-undo-by-recording.md).
