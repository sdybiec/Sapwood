# 0023 · Transactions

Date: 2026-12-11 · Status: accepted

## Context

The specification batches changes into transactions: "everything between `beginTransaction()` and `commit()` becomes one change description and one undo step". Java EMF's change model has no transactions (they live in a separate project, EMF Transaction, which is not part of the oracle), so there is nothing to record. This layer is Sapwood's own design, covered by unit tests.

## Decision

`@emf-sapwood/change` gains a small class, `Transactions`, over a `ChangeRecorder`:

- `new Transactions(roots)` takes what a recorder takes: resource sets, resources or objects.
- `beginTransaction()` starts recording; `commit()` stops and returns the `ChangeDescription`; `rollback()` stops and applies it.
- `run(body)` is begin, `body`, commit, with a rollback when `body` throws.
- Transactions do not nest. Opening one inside another, or committing or rolling back with none open, throws `IllegalState`. Nesting has several plausible meanings (savepoints, or one flat transaction), and nothing needs it yet.
- A transaction without changes commits an empty description (`ChangeDescription.isEmpty`), not null, so callers have one path. Whoever keeps undo steps decides whether to keep an empty one.
- A resource set's resources are read at each `beginTransaction()`, so a resource created between transactions is followed by the next one.

Everything a transaction records, and how it is taken back, is the recorder's behavior (ADR 0021), which is checked against Java EMF.

## Not here

- The undo stack, commands and read-only rules: the editing domain, a later phase.
- Delivering notifications once at commit: the UI bindings, a later phase.
- A resource created inside a transaction is not followed until the next one (the recorder's limit).

## Also recorded: change descriptions for resources with IDs

`change/emfjson-ids` records the serialized description when the model's resources hold IDs:

- A reference to an object with an ID uses it (`lib.xmi#id-b1`), also for the key of an object change. Objects without an ID keep their path.
- IDs do not travel. The description carries no `@id`, and a resource forgets the ID of an object that leaves (ADR 0008). An object brought back by undo, on either side, has no ID, and an object taken out by undo and put back by redo has lost its ID too.

Sapwood already matched. The second point matters for synchronization, which the specification bases on IDs: something has to give returning objects their ID back. It is left to the synchronization phase, with the question of IDs after a load (ADR 0008).
