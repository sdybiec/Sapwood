# 0053. Reactive and React bindings

Status: accepted (December 2026).

## Context

The specification's UI framework integration section keeps the model mutable, as EMF requires, and has UI frameworks see it through a thin reactive layer driven by notifications: one signal per object and feature, React hooks (`useEObject`, `useFeature`, `useEList`) on `useSyncExternalStore`, an adapter for any signals library, and the notifications of a transaction delivered to the UI once, at commit. Its package table names two add-ons, `signals` and `react`. UI bindings are Sapwood's own design; Java EMF has no counterpart to record, and the notification stream they rest on is already covered by conformance scenarios.

## Decision

- **`@emf-sapwood/signals`** depends only on the core. Its `ModelObserver` keeps, per object (or resource) and feature ID, a version that a notification moves, and calls that feature's listeners; a null feature means any feature of the object. Touches and `REMOVING_ADAPTER` are not changes. One adapter per object, put on the first time the object is asked about and taken off with its last listener; `dispose()` takes them all off.
- **Values with stable identity.** `value(object, feature)` gives a single-valued feature's value, and a many-valued feature (or a resource's `"contents"`) as a frozen array that stays the same array while the list holds the same elements. That is what `useSyncExternalStore` compares, without copying the model into React state.
- **Batching.** `batch(body)`, or `beginBatch` and `endBatch`, nest; versions move at once, and each listener with a change due is called once when the outermost batch ends. Transactions of the change package now tell listeners when each begins and ends (`Transactions.observe`), and `observer.batchTransactions(transactions)` turns each transaction into a batch, delivered at commit or after a rollback. The signals package does not depend on the change package: it takes anything with that `observe` method.
- **Any signals library.** `featureSignal(observer, object, feature, { create, set })` keeps a signal of the application's library in step with a feature. Sapwood ships no binding to a particular signals library.
- **`@emf-sapwood/react`** has `useFeature`, `useEList` and `useEObject` on `useSyncExternalStore`, with React as a peer dependency (18 or later). `useEObject` re-renders for any feature of the object, not for its contents' features: each component follows what it shows. `ModelObserverProvider` gives components an observer of the application's, such as one that batches its transactions; without one, the hooks share an observer.
- **Snapshots** go in the signals package, not the core: they are a UI concern derived from the live model. They are a step of their own (ADR 0054).

## Consequences

- The UI hears a transaction once, at its end; outside transactions or batches, it hears each change, and React's own batching groups the renders of one task.
- The sync client's rebase, which undoes and redoes pending commands, is not batched by these packages; an application can wrap its calls into the client in `observer.batch`.
- Which other frameworks get bindings in 1.0 (and JSON Forms and GLSP) is still the specification's open question; `featureSignal` covers signals-based frameworks meanwhile.
- The two packages are new on npm: their first publish cannot use a trusted publisher, which npm sets up on a package that exists (see `RELEASING.md`).
