import type { EReference } from "./ecore/metaobjects.js";
import type { EObject } from "./eobject.js";
import { EventType, type Adapter, type Notification, type Notifier } from "./notification.js";
import { Resource, RESOURCE__CONTENTS } from "./resource.js";

/**
 * An adapter that attaches itself to everything its target contains, and keeps doing so as
 * contents are added and removed. Subclasses override `notifyChanged` and call
 * `super.notifyChanged` first. Behavior follows the `adapters/content-adapter*` scenarios
 * recorded on Java EMF, with one difference by design: Java EMF's content adapter resolves the
 * containment proxies it meets, while Sapwood never resolves implicitly. A proxy gets the
 * adapter itself, and its target takes it over when the proxy is resolved.
 */
export class EContentAdapter implements Adapter {
  notifyChanged(notification: Notification): void {
    this.selfAdapt(notification);
  }

  /** Added to a notifier: attach to what it contains. */
  setTarget(notifier: Notifier): void {
    for (const child of contentsOf(notifier)) {
      this.addAdapter(child);
    }
  }

  /** Removed from a notifier: leave what it contains, each object before its contents. */
  unsetTarget(notifier: Notifier): void {
    for (const child of contentsOf(notifier)) {
      this.removeAdapter(child);
    }
  }

  /** Follows a change to a containment reference or to a resource's contents. */
  protected selfAdapt(notification: Notification): void {
    const { notifier, feature, eventType, oldValue, newValue } = notification;
    const contents =
      notifier instanceof Resource
        ? notification.featureID === RESOURCE__CONTENTS
        : feature !== null && feature.isReference && (feature as EReference).containment;
    if (!contents) {
      return;
    }
    switch (eventType) {
      case EventType.SET:
      case EventType.UNSET:
      case EventType.RESOLVE:
        // Also when the value stays the same: the adapter leaves and comes back, as recorded.
        if (oldValue !== null) {
          this.removeAdapter(oldValue as EObject);
        }
        if (newValue !== null) {
          this.addAdapter(newValue as EObject);
        }
        break;
      case EventType.ADD:
        this.addAdapter(newValue as EObject);
        break;
      case EventType.ADD_MANY:
        (newValue as EObject[]).forEach((value) => this.addAdapter(value));
        break;
      case EventType.REMOVE:
        this.removeAdapter(oldValue as EObject);
        break;
      case EventType.REMOVE_MANY:
        (oldValue as EObject[]).forEach((value) => this.removeAdapter(value));
        break;
      default:
        break;
    }
  }

  protected addAdapter(notifier: Notifier): void {
    if (!notifier.eAdapters().includes(this)) {
      notifier.eAdapters().add(this);
    }
  }

  protected removeAdapter(notifier: Notifier): void {
    notifier.eAdapters().remove(this);
  }
}

function contentsOf(notifier: Notifier): readonly EObject[] {
  return notifier instanceof Resource ? notifier.contents.toArray() : notifier.eContents();
}
