# @emf-sapwood/react

React bindings for **Sapwood for TypeScript**: hooks that render the live model and re-render a component when what it read changes, built on `useSyncExternalStore`. One model. Every platform.

Status: phase 4. Needs React 18 or later.

```tsx
import { useEList, useEObject, useFeature } from "@emf-sapwood/react";

function Shelf({ shelf }: { shelf: EObject }) {
  const label = useFeature<string>(shelf, "label");
  const books = useEList(shelf, "books");
  return (
    <section>
      <h2>{label}</h2>
      {books.map((book) => <Book key={resource.getID(book)} book={book} />)}
    </section>
  );
}
```

- **`useFeature(object, feature)`** gives the feature's value and re-renders when it changes.
- **`useEList(object, feature)`** gives a many-valued feature's elements as a frozen array that keeps its identity while the list holds the same elements; `useEList(resource)` gives a resource's contents. A change to an element's own features does not re-render the list: use the hooks in the element's component.
- **`useEObject(object)`** re-renders on a change to any feature of the object.
- **`ModelObserverProvider`** gives the components inside it an observer of your own, such as one that batches an editor's transactions so that each reaches the UI once, at commit: `observer.batchTransactions(transactions)`. Without one, the hooks share an observer.

The observer is [`@emf-sapwood/signals`](https://github.com/sdybiec/Sapwood/tree/main/packages/signals). See [ADR 0053](https://github.com/sdybiec/Sapwood/blob/main/docs/decisions/0053-ui-bindings.md).
