# 0068. Lists that can't be changed, kept by their opposite

Date: 2026-12-20 · Status: accepted

## Context

A many-valued reference can be declared not changeable while its opposite is, as a writer's `books` is kept by each book's `author`. Changing the single-valued end updates the list through the opposite, but a recorded change of both ends could not be applied: applying the list's own feature change set or unset it reflectively, which an object refuses for a feature that isn't changeable. So undoing a `SetCommand` that moved a book from one writer to another failed with "feature 'books' is not changeable", although setting and unsetting worked. Java EMF applies and undoes such changes; the scenarios `change/apply-unchangeable-opposites` and `edit/set-command-unchangeable-opposite` record what it does.

## Decision

Follow the recorded behavior:

- **Applying**: a feature change for a many-valued reference that isn't changeable and has an opposite is not applied. The change to its opposite puts the list back, so the list ends as recorded and its notifications come in the recorded order.
- **Reversing**: the change that takes such a list back keeps the recorded `set`. When it is set, its list changes are reversed against the list as it is before applying, and its value is the list as the opposite leaves it; when it isn't, its value is the list as it was before applying.
- **Unsetting through a command**: `SetCommand` with `UNSET_VALUE` on a single-valued reference whose opposite is many-valued first removes the owner from the old object's list, then unsets the reference, as recorded (a set of the reference and a remove from the list, then a touch).

## Consequences

- Undo and redo of changes to such references work, through recorded changes and through commands.
- A list that isn't changeable and has no opposite is still applied reflectively and still refused; nothing keeps it otherwise.
