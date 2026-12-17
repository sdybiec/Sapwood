# 0032 · End-to-end scenarios

## Context

Phase 3's gate is that end-to-end and rebase scenarios pass against the reference server. The sync client's first end-to-end tests (ADR 0031) let messages flow freely, so which client's change reached the server first was left to timing, and the tests could only check that the clients ended alike.

## Decision

- **Scenarios in `conformance/end-to-end/`**, in a JSON format of their own (described in that folder's README), run by `packages/sync/test/end-to-end.test.ts` against a Java reference server the runner starts. They sit outside `scenarios/` because the trace recorder runs every file there, and they are run rather than recorded: the server applies every change with Java EMF's change model, so it is the oracle.
- **Messages are held both ways.** A step lets a client's changes reach the server and waits for the answers, and another hands a client the messages that arrived, in an order the scenario states. Every run takes the same course, and a scenario can say exactly which client won.
- **Commands are made once, from paths.** A step's target and values are looked up, and new objects made, when the step runs; the command is built from them each time it is executed again, as the sync client asks.
- **Every scenario ends the same way:** all messages are let through, each client and a client that opens the resource afresh must hold the same document at the same version, and the scenario's `final` values are checked.

## Consequences

- Six scenarios cover changes to different features at once, a conflict and its rebase, two adds to one list, a command queued behind another client's change, a command dropped because it can no longer execute, and new objects with nested contents keeping their IDs. CI runs them in the `end-to-end` job.
- A scenario runs on the TypeScript client only. Recording what a Java client would do is not meaningful: rebase is Sapwood's design, not EMF behavior.
- Not covered at first: upgrades through Cambium, reopening with a known version (`delta`), more than two clients. All three are covered now (December 2026): upgrades by `upgrade-reaches-others` and `upgrade-handshake` (ADR 0036), `delta` by the offline replay scenarios (ADR 0045), and three clients by `three-clients`, where the third client is rejected twice and rebases on each of the others' renames.
