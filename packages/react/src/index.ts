/**
 * Sapwood for TypeScript: React bindings. Hooks that render the live model and re-render a
 * component when what it read changes, built on `useSyncExternalStore` and the signals package's
 * observer (ADR 0053).
 */
export { ModelObserverProvider, useEList, useEObject, useFeature, useModelObserver } from "./hooks.js";
