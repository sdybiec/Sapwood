import type { Notifier } from "@emf-sapwood/core";
import type { FeatureKey, ModelObserver } from "./observer.js";

/**
 * How to make and update a signal of some signals library, such as Preact's or Solid's:
 * `{ create: (value) => signal(value), set: (s, value) => { s.value = value; } }`.
 */
export interface SignalFactory<S> {
  create(value: unknown): S;
  set(signal: S, value: unknown): void;
}

/** A signal that follows one feature of one object until it is disposed. */
export interface FeatureSignal<S> {
  readonly signal: S;
  dispose(): void;
}

/**
 * A signal of any signals library that holds the feature's value and is set each time the
 * feature changes (once per batch). A many-valued feature's value is a frozen array.
 */
export function featureSignal<S>(observer: ModelObserver, notifier: Notifier, feature: FeatureKey, factory: SignalFactory<S>): FeatureSignal<S> {
  const signal = factory.create(observer.value(notifier, feature));
  const unsubscribe = observer.subscribe(notifier, feature, () => factory.set(signal, observer.value(notifier, feature)));
  return { signal, dispose: unsubscribe };
}
