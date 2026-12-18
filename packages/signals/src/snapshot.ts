import {
  EContentAdapter,
  EventType,
  type EClass,
  type EList,
  type EObject,
  type EReference,
  type Notification,
  type Notifier,
} from "@emf-sapwood/core";

/**
 * An immutable view of an object and everything it contains, at one moment (specification, UI
 * framework integration; ADR 0054). Derived from the live model, never the other way round.
 */
export interface EObjectSnapshot {
  /** The live object it was taken from. */
  readonly object: EObject;
  readonly eClass: EClass;
  /**
   * Each feature's value by name, for every feature that is not derived: attributes as they are
   * (a many-valued one as a frozen array), contained objects as snapshots, and other references
   * as the live objects they point at.
   */
  readonly values: Readonly<Record<string, unknown>>;
}

/**
 * Keeps snapshots and knows when one is out of date: a content adapter on each root taken counts
 * the changes to every object below it and to each of its containers, so that a snapshot of a
 * subtree in which nothing changed is used again as it is.
 */
export class Snapshots {
  /** Per object, how many changes it and its contents have seen. */
  readonly #versions = new WeakMap<EObject, number>();
  readonly #taken = new WeakMap<EObject, { version: number; snapshot: EObjectSnapshot }>();
  readonly #roots = new Map<EObject, EContentAdapter>();

  /** The object's snapshot, sharing every part of the last one in which nothing changed. */
  take(object: EObject): EObjectSnapshot {
    if (!this.#tracked(object)) {
      const adapter = new Tracker(
        (changed) => this.#changed(changed),
        (joined) => this.#versions.set(joined, (this.#versions.get(joined) ?? 0) + 1),
      );
      object.eAdapters().add(adapter);
      this.#roots.set(object, adapter);
    }
    return this.#take(object);
  }

  /** Stops keeping snapshots up to date: the adapters leave the model. */
  dispose(): void {
    for (const [root, adapter] of this.#roots) {
      root.eAdapters().remove(adapter);
    }
    this.#roots.clear();
  }

  /** Whether a root taken before contains the object (or is it), so changes to it are counted. */
  #tracked(object: EObject): boolean {
    for (let each: EObject | null = object; each !== null; each = each.eContainer()) {
      if (this.#roots.has(each)) {
        return true;
      }
    }
    return false;
  }

  #changed(object: EObject): void {
    for (let each: EObject | null = object; each !== null; each = each.eContainer()) {
      this.#versions.set(each, (this.#versions.get(each) ?? 0) + 1);
    }
  }

  #take(object: EObject): EObjectSnapshot {
    const version = this.#versions.get(object) ?? 0;
    const last = this.#taken.get(object);
    if (last !== undefined && last.version === version) {
      return last.snapshot;
    }
    const values: Record<string, unknown> = {};
    for (const feature of object.eClass().eAllStructuralFeatures) {
      if (feature.derived) {
        continue;
      }
      const value = object.eGet(feature);
      const contained = feature.isReference && (feature as EReference).containment;
      if (feature.many) {
        const elements = (value as EList<unknown>).toArray();
        values[feature.name as string] = Object.freeze(contained ? elements.map((each) => this.#take(each as EObject)) : elements);
      } else {
        values[feature.name as string] = contained && value !== null ? this.#take(value as EObject) : value;
      }
    }
    const snapshot: EObjectSnapshot = Object.freeze({ object, eClass: object.eClass(), values: Object.freeze(values) });
    this.#taken.set(object, { version, snapshot });
    return snapshot;
  }
}

/**
 * Counts every real change below its root, and follows the root's contents as they change. An
 * object it starts to follow is counted as changed too, since what happened to it while it was
 * not followed was not counted.
 */
class Tracker extends EContentAdapter {
  constructor(
    readonly changed: (object: EObject) => void,
    readonly joined: (object: EObject) => void,
  ) {
    super();
  }

  override setTarget(notifier: Notifier): void {
    if ("eClass" in notifier) {
      this.joined(notifier);
    }
    super.setTarget(notifier);
  }

  override notifyChanged(notification: Notification): void {
    super.notifyChanged(notification);
    if (notification.eventType === EventType.REMOVING_ADAPTER || notification.isTouch || !("eClass" in notification.notifier)) {
      return;
    }
    this.changed(notification.notifier);
  }
}
