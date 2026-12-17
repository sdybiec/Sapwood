# 0049. An app synced by Vellum uses the core, not the sync add-on

Status: proposed (December 2026). Raised in #42; this record is the proposal to accept or reject.

## Context

The specification lists "First consuming project" as decided: "Bindery adopts the runtime first … Vellum follows as
the first adopter of the sync add-on in phase 3", and the phase 2 roadmap says the same. That was decided before
Vellum had looked at Sapwood, and the two projects now describe different arrangements.

Vellum already has every part the sync add-on would supply, built for its desktop and browser clients and shared
between them:

- **A server** that keeps every version, validates commits against the project's metamodel, and refuses a commit that
  would leave a containment loop or a value in a feature the metamodel does not store.
- **A merge** that runs the same Java code on the desktop and, transpiled, in the browser. It re-records each kept
  local operation against the merged state, keeps two-way references whole, collapses a unique list's duplicate adds,
  and drops a move that would close a containment loop (Sapwood's deviation D1 is why: the merged result must apply to
  a model that refuses loops).
- **Conflict decisions** an app can show to its users, and a crash-safe, checksummed pending log in the browser.

Vellum's browser clients needed a live Ecore model; that is what it takes from Sapwood. Vellum's ADR 0022 has built
and tested this arrangement in five phases:

- a recorder that turns Sapwood notifications into Vellum operations, held to Vellum's desktop recorder (which records
  from Java EMF notifications) by scripted edits that must produce the same operations;
- a write-back that brings a Sapwood resource to what Vellum's workspace holds, by the elements an update changed;
- `@vellum/sapwood`, a binding over both, unpublished until Sapwood is.

Three Sapwood fixes came out of that work: type proxies resolved through the package registry (#40), a moved
object's container set before the old container's `REMOVE` (#41), and a moved object placed in its new list before
that `REMOVE` (#74). Each is now recorded by a conformance scenario.

The sync add-on's design meets Vellum's at every point: its rebase re-executes commands on the server's changes, where
Vellum's re-records operations under metamodel-aware rules; its pending queue, protocol and reference server would
each be a second copy of something Vellum keeps. Adopting it would mean either replacing Vellum's merge, which its
desktop shares, or running two.

## Decision (proposed)

- **An app synced by Vellum uses Sapwood's core** (with `@sapwood/xmi` to load metamodels) **and not the sync
  add-on.** Vellum owns the pending queue, the merge, the conflict decisions and the server for such an app. Its
  adapter, the recorder and write-back, lives in Vellum's repository, which also keeps it clear of rule 0001.
- **Vellum is not the sync add-on's first adopter.** The specification's open question is reworded to say so; who adopts
  the add-on first is open again, or Bindery if it takes the add-on as well as the core.
- **The protocol's change format need not carry Vellum's operations.** The second question of #42 closes with no
  change to the protocol.

## Consequences

- **What Vellum relies on becomes a compatibility surface:** the order of notifications and the model's state while
  each is delivered, during a move between containers in particular. The scenarios `notifications/observed-container`
  and `notifications/observed-index` record it. A change that alters those traces breaks Vellum's recorder, so it
  should come with a note to Vellum, as a change to the protocol comes with one to its clients.
- **No work for the sync add-on.** Nothing in `@sapwood/sync`, the protocol or the reference server changes.
- **The specification** changes one line if this is accepted: the "First consuming project" entry, which keeps Bindery
  first and says that Vellum uses the core and syncs through Vellum. The phase 2 roadmap's matching line changes with it.

## Alternatives

- **Vellum adopts the sync add-on.** Rejected in the proposal: it means a second merge beside the one Vellum's desktop
  shares, or replacing that merge with command re-execution, and a second server. Vellum would lose the rules its merge
  enforces (whole pairs, no loops) or have to add them to the add-on.
- **A bridge**: Vellum's server speaks the Sapwood Protocol to `@sapwood/sync` clients. Not now: Vellum's merge and
  conflict decisions would have to be expressed in the protocol's terms, and no app needs it yet. Vellum's ADR 0022
  records it as its option C and keeps it open.
