# @emf-sapwood/signals

Reactive bindings for **Sapwood for TypeScript**: a model's notifications become one change signal per object and feature, so a UI follows the live model without copying it. It needs only `@emf-sapwood/core`. One model. Every platform.

Status: phase 4.

```ts
import { ModelObserver, featureSignal } from "@emf-sapwood/signals";

const observer = new ModelObserver();
const stop = observer.subscribe(library, "name", () => console.log(library.eGet("name")));
observer.version(library, "name"); // how many changes it has seen

// Changes inside a batch reach listeners once, at its end.
observer.batch(() => {
  library.eSet("name", "Town");
  library.eSet("name", "City");
});

// Or once per transaction of the change package, at commit or rollback.
observer.batchTransactions(transactions);
```

- **Fine-grained.** `subscribe(object, feature, listener)` hears that feature only; with a null feature, any feature of the object. A resource's `"contents"` can be followed too. Touches (a set to the same value) are not changes.
- **Values for UI frameworks.** `value(object, feature)` gives the feature's value; a many-valued one gives a frozen array that keeps its identity while the list holds the same elements, so frameworks that compare by identity re-render only when it changed.
- **Batching.** Inside `batch` (or between `beginBatch` and `endBatch`), versions move at once but listeners are called once each when the outermost batch ends. `batchTransactions(transactions)` does that for every transaction of the change package's `Transactions`.
- **Any signals library.** `featureSignal(observer, object, feature, { create, set })` keeps a signal of your library in step with a feature, for example Preact's: `{ create: (v) => signal(v), set: (s, v) => { s.value = v; } }`.
- **Snapshots** (ADR 0054). `snapshot(object)` gives an immutable view of the object and all it contains: `values` by feature name, contained objects as snapshots, other references as the live objects. Taken again, it gives back the earlier snapshot of every part in which nothing changed, so `before.values.children[1] === after.values.children[1]` when only the first child changed. Derived features are left out.
- **Adapters.** The observer puts one adapter on an object the first time it is asked about it, and takes it off with the last listener; `dispose()` takes them all off.

React hooks over this observer are in [`@emf-sapwood/react`](https://github.com/sdybiec/Sapwood/tree/main/packages/react). See [ADR 0053](https://github.com/sdybiec/Sapwood/blob/main/docs/decisions/0053-ui-bindings.md) and [ADR 0054](https://github.com/sdybiec/Sapwood/blob/main/docs/decisions/0054-snapshots.md).
