import {
  EContentAdapter,
  EventType,
  Resource,
  ResourceSet,
  RESOURCE__CONTENTS,
  type EList,
  type EObject,
  type EReference,
  type EStructuralFeature,
  type Notification,
  type Notifier,
} from "@emf-sapwood/core";
import { canonicalEntries, listEdits } from "./list-diff.js";
import { ChangeDescription, FeatureChange, ListChange, ResourceChange } from "./model.js";

/** What a feature held before its first recorded change. */
interface Before {
  readonly feature: EStructuralFeature;
  readonly set: boolean;
  readonly value: unknown;
}

/** The list as it was before the change a notification reports. */
function listBefore(now: readonly unknown[], notification: Notification): unknown[] {
  const { eventType, oldValue, newValue, position } = notification;
  const list = [...now];
  switch (eventType) {
    case EventType.ADD:
      list.splice(position, 1);
      break;
    case EventType.ADD_MANY:
      list.splice(position, (newValue as unknown[]).length);
      break;
    case EventType.REMOVE:
      list.splice(position, 0, oldValue);
      break;
    case EventType.REMOVE_MANY:
      if (newValue == null) {
        return [...((oldValue as unknown[] | null) ?? [])];
      }
      (newValue as number[]).forEach((index, n) => list.splice(index, 0, (oldValue as unknown[])[n]));
      break;
    case EventType.MOVE:
      list.splice(oldValue as number, 0, ...list.splice(position, 1));
      break;
    case EventType.SET:
    case EventType.RESOLVE:
      list[position] = oldValue;
      break;
    default:
      break;
  }
  return list;
}

/**
 * Records the changes made to a set of objects and describes how to take them back. Attach it
 * with `beginRecording`, read the description so far with `summarize`, and stop with
 * `endRecording`. Behavior follows the `change/*` scenarios recorded on Java EMF.
 */
export class ChangeRecorder {
  #recording = false;
  #description = new ChangeDescription();
  readonly #before = new Map<EObject, Before[]>();
  readonly #resourcesBefore = new Map<Resource, EObject[]>();
  /** The objects in scope when recording began. */
  readonly #original = new Set<EObject>();
  /** Objects seen without a container that have joined since, in order. */
  readonly #joined: EObject[] = [];
  /** Objects that left their container or resource, in order. */
  readonly #left: EObject[] = [];
  #roots: Notifier[] = [];
  readonly #followed = new Set<Notifier>();
  readonly #adapter: EContentAdapter;

  constructor() {
    const recorder = this;
    this.#adapter = new (class extends EContentAdapter {
      override notifyChanged(notification: Notification): void {
        recorder.#record(notification);
        super.notifyChanged(notification);
      }
      // An object that leaves is still followed: it may come back, and what changes on it
      // meanwhile has to be taken back too.
      protected override addAdapter(notifier: Notifier): void {
        recorder.#followed.add(notifier);
        super.addAdapter(notifier);
      }
      protected override removeAdapter(notifier: Notifier): void {
        if (!recorder.#recording) {
          super.removeAdapter(notifier);
        }
      }
    })();
  }

  get isRecording(): boolean {
    return this.#recording;
  }

  /** Starts recording changes to the given objects, resources and resource sets, and all they contain. */
  beginRecording(roots: Iterable<ResourceSet | Resource | EObject>): void {
    this.#recording = true;
    this.#description = new ChangeDescription();
    this.#before.clear();
    this.#resourcesBefore.clear();
    this.#original.clear();
    this.#joined.length = 0;
    this.#left.length = 0;
    this.#roots = [...roots].flatMap((root) => (root instanceof ResourceSet ? [...root.resources] : [root]));
    for (const root of this.#roots) {
      for (const object of root instanceof Resource ? root.contents.toArray() : [root]) {
        this.#original.add(object);
        for (const child of object.eAllContents()) {
          this.#original.add(child);
        }
      }
      if (!root.eAdapters().includes(this.#adapter)) {
        root.eAdapters().add(this.#adapter);
      }
    }
  }

  /** The description of the changes so far; recording goes on. */
  summarize(): ChangeDescription {
    const description = this.#description;
    description.objectChanges = new Map();
    const inModel = (object: EObject): boolean => object.eContainer() !== null || object.eResource() !== null;
    for (const [object, befores] of this.#before) {
      // An object that came and went again leaves nothing to take back.
      if (!this.#original.has(object) && !inModel(object)) {
        continue;
      }
      const changes: FeatureChange[] = [];
      for (const before of befores) {
        const feature = before.feature;
        const set = object.eIsSet(feature);
        if (!feature.many) {
          if (set !== before.set || object.eGet(feature) !== before.value) {
            changes.push(new FeatureChange(feature, before.set, before.value));
          }
          continue;
        }
        const now = (object.eGet(feature) as EList<unknown>).toArray();
        const old = before.value as unknown[];
        const canonical = canonicalEntries();
        const edits = before.set ? listEdits(canonical(now), canonical(old)).map((edit) => ListChange.of(edit)) : [];
        if (set !== before.set || now.length !== old.length || edits.length > 0) {
          changes.push(new FeatureChange(feature, before.set, old, edits));
        }
      }
      if (changes.length > 0) {
        description.objectChanges.set(object, changes);
      }
    }
    description.resourceChanges = [];
    for (const [resource, old] of this.#resourcesBefore) {
      const edits = listEdits(resource.contents.toArray(), old).map((edit) => ListChange.of(edit));
      if (edits.length > 0) {
        description.resourceChanges.push(new ResourceChange(resource, old, edits));
      }
    }
    description.objectsToDetach = this.#joined.filter(inModel);
    description.objectsToAttach = this.#left.filter((object) => !inModel(object) && this.#original.has(object));
    return description;
  }

  /** Stops recording and returns the description of all changes since `beginRecording`. */
  endRecording(): ChangeDescription | null {
    if (!this.#recording) {
      return null;
    }
    const description = this.summarize();
    this.#recording = false;
    for (const notifier of [...this.#roots, ...this.#followed]) {
      notifier.eAdapters().remove(this.#adapter);
    }
    this.#followed.clear();
    this.#roots = [];
    return description;
  }

  #record(notification: Notification): void {
    const { notifier, feature, eventType } = notification;
    if (!this.#recording || eventType === EventType.REMOVING_ADAPTER || eventType === EventType.RESOLVE) {
      return;
    }
    // A touch changes nothing, but as in Java EMF it still counts for the order in which the
    // changed objects are kept, and so applied (`edit/set-command`).
    if (notification.isTouch && (notifier instanceof Resource || feature === null)) {
      return;
    }
    if (notifier instanceof Resource) {
      if (notification.featureID !== RESOURCE__CONTENTS) {
        return;
      }
      if (!this.#resourcesBefore.has(notifier)) {
        this.#resourcesBefore.set(notifier, listBefore(notifier.contents.toArray(), notification) as EObject[]);
      }
      this.#moved(notification);
      return;
    }
    if (feature === null) {
      return;
    }
    // A member of a feature map isn't recorded: the map stores its values, and reports the same
    // change itself. Taking back both would make the change twice. Nor is the text of mixed
    // content, which the map alone holds: its features belong to no class.
    if (notifier.eClass().getFeatureID(feature) >= 0 && notifier.eClass().eGroupOf(feature) === null) {
      this.#keep(notifier, feature, notification);
    }
    if (feature.isReference && (feature as EReference).containment && !notification.isTouch) {
      this.#moved(notification);
    }
  }

  /** Keeps what a feature held before its first change. */
  #keep(notifier: EObject, feature: EStructuralFeature, notification: Notification): void {
    const befores = this.#before.get(notifier) ?? [];
    this.#before.set(notifier, befores);
    if (!befores.some((before) => before.feature === feature)) {
      if (feature.many) {
        const old = listBefore((notifier.eGet(feature) as EList<unknown>).toArray(), notification);
        befores.push({ feature, set: feature.unsettable ? notification.wasSet : old.length > 0, value: old });
      } else {
        const old = notification.oldValue;
        befores.push({ feature, set: feature.unsettable ? notification.wasSet : old !== feature.defaultValue, value: old });
      }
    }
  }

  /** Follows objects into and out of containment. */
  #moved(notification: Notification): void {
    const { eventType, oldValue, newValue } = notification;
    const many = eventType === EventType.ADD_MANY || eventType === EventType.REMOVE_MANY;
    const added = eventType === EventType.ADD || eventType === EventType.SET || eventType === EventType.UNSET ? [newValue] : eventType === EventType.ADD_MANY ? (newValue as unknown[]) : [];
    const removed = eventType === EventType.REMOVE || eventType === EventType.SET || eventType === EventType.UNSET ? [oldValue] : many && eventType === EventType.REMOVE_MANY ? ((oldValue as unknown[] | null) ?? []) : [];
    for (const object of removed as (EObject | null)[]) {
      if (object !== null && !this.#left.includes(object)) {
        this.#left.push(object);
      }
    }
    for (const object of added as (EObject | null)[]) {
      // An object the recorder already follows only changed places.
      if (object !== null && !this.#original.has(object) && !this.#joined.includes(object) && !object.eAdapters().includes(this.#adapter)) {
        this.#joined.push(object);
      }
    }
  }
}
