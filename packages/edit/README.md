# @sapwood/edit

The editing domain for **Sapwood for TypeScript**: commands, a command stack and read-only resources, shaped like Java EMF.Edit. One model. Every platform.

Status: phase 3. Commands, the command stack and validation are here and checked against traces recorded on Java EMF (`conformance/scenarios/edit` and `conformance/scenarios/validation`).

```ts
import { AddCommand, EditingDomain, SetCommand } from "@sapwood/edit";

const domain = new EditingDomain(resourceSet);
domain.execute(new SetCommand(domain, book, titleFeature, "Sapwood"));
domain.execute(new AddCommand(domain, shelf, booksFeature, [book]));

domain.commandStack.undo();
domain.commandStack.redo();
domain.commandStack.isSaveNeeded; // since the last saveIsDone()
```

Undo is recorded, not written: each command runs inside a `ChangeRecorder` from `@sapwood/change`, and undo and redo apply what was recorded. A command of your own only says what it does:

```ts
import { RecordingCommand } from "@sapwood/edit";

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

## Validation

```ts
import { globalValidators, validate } from "@sapwood/edit";

globalValidators.addConstraint(bookClass, (book, context) => {
  if (book.eGet("pages") === 0) {
    context.warning("A book should have pages");
  }
});

const diagnosis = await validate(library); // the library and everything it contains
diagnosis.severity; // "ok", "info", "warning", "error" or "cancel"
diagnosis.children; // one per problem: { severity, source, code, message, data }
```

The built-in checks are Java EMF's, with its codes (`EObjectDiagnosticCode`): multiplicity, proxies that cannot be resolved, references to objects in no resource, IDs and keys. Validation resolves the proxies the objects hold, so it is asynchronous.

See [ADR 0029](../../docs/decisions/0029-commands-and-undo-by-recording.md) and [ADR 0033](../../docs/decisions/0033-validation.md).
