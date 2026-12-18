/**
 * Sapwood for TypeScript: reactive bindings. A model's notifications become one change signal
 * per object and feature, delivered once per batch or transaction, for UI frameworks and signals
 * libraries to follow the live model without copying it (ADR 0053).
 */
export { ModelObserver, type FeatureKey, type TransactionSource, type Unsubscribe } from "./observer.js";
export { featureSignal, type FeatureSignal, type SignalFactory } from "./signal.js";
export type { EObjectSnapshot } from "./snapshot.js";
