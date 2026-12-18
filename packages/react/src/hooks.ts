import { createContext, createElement, useCallback, useContext, useSyncExternalStore, type ReactNode } from "react";
import type { EObject, Notifier } from "@emf-sapwood/core";
import { ModelObserver, type FeatureKey } from "@emf-sapwood/signals";

/** The observer the hooks use when no provider names one. */
const shared = new ModelObserver();

const ObserverContext = createContext<ModelObserver>(shared);

/**
 * Gives the components inside it this observer, such as one that batches an editor's
 * transactions (`observer.batchTransactions(transactions)`). Without a provider, the hooks share
 * one observer of their own.
 */
export function ModelObserverProvider(props: { observer: ModelObserver; children?: ReactNode }): ReactNode {
  return createElement(ObserverContext.Provider, { value: props.observer }, props.children);
}

/** The observer the hooks of this component use. */
export function useModelObserver(): ModelObserver {
  return useContext(ObserverContext);
}

/**
 * Re-renders the component whenever any feature of `object` changes (not its contents' own
 * features: use the hooks on those objects where they are shown). Returns the object.
 */
export function useEObject<T extends EObject | null | undefined>(object: T): T {
  const observer = useModelObserver();
  const subscribe = useCallback((changed: () => void) => (object == null ? noop : observer.subscribe(object, null, changed)), [observer, object]);
  useSyncExternalStore(subscribe, () => (object == null ? -1 : observer.version(object, null)));
  return object;
}

/**
 * The value of one feature of `object`, re-rendering when it changes. A many-valued feature
 * gives a frozen array that keeps its identity while the list holds the same elements.
 */
export function useFeature<V = unknown>(object: EObject | null | undefined, feature: FeatureKey): V | undefined {
  const observer = useModelObserver();
  const subscribe = useCallback((changed: () => void) => (object == null ? noop : observer.subscribe(object, feature, changed)), [observer, object, feature]);
  return useSyncExternalStore(subscribe, () => (object == null ? undefined : (observer.value(object, feature) as V)));
}

/**
 * The elements of a many-valued feature of an object, or with no feature the contents of a
 * resource, as a frozen array that keeps its identity while the list holds the same elements.
 */
export function useEList<E = EObject>(notifier: Notifier | null | undefined, feature?: FeatureKey): readonly E[] {
  const observer = useModelObserver();
  const key: FeatureKey = feature ?? "contents";
  const subscribe = useCallback((changed: () => void) => (notifier == null ? noop : observer.subscribe(notifier, key, changed)), [observer, notifier, key]);
  return useSyncExternalStore(subscribe, () => (notifier == null ? NONE : (observer.value(notifier, key) as readonly E[]))) as readonly E[];
}

const NONE: readonly never[] = Object.freeze([]);

function noop(): void {
  // Nothing to stop.
}
