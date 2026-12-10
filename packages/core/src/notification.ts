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

/** The `featureID` of a notification that is about no feature, such as `REMOVING_ADAPTER`. */
export const NO_FEATURE = -1;

/** The `position` of a notification about a single-valued feature. */
export const NO_INDEX = -1;

/** One state change. Every change to a model produces exactly one. */
export interface Notification {
  readonly eventType: EventType;
  /** The object or resource that changed. */
  readonly notifier: EObject | Resource;
  /** The feature that changed; null when the notifier is a resource, and for `REMOVING_ADAPTER`. */
  readonly feature: EStructuralFeature | null;
  /** The feature's ID in the notifier's class, one of the `RESOURCE__` constants, or {@link NO_FEATURE}. */
  readonly featureID: number;
  /**
   * The value before the change. For `REMOVE_MANY`, the removed elements; for `MOVE`, the old
   * index; for `REMOVING_ADAPTER`, the adapter.
   */
  readonly oldValue: unknown;
  /** The value after the change. For `ADD_MANY`, the added elements; for `REMOVE_MANY`, their indices or `null`. */
  readonly newValue: unknown;
  /** The list index, the new index for `MOVE`, the adapter's index for `REMOVING_ADAPTER`, or {@link NO_INDEX}. */
  readonly position: number;
  /** Whether the feature was set before the change. */
  readonly wasSet: boolean;
  /** True when the change left the value as it was. */
  readonly isTouch: boolean;
}

/** Anything that sends notifications: a model object or a resource. */
export type Notifier = EObject | Resource;

/** Receives notifications from the objects it is attached to. */
export interface Adapter {
  notifyChanged(notification: Notification): void;
  /** Called after the adapter is added to a notifier's adapters. */
  setTarget?(notifier: Notifier): void;
  /** Called after the adapter is removed from a notifier's adapters. */
  unsetTarget?(notifier: Notifier): void;
}

/**
 * A notifier's adapters, in the order they were added. As recorded on Java EMF
 * (`adapters/add-remove-deliver`): the same adapter can be added more than once and is then
 * notified once per entry, and removing one sends it a `REMOVING_ADAPTER` notification, unless
 * the notifier's delivery is switched off.
 */
export class AdapterList implements Iterable<Adapter> {
  readonly #notifier: Notifier;
  #items: Adapter[] = [];

  constructor(notifier: Notifier) {
    this.#notifier = notifier;
  }

  get size(): number {
    return this.#items.length;
  }

  includes(adapter: Adapter): boolean {
    return this.#items.includes(adapter);
  }

  toArray(): Adapter[] {
    return [...this.#items];
  }

  [Symbol.iterator](): Iterator<Adapter> {
    return this.toArray()[Symbol.iterator]();
  }

  add(adapter: Adapter): void {
    this.#items.push(adapter);
    adapter.setTarget?.(this.#notifier);
  }

  /** Removes the adapter's first entry. Returns whether there was one. */
  remove(adapter: Adapter): boolean {
    const index = this.#items.indexOf(adapter);
    if (index < 0) {
      return false;
    }
    this.#items.splice(index, 1);
    if (this.#notifier.eDeliver()) {
      adapter.notifyChanged(
        Object.freeze({
          eventType: EventType.REMOVING_ADAPTER,
          notifier: this.#notifier,
          feature: null,
          featureID: NO_FEATURE,
          oldValue: adapter,
          newValue: null,
          position: index,
          wasSet: false,
          isTouch: true,
        }),
      );
    }
    adapter.unsetTarget?.(this.#notifier);
    return true;
  }

  /** Removes every adapter. Each is told with the position it had, as long as delivery is on. */
  clear(): void {
    const removed = this.#items;
    this.#items = [];
    removed.forEach((adapter, index) => {
      if (this.#notifier.eDeliver()) {
        adapter.notifyChanged(
          Object.freeze({
            eventType: EventType.REMOVING_ADAPTER,
            notifier: this.#notifier,
            feature: null,
            featureID: NO_FEATURE,
            oldValue: adapter,
            newValue: null,
            position: index,
            wasSet: false,
            isTouch: true,
          }),
        );
      }
      adapter.unsetTarget?.(this.#notifier);
    });
  }
}
