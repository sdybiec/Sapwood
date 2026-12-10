import type { EObject } from "./eobject.js";
import type { Resource } from "./resource.js";
import type { EStructuralFeature } from "./ecore/metaobjects.js";

/** Notification event types, with Java EMF's numeric values. */
export const EventType = {
  SET: 1,
  UNSET: 2,
  ADD: 3,
  REMOVE: 4,
  ADD_MANY: 5,
  REMOVE_MANY: 6,
  MOVE: 7,
  REMOVING_ADAPTER: 8,
  RESOLVE: 9,
} as const;

export type EventType = (typeof EventType)[keyof typeof EventType];

const EVENT_NAMES: Record<EventType, string> = {
  1: "SET",
  2: "UNSET",
  3: "ADD",
  4: "REMOVE",
  5: "ADD_MANY",
  6: "REMOVE_MANY",
  7: "MOVE",
  8: "REMOVING_ADAPTER",
  9: "RESOLVE",
};

/** The event type's name, such as `"ADD_MANY"`. */
export function eventTypeName(type: EventType): string {
  return EVENT_NAMES[type];
}

/** The `position` of a notification about a single-valued feature. */
export const NO_INDEX = -1;

/** One state change. Every change to a model produces exactly one. */
export interface Notification {
  readonly eventType: EventType;
  /** The object or resource that changed. */
  readonly notifier: EObject | Resource;
  /** The feature that changed; null when the notifier is a resource. */
  readonly feature: EStructuralFeature | null;
  /** The feature's ID in the notifier's class, or one of the `RESOURCE__` constants. */
  readonly featureID: number;
  /**
   * The value before the change. For `REMOVE_MANY`, the removed elements; for `MOVE`, the old
   * index.
   */
  readonly oldValue: unknown;
  /** The value after the change. For `ADD_MANY`, the added elements; for `REMOVE_MANY`, their indices or `null`. */
  readonly newValue: unknown;
  /** The list index, the new index for `MOVE`, or {@link NO_INDEX}. */
  readonly position: number;
  /** Whether the feature was set before the change. */
  readonly wasSet: boolean;
  /** True when the change left the value as it was. */
  readonly isTouch: boolean;
}

/** Receives notifications from the objects it is attached to. */
export interface Adapter {
  notifyChanged(notification: Notification): void;
}
