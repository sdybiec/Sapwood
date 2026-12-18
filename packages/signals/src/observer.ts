import {
  EventType,
  RESOURCE__CONTENTS,
  SapwoodError,
  type Adapter,
  type EList,
  type EObject,
  type EStructuralFeature,
  type Notification,
  type Notifier,
  type Resource,
} from "@emf-sapwood/core";
import { Snapshots, type EObjectSnapshot } from "./snapshot.js";

/** A feature of an object, by the feature or its name; for a resource, `"contents"`. */
export type FeatureKey = EStructuralFeature | string;

/** Undoes a subscription. */
export type Unsubscribe = () => void;

/**
 * Something that runs transactions and tells listeners when each begins and ends, as the change
 * package's `Transactions` does.
 */
export interface TransactionSource {
  observe(listener: { begin?(): void; end?(committed: boolean): void }): () => void;
}

/** Any change to a notifier, whatever the feature. */
const ANY = -2;

interface Entry {
  readonly adapter: Adapter;
  /** Per feature ID, and {@link ANY}: how many changes it has seen. */
  readonly versions: Map<number, number>;
  readonly listeners: Map<number, Set<() => void>>;
  /** Many-valued features' last values, kept while they stay equal so that they keep their identity. */
  readonly lists: Map<number, readonly unknown[]>;
}

/**
 * Turns a model's notifications into fine-grained change signals, one per object and feature
 * (specification, UI framework integration; ADR 0053). The model stays mutable; a UI reads it
 * through this observer and is told when what it read has changed.
 *
 * An object is watched from the first time it is asked about, by one adapter on it; the adapter
 * leaves once the last listener on the object does. Inside a {@link batch}, versions move at
 * once, but listeners hear of the changes once, when the outermost batch ends.
 */
export class ModelObserver {
  readonly #entries = new WeakMap<Notifier, Entry>();
  /** The notifiers with listeners, so that `dispose` finds their adapters. */
  readonly #watched = new Set<Notifier>();
  #depth = 0;
  readonly #due = new Set<() => void>();
  #disposed = false;
  readonly #snapshots = new Snapshots();

  /**
   * Calls `listener` whenever the feature of `notifier` changes, or with a null feature, whenever
   * any of its features changes. Inside a batch, once at the end of it.
   */
  subscribe(notifier: Notifier, feature: FeatureKey | null, listener: () => void): Unsubscribe {
    const id = feature === null ? ANY : featureID(notifier, feature);
    const entry = this.#entry(notifier);
    let listeners = entry.listeners.get(id);
    if (listeners === undefined) {
      listeners = new Set();
      entry.listeners.set(id, listeners);
    }
    // Each subscription is its own, even with the same function.
    const own = (): void => listener();
    listeners.add(own);
    this.#watched.add(notifier);
    return () => {
      listeners.delete(own);
      if (listeners.size === 0) {
        entry.listeners.delete(id);
      }
      if (entry.listeners.size === 0) {
        this.#release(notifier, entry);
      }
    };
  }

  /** How many changes the feature, or with a null feature the notifier, has seen; it only grows. */
  version(notifier: Notifier, feature: FeatureKey | null): number {
    const id = feature === null ? ANY : featureID(notifier, feature);
    return this.#entry(notifier).versions.get(id) ?? 0;
  }

  /**
   * The feature's value. A many-valued feature (and a resource's `"contents"`) gives a frozen
   * array, the same array for as long as the list holds the same elements, so it can stand as a
   * snapshot for a UI framework that compares by identity.
   */
  value(notifier: Notifier, feature: FeatureKey): unknown {
    const id = featureID(notifier, feature);
    if (id === RESOURCE__CONTENTS && isResource(notifier)) {
      return this.#list(notifier, id, notifier.contents);
    }
    const object = notifier as EObject;
    const resolved = object.eClass().getEStructuralFeature(id) as EStructuralFeature;
    const value = object.eGet(resolved);
    return resolved.many ? this.#list(notifier, id, value as EList<unknown>) : value;
  }

  /**
   * An immutable snapshot of the object and everything it contains (ADR 0054). Taking one again
   * gives back, as they were, the parts in which nothing changed, so frameworks that compare by
   * identity see what changed. Contained objects are snapshots; other references are the live
   * objects. The observer keeps an adapter on the object's tree from then on, until `dispose`.
   */
  snapshot(object: EObject): EObjectSnapshot {
    if (this.#disposed) {
      throw new SapwoodError("IllegalState", "the observer is disposed");
    }
    return this.#snapshots.take(object);
  }

  /** Runs `body`, delivering the changes it makes to listeners once, when it is done. */
  batch<T>(body: () => T): T {
    this.beginBatch();
    try {
      return body();
    } finally {
      this.endBatch();
    }
  }

  /** Holds deliveries until the matching {@link endBatch}. Batches nest. */
  beginBatch(): void {
    this.#depth += 1;
  }

  /** Ends a batch; the outermost one calls every listener with a change due, once each. */
  endBatch(): void {
    if (this.#depth === 0) {
      throw new SapwoodError("IllegalState", "no batch is open");
    }
    this.#depth -= 1;
    if (this.#depth === 0) {
      this.#flush();
    }
  }

  /**
   * Batches every transaction of `source` (the change package's `Transactions`): its changes
   * reach listeners once, at commit or rollback. Returns a function that stops it.
   */
  batchTransactions(source: TransactionSource): Unsubscribe {
    let open = 0;
    const stop = source.observe({
      begin: () => {
        open += 1;
        this.beginBatch();
      },
      end: () => {
        if (open > 0) {
          open -= 1;
          this.endBatch();
        }
      },
    });
    return () => {
      stop();
      while (open > 0) {
        open -= 1;
        this.endBatch();
      }
    };
  }

  /** Takes the observer's adapters off every object; it is not used again. */
  dispose(): void {
    this.#disposed = true;
    for (const notifier of [...this.#watched]) {
      const entry = this.#entries.get(notifier);
      if (entry !== undefined) {
        entry.listeners.clear();
        this.#release(notifier, entry);
      }
    }
    this.#due.clear();
    this.#snapshots.dispose();
  }

  #entry(notifier: Notifier): Entry {
    if (this.#disposed) {
      throw new SapwoodError("IllegalState", "the observer is disposed");
    }
    let entry = this.#entries.get(notifier);
    if (entry === undefined) {
      const versions = new Map<number, number>();
      const listeners = new Map<number, Set<() => void>>();
      const adapter: Adapter = { notifyChanged: (notification) => this.#changed(notification, versions, listeners) };
      entry = { adapter, versions, listeners, lists: new Map() };
      this.#entries.set(notifier, entry);
    }
    if (!notifier.eAdapters().includes(entry.adapter)) {
      // Watched from the first question on, so a version read before a subscription still moves.
      notifier.eAdapters().add(entry.adapter);
    }
    return entry;
  }

  #release(notifier: Notifier, entry: Entry): void {
    this.#watched.delete(notifier);
    notifier.eAdapters().remove(entry.adapter);
  }

  #changed(notification: Notification, versions: Map<number, number>, listeners: Map<number, Set<() => void>>): void {
    if (notification.eventType === EventType.REMOVING_ADAPTER || notification.isTouch) {
      return;
    }
    const id = notification.featureID;
    versions.set(id, (versions.get(id) ?? 0) + 1);
    versions.set(ANY, (versions.get(ANY) ?? 0) + 1);
    for (const key of [id, ANY]) {
      for (const listener of listeners.get(key) ?? []) {
        this.#due.add(listener);
      }
    }
    if (this.#depth === 0) {
      this.#flush();
    }
  }

  #flush(): void {
    while (this.#due.size > 0) {
      const due = [...this.#due];
      this.#due.clear();
      for (const listener of due) {
        listener();
      }
    }
  }

  #list(notifier: Notifier, id: number, list: EList<unknown>): readonly unknown[] {
    const entry = this.#entry(notifier);
    const now = list.toArray();
    const last = entry.lists.get(id);
    if (last !== undefined && last.length === now.length && last.every((each, i) => each === now[i])) {
      return last;
    }
    const frozen = Object.freeze(now);
    entry.lists.set(id, frozen);
    return frozen;
  }
}

function isResource(notifier: Notifier): notifier is Resource {
  return !("eClass" in notifier);
}

/** The ID a notification gives for the feature: its ID in the object's class, or a resource's. */
function featureID(notifier: Notifier, feature: FeatureKey): number {
  if (isResource(notifier)) {
    if (feature === "contents") {
      return RESOURCE__CONTENTS;
    }
    throw new SapwoodError("IllegalArgument", `a resource has no feature ${String(typeof feature === "string" ? feature : feature.name)} to observe; use "contents"`);
  }
  const eClass = notifier.eClass();
  const resolved = typeof feature === "string" ? eClass.getEStructuralFeature(feature) : feature;
  const id = resolved === null ? -1 : eClass.getFeatureID(resolved);
  if (id < 0) {
    throw new SapwoodError("IllegalArgument", `${eClass.name as string} has no feature ${typeof feature === "string" ? feature : String(feature.name)}`);
  }
  return id;
}
