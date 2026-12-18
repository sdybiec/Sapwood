import type { EClass, EOperation, EReference, EStructuralFeature } from "./ecore/metaobjects.js";
import { storedValue } from "./ecore/data-types.js";
import { EListImpl, type EList, type InternalList } from "./elist.js";
import { FeatureMapImpl } from "./feature-map.js";
import { illegalArgument, unsupported, wrongType } from "./errors.js";
import { AdapterList, EventType, NO_INDEX, type Adapter, type Notification } from "./notification.js";
import type { Resource } from "./resource.js";
import { URI } from "./uri.js";

/**
 * How reflective calls name a feature: the feature itself, its name, or its ID in the object's
 * class (its index in `eAllStructuralFeatures`, as generated packages number them).
 */
export type FeatureRef = EStructuralFeature | string | number;

/** The feature a reference names in an object's class, or null when the class has none. */
export function featureOf(object: EObject, ref: FeatureRef): EStructuralFeature | null {
  const eClass = object.eClass();
  if (typeof ref === "string") {
    return eClass.getEStructuralFeature(ref);
  }
  if (typeof ref === "number") {
    return Number.isInteger(ref) ? (eClass.eAllStructuralFeatures[ref] ?? null) : null;
  }
  return ref;
}

/** The reflective view of every model object. */
export interface EObject {
  eClass(): EClass;
  eGet(feature: FeatureRef): unknown;
  eSet(feature: FeatureRef, value: unknown): void;
  eIsSet(feature: FeatureRef): boolean;
  eUnset(feature: FeatureRef): void;
  eContainer(): EObject | null;
  /** The feature of the container that holds this object. */
  eContainingFeature(): EReference | null;
  /** The containment feature of the container that holds this object. */
  eContainmentFeature(): EReference | null;
  /**
   * The objects this one contains, in feature order. As on Java EMF, only features that are set
   * count, so Ecore's implied generic types are not listed. Proxies are listed as they are.
   */
  eContents(): readonly EObject[];
  /** Everything this object contains, directly or not, depth first: each object before its contents. */
  eAllContents(): IterableIterator<EObject>;
  /**
   * The objects this one refers to without containing them or being contained by them, in
   * feature order. Derived references count, and only features that are set.
   */
  eCrossReferences(): readonly EObject[];
  /** The resource that holds this object, directly or through its container. */
  eResource(): Resource | null;
  /** Whether this object stands in for one in a resource that is not loaded. */
  eIsProxy(): boolean;
  /** The URI of the object this proxy stands in for, or null. */
  eProxyURI(): URI | null;
  /**
   * Invokes an operation of this object's class. An operation of another class is an
   * `IllegalArgument`; one the class has no behavior for is `Unsupported`, as on Java EMF's
   * dynamic objects. An error the behavior throws is thrown as it is, not wrapped.
   */
  eInvoke(operation: EOperation, args?: readonly unknown[] | null): unknown;
  eAdapters(): AdapterList;
  eDeliver(): boolean;
  eSetDeliver(deliver: boolean): void;
}

// -----------------------------------------------------------------------------------------------
// Internal access to private state, for the list implementation and the bootstrap. Not exported
// from the package index.

/** What `eDerivedGet` returns for a derived feature the class does not compute. */
export const NOT_COMPUTED: unique symbol = Symbol("not computed");

/** Told when an object's resource changes, once a resource tracks IDs. Null until then. */
let resourceChanged: ((object: BasicEObject, from: Resource | null, to: Resource | null) => void) | null = null;

/** Registers the one listener for objects that change resource. Internal; the resource uses it. */
export function internalOnResourceChange(
  hook: (object: BasicEObject, from: Resource | null, to: Resource | null) => void,
): void {
  resourceChanged = hook;
}

let slotsOf: (o: BasicEObject) => unknown[];
let containerOf: (o: BasicEObject) => BasicEObject | null;
let containingFeatureOf: (o: BasicEObject) => EReference | null;
let setContainer: (o: BasicEObject, container: BasicEObject | null, feature: EReference | null) => void;
let setEClass: (o: BasicEObject, eClass: EClass) => void;
let setFrozen: (o: BasicEObject) => void;
let isFrozen: (o: BasicEObject) => boolean;
let listOf: (o: BasicEObject, id: number, feature: EStructuralFeature) => InternalList<unknown>;
let directResourceOf: (o: BasicEObject) => Resource | null;
let setDirectResource: (o: BasicEObject, resource: Resource | null) => void;
let setProxyURI: (o: BasicEObject, uri: URI | string | null) => void;

/**
 * The base of every model object: dynamic instances, Ecore's own metaobjects and, later,
 * generated classes. Values live in a slot array indexed by feature ID. A slot holding
 * `undefined` is unset.
 */
export class BasicEObject implements EObject {
  #eClass: EClass | null;
  #slots: unknown[];
  #container: BasicEObject | null = null;
  #containingFeature: EReference | null = null;
  /** The resource this object is a root of. Contained objects find theirs through the container. */
  #resource: Resource | null = null;
  #proxyURI: URI | null = null;
  #adapters: AdapterList | null = null;
  #deliver = true;
  #frozen = false;

  static {
    slotsOf = (o) => o.#slots;
    containerOf = (o) => o.#container;
    containingFeatureOf = (o) => o.#containingFeature;
    setContainer = (o, container, feature) => {
      const from = resourceChanged === null ? null : o.eResource();
      o.#container = container;
      o.#containingFeature = feature;
      if (resourceChanged !== null && o.eResource() !== from) {
        resourceChanged(o, from, o.eResource());
      }
    };
    setEClass = (o, eClass) => {
      o.#eClass = eClass;
    };
    setFrozen = (o) => {
      o.#frozen = true;
    };
    isFrozen = (o) => o.#frozen;
    directResourceOf = (o) => o.#resource;
    setDirectResource = (o, resource) => {
      const from = resourceChanged === null ? null : o.eResource();
      o.#resource = resource;
      if (resourceChanged !== null && o.eResource() !== from) {
        resourceChanged(o, from, o.eResource());
      }
    };
    setProxyURI = (o, uri) => {
      o.#proxyURI = typeof uri === "string" ? URI.createURI(uri) : uri;
    };
    listOf = (o, id, feature) => {
      let list = o.#slots[id] as InternalList<unknown> | undefined;
      if (list === undefined) {
        // The values of a feature that belongs to a feature map live in the map.
        const map = o.#eClass === null ? null : groupOf(o, feature);
        if (map !== null) {
          return map.memberList(feature);
        }
        list = feature.isFeatureMap
          ? (new FeatureMapImpl(o, feature) as unknown as InternalList<unknown>)
          : new EListImpl<unknown>(o, feature);
        o.#slots[id] = list;
      }
      return list;
    };
  }

  /**
   * @param eClass The object's class. Only the bootstrap passes `null`, and sets it later.
   * @param slotCount The number of slots; defaults to the class's feature count.
   */
  constructor(eClass: EClass | null, slotCount?: number) {
    this.#eClass = eClass;
    const count = slotCount ?? eClass?.featureCount ?? 0;
    this.#slots = new Array<unknown>(count).fill(undefined);
  }

  eClass(): EClass {
    if (this.#eClass === null) {
      throw new Error("object has no class yet (bootstrap incomplete)");
    }
    return this.#eClass;
  }

  // ---------------------------------------------------------------------------------------------
  // Reflection

  eGet(featureOrName: FeatureRef): unknown {
    const [id, feature] = this.#resolve(featureOrName);
    if (feature.derived) {
      const computed = this.eDerivedGet(id, feature);
      if (computed !== NOT_COMPUTED) {
        return computed;
      }
    }
    if (feature.many) {
      return this.eListView(id, feature, listOf(this, id, feature));
    }
    if (isContainerReference(feature)) {
      return this.#containingFeature !== null && this.#containingFeature === feature.eOpposite
        ? this.#container
        : null;
    }
    const map = groupOf(this, feature);
    if (map !== null) {
      return map.singleGet(feature);
    }
    const value = this.#slots[id];
    return value === undefined ? feature.defaultValue : value;
  }

  eSet(featureOrName: FeatureRef, value: unknown): void {
    const [id, feature] = this.#resolve(featureOrName);
    this.#checkWritable(feature);
    if (this.eCustomSet(id, feature, value)) {
      return;
    }
    if (feature.many) {
      if (value === null || value === undefined || typeof (value as Iterable<unknown>)[Symbol.iterator] !== "function") {
        throw wrongType(`feature '${feature.name}' takes a collection`);
      }
      const values = [...(value as Iterable<unknown>)];
      const list = this.eListView(id, feature, listOf(this, id, feature));
      list.clear();
      list.addAll(values);
      return;
    }
    setSingle(this, id, feature, value);
  }

  eIsSet(featureOrName: FeatureRef): boolean {
    const [id, feature] = this.#resolve(featureOrName);
    if (feature.derived) {
      return this.eDerivedIsSet(id, feature);
    }
    return isSetInSlot(this, id, feature);
  }

  eUnset(featureOrName: FeatureRef): void {
    const [id, feature] = this.#resolve(featureOrName);
    this.#checkWritable(feature);
    if (!feature.many && this.eCustomSet(id, feature, feature.isReference ? null : feature.defaultValue)) {
      return;
    }
    const map = feature.many ? null : groupOf(this, feature);
    if (map !== null) {
      map.singleUnset(feature);
    } else if (feature.many) {
      this.eListView(id, feature, listOf(this, id, feature)).clear();
    } else if (feature.unsettable) {
      unsetSingle(this, id, feature);
    } else {
      setSingle(this, id, feature, feature.isReference ? null : feature.defaultValue);
    }
  }

  eContainer(): EObject | null {
    return this.#container;
  }

  eContainingFeature(): EReference | null {
    return this.#containingFeature;
  }

  eContainmentFeature(): EReference | null {
    return this.#containingFeature;
  }

  eContents(): readonly EObject[] {
    return this.#referenced((reference) => reference.containment);
  }

  *eAllContents(): IterableIterator<EObject> {
    for (const child of this.eContents()) {
      yield child;
      yield* child.eAllContents();
    }
  }

  eCrossReferences(): readonly EObject[] {
    return this.#referenced((reference) => !reference.containment && !reference.container);
  }

  /**
   * As recorded in `contents/*`: the values of the chosen references that are set, in feature
   * order. The values a feature map holds are listed in the map's place, in its order
   * (`featuremaps/group-members`).
   */
  #referenced(chosen: (reference: EReference) => boolean): EObject[] {
    const result: EObject[] = [];
    const eClass = this.eClass();
    for (const feature of eClass.eAllStructuralFeatures) {
      if (feature.isFeatureMap) {
        for (const entry of this.eSlotItems<{ eStructuralFeature: EStructuralFeature; value: unknown }>(eClass.getFeatureID(feature))) {
          if (entry.eStructuralFeature.isReference && chosen(entry.eStructuralFeature as EReference)) {
            result.push(entry.value as EObject);
          }
        }
        continue;
      }
      if (!feature.isReference || !chosen(feature as EReference) || eClass.eGroupOf(feature) !== null || !this.eIsSet(feature)) {
        continue;
      }
      const value = this.eGet(feature);
      if (feature.many) {
        result.push(...(value as Iterable<EObject>));
      } else if (value !== null) {
        result.push(value as EObject);
      }
    }
    return result;
  }

  /**
   * Every object this one contains, whether or not the feature counts as set. For work that must
   * reach the whole tree, such as freezing a package. Internal.
   * @internal
   */
  eAllContained(): BasicEObject[] {
    const result: BasicEObject[] = [];
    for (const feature of this.eClass().eAllContainments) {
      if (feature.derived && this.eDerivedGet(this.eClass().getFeatureID(feature), feature) !== NOT_COMPUTED) {
        continue;
      }
      const value = this.eGet(feature);
      if (feature.many) {
        result.push(...(value as Iterable<BasicEObject>));
      } else if (value !== null) {
        result.push(value as BasicEObject);
      }
    }
    return result;
  }

  eResource(): Resource | null {
    for (let current: BasicEObject | null = this; current !== null; current = current.#container) {
      if (current.#resource !== null) {
        return current.#resource;
      }
    }
    return null;
  }

  eIsProxy(): boolean {
    return this.#proxyURI !== null;
  }

  eProxyURI(): URI | null {
    return this.#proxyURI;
  }

  eInvoke(operation: EOperation, args?: readonly unknown[] | null): unknown {
    const id = this.eClass().getOperationID(operation);
    if (id < 0) {
      throw illegalArgument(`operation '${operation.name}' is not an operation of class '${this.eClass().name}'`);
    }
    return this.eDerivedInvoke(id, operation, args ?? []);
  }

  eAdapters(): AdapterList {
    this.#adapters ??= new AdapterList(this);
    return this.#adapters;
  }

  /** Whether any adapter is attached, without creating the list. Internal. */
  eHasAdapters(): boolean {
    return this.#adapters !== null && this.#adapters.size > 0;
  }

  eDeliver(): boolean {
    return this.#deliver;
  }

  eSetDeliver(deliver: boolean): void {
    this.#deliver = deliver;
  }

  // ---------------------------------------------------------------------------------------------
  // Behavior hooks for subclasses (Ecore's metaobjects, later generated classes)

  /**
   * Runs an operation, by its ID in this object's class. Behavior lives on the class: a subclass
   * overrides this for the operations it implements and calls `super` for the rest.
   */
  protected eDerivedInvoke(_id: number, operation: EOperation, _args: readonly unknown[]): unknown {
    throw unsupported(`operation '${operation.name}' has no behavior`);
  }

  /**
   * Computes a derived feature, or returns {@link NOT_COMPUTED} when the class has no behavior
   * for it. Behavior lives on the class, never in slots. A derived feature without behavior is
   * stored and written like any other, as Java EMF does on dynamic objects.
   */
  protected eDerivedGet(_id: number, _feature: EStructuralFeature): unknown {
    return NOT_COMPUTED;
  }

  /**
   * Whether a derived feature counts as set: for a computed one, by default, whether it differs
   * from its default; for a stored one, as for any stored feature.
   */
  protected eDerivedIsSet(id: number, feature: EStructuralFeature): boolean {
    const value = this.eDerivedGet(id, feature);
    if (value === NOT_COMPUTED) {
      return isSetInSlot(this, id, feature);
    }
    if (feature.many) {
      return (value as EList<unknown>).size > 0;
    }
    return value !== null && value !== undefined && !sameValue(value, feature.defaultValue);
  }

  /**
   * Lets a class take over setting (and unsetting, as a set to the default) one of its features,
   * when a change has to keep other features in step. Returns whether it handled the change.
   * @internal
   */
  protected eCustomSet(_id: number, _feature: EStructuralFeature, _value: unknown): boolean {
    return false;
  }

  /**
   * The list callers see for a many-valued feature. A class overrides this when changes to the
   * list have to keep another feature in step; `list` is the stored one.
   * @internal
   */
  protected eListView(_id: number, _feature: EStructuralFeature, list: InternalList<unknown>): EList<unknown> {
    return list;
  }

  /**
   * Called when `child` leaves this container's containment `feature` for another place. A class
   * that keeps other features in step with it returns true after doing the removal itself.
   * Internal.
   * @internal
   */
  eReleaseContained(_feature: EReference, _child: BasicEObject): boolean {
    return false;
  }

  /**
   * Called before a proxy this object holds in the reference with the given feature ID is
   * replaced by its target (`index` is `NO_INDEX` for a single-valued reference), for a class
   * that keeps something else in step. Internal.
   * @internal
   */
  eResolving(_id: number, _index: number, _proxy: BasicEObject, _target: BasicEObject): void {}

  /**
   * Called after that replacement and its notification. Internal.
   * @internal
   */
  eResolved(_id: number, _index: number, _proxy: BasicEObject, _target: BasicEObject): void {}

  /**
   * The raw slot value, `undefined` when unset. For accessors in subclasses.
   * @internal
   */
  protected eSlot(id: number): unknown {
    return this.#slots[id];
  }

  /**
   * The live list in a many-valued slot. For accessors in subclasses.
   * @internal
   */
  protected eSlotList<T>(id: number, feature: EStructuralFeature): EList<T> {
    return listOf(this, id, feature) as EList<T>;
  }

  /**
   * The elements of a many-valued slot, without creating its list. For computed features.
   * @internal
   */
  protected eSlotItems<T>(id: number): readonly T[] {
    const list = this.#slots[id] as EListImpl<T> | undefined;
    return list === undefined ? [] : list.toArray();
  }

  /**
   * Whether this object belongs to a frozen (registered) package.
   * @internal
   */
  protected get eFrozen(): boolean {
    return this.#frozen;
  }

  // ---------------------------------------------------------------------------------------------

  #resolve(featureOrName: FeatureRef): [number, EStructuralFeature] {
    const eClass = this.eClass();
    if (typeof featureOrName === "number") {
      const feature = featureOf(this, featureOrName);
      if (feature === null) {
        throw illegalArgument(`class '${eClass.name}' has no feature with ID ${featureOrName}`);
      }
      return [featureOrName, feature];
    }
    if (typeof featureOrName === "string") {
      const feature = eClass.getEStructuralFeature(featureOrName);
      if (feature === null) {
        throw illegalArgument(`class '${eClass.name}' has no feature '${featureOrName}'`);
      }
      return [eClass.getFeatureID(feature), feature];
    }
    const id = eClass.getFeatureID(featureOrName);
    if (id < 0) {
      throw illegalArgument(`'${featureOrName.name}' is not a feature of class '${eClass.name}'`);
    }
    return [id, featureOrName];
  }

  #checkWritable(feature: EStructuralFeature): void {
    if (this.#frozen) {
      throw unsupported("the object is frozen: it belongs to a registered package or a read-only resource");
    }
    if (!feature.changeable) {
      // IllegalArgument, as recorded on Java EMF.
      throw illegalArgument(`feature '${feature.name}' is not changeable`);
    }
    if (feature.derived && this.eDerivedGet(this.eClass().getFeatureID(feature), feature) !== NOT_COMPUTED) {
      throw unsupported(`feature '${feature.name}' is computed`);
    }
  }
}

export {
  containerOf as internalContainerOf,
  directResourceOf as internalDirectResourceOf,
  setDirectResource as internalSetDirectResource,
  setProxyURI as internalSetProxyURI,
  isFrozen as internalIsFrozen,
  listOf as internalListOf,
  setContainer as internalSetContainer,
  setEClass as internalSetEClass,
  setFrozen as internalSetFrozen,
  slotsOf as internalSlotsOf,
};

// -----------------------------------------------------------------------------------------------
// Values

/** Value equality for attributes: Java `equals` semantics for the built-in types. */
export function sameValue(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) {
    return true;
  }
  return a instanceof Date && b instanceof Date && a.getTime() === b.getTime();
}

function isContainerReference(feature: EStructuralFeature): feature is EReference {
  return feature.isReference && (feature as EReference).container;
}

/** The feature map that holds the values of `feature` in this object, or null for an ordinary feature. */
function groupOf(object: BasicEObject, feature: EStructuralFeature): FeatureMapImpl | null {
  const eClass = object.eClass();
  const map = eClass.eGroupOf(feature);
  return map === null ? null : (listOf(object, eClass.getFeatureID(map), map) as unknown as FeatureMapImpl);
}

export { groupOf as internalGroupOf };

function isSetInSlot(object: BasicEObject, id: number, feature: EStructuralFeature): boolean {
  const map = groupOf(object, feature);
  if (map !== null) {
    return map.memberCount(feature) > 0;
  }
  if (feature.many) {
    const list = slotsOf(object)[id] as EListImpl<unknown> | undefined;
    return list !== undefined && list.size > 0;
  }
  if (isContainerReference(feature)) {
    return containerOf(object) !== null && containingFeatureOf(object) === feature.eOpposite;
  }
  const value = slotsOf(object)[id];
  if (feature.unsettable) {
    return value !== undefined;
  }
  if (value === undefined) {
    return false;
  }
  return feature.isReference ? value !== null : !sameValue(value, feature.defaultValue);
}

export function checkReferenceValue(feature: EStructuralFeature, value: unknown): asserts value is BasicEObject | null {
  if (value === null) {
    return;
  }
  if (!(value instanceof BasicEObject)) {
    throw wrongType(`feature '${feature.name}' takes model objects`);
  }
  const type = (feature as EReference).eReferenceType;
  if (type !== null && !type.isInstance(value)) {
    throw wrongType(`a ${value.eClass().name} is not a ${type.name}`);
  }
}

// -----------------------------------------------------------------------------------------------
// Notification

let held: { readonly notifier: BasicEObject; readonly queue: (() => void)[] } | null = null;

/**
 * Runs `action` while holding back the notifications `notifier` sends. If it sent any, runs
 * `beforeRelease` and then delivers them. For a change that other objects must report first.
 */
export function holdingNotifications<T>(notifier: BasicEObject, action: () => T, beforeRelease: () => void): T {
  const outer = held;
  const mine = { notifier, queue: [] as (() => void)[] };
  held = mine;
  let result: T;
  try {
    result = action();
  } finally {
    held = outer;
  }
  if (mine.queue.length > 0) {
    beforeRelease();
    mine.queue.forEach((send) => send());
  }
  return result;
}

interface Deferred {
  readonly send: () => void;
  /** Set for the removal of one element from a list. */
  readonly removal?: BatchRemoval;
}

/** One element removed from a list during a batch: an object's feature or a resource's contents. Internal. */
export interface BatchRemoval {
  /** The notifier and the list on it; removals with the same two are merged. */
  readonly notifier: object;
  readonly feature: unknown;
  readonly value: unknown;
  readonly position: number;
  readonly wasSet: boolean;
  /** Sends the merged `REMOVE_MANY`. */
  readonly sendMany: (values: unknown[], indices: number[], position: number, wasSet: boolean) => void;
}

let batch: Deferred[] | null = null;

/**
 * Runs the inverse updates of a batch add, then delivers what they notified. Java EMF sends the
 * removals such an add causes on one other list as a single `REMOVE_MANY`, in the place of the
 * first: the elements in list order, with the indices they had before any was removed
 * (`notifications/batch-opposites`).
 */
export function batchingInverseUpdates(action: () => void): void {
  if (batch !== null) {
    action();
    return;
  }
  const mine: Deferred[] = [];
  batch = mine;
  try {
    action();
  } finally {
    batch = null;
  }
  const done = new Set<Deferred>();
  for (const entry of mine) {
    if (done.has(entry)) {
      continue;
    }
    const first = entry.removal;
    const group =
      first === undefined
        ? []
        : mine.filter((e) => e.removal !== undefined && e.removal.notifier === first.notifier && e.removal.feature === first.feature);
    if (first === undefined || group.length < 2) {
      entry.send();
      continue;
    }
    // The index each element had before the first removal, from the index it was removed at.
    const removed: { index: number; value: unknown }[] = [];
    const inOrder: number[] = [];
    for (const { removal } of group) {
      let index = (removal as NonNullable<Deferred["removal"]>).position;
      for (const earlier of [...removed].sort((a, b) => a.index - b.index)) {
        if (earlier.index <= index) {
          index++;
        }
      }
      removed.push({ index, value: (removal as NonNullable<Deferred["removal"]>).value });
      inOrder.push(index);
      done.add(group[removed.length - 1] as Deferred);
    }
    removed.sort((a, b) => a.index - b.index);
    // Java EMF's position: the lower index of the first two removals, whatever follows.
    const position = Math.min(inOrder[0] as number, inOrder[1] as number);
    first.sendMany(
      removed.map((each) => each.value),
      removed.map((each) => each.index),
      position,
      first.wasSet,
    );
  }
}

/** Holds a notification that is not an object's (a resource's) until the batch is delivered. Internal. */
export function deferInBatch(send: () => void, removal?: BatchRemoval): boolean {
  if (batch === null) {
    return false;
  }
  batch.push(removal === undefined ? { send } : { send, removal });
  return true;
}

/** Delivers a notification to the notifier's adapters, if any are listening. */
export function notify(
  notifier: BasicEObject,
  eventType: EventType,
  feature: EStructuralFeature,
  oldValue: unknown,
  newValue: unknown,
  position: number,
  wasSet: boolean,
  isTouch = false,
): void {
  if (batch !== null) {
    const send = (): void => notify(notifier, eventType, feature, oldValue, newValue, position, wasSet, isTouch);
    batch.push(
      eventType === EventType.REMOVE && feature.many
        ? {
            send,
            removal: {
              notifier,
              feature,
              value: oldValue,
              position,
              wasSet,
              sendMany: (values, indices, at, set) => notify(notifier, EventType.REMOVE_MANY, feature, values, indices, at, set),
            },
          }
        : { send },
    );
    return;
  }
  if (held !== null && held.notifier === notifier) {
    const queue = held.queue;
    queue.push(() => notify(notifier, eventType, feature, oldValue, newValue, position, wasSet, isTouch));
    return;
  }
  if (!notifier.eDeliver()) {
    return;
  }
  if (!notifier.eHasAdapters()) {
    return;
  }
  deliver(notifier.eAdapters().toArray(), {
    eventType,
    notifier,
    feature,
    featureID: notifier.eClass().getFeatureID(feature),
    oldValue,
    newValue,
    position,
    wasSet,
    isTouch,
  });
}

/** Hands a notification to each adapter, in insertion order. */
export function deliver(adapters: readonly Adapter[], notification: Notification): void {
  Object.freeze(notification);
  for (const adapter of [...adapters]) {
    adapter.notifyChanged(notification);
  }
}

// -----------------------------------------------------------------------------------------------
// Single-valued features

export function setSingle(object: BasicEObject, id: number, feature: EStructuralFeature, given: unknown): void {
  const value = storedValue(feature, given);
  const map = groupOf(object, feature);
  if (map !== null) {
    map.singleSet(feature, value);
    return;
  }
  const slots = slotsOf(object);
  const wasSet = isSetInSlot(object, id, feature);

  if (!feature.isReference) {
    const old = slots[id] === undefined ? feature.defaultValue : slots[id];
    slots[id] = value;
    const isSetNow = feature.unsettable || !sameValue(value, feature.defaultValue);
    notify(object, EventType.SET, feature, old, value, NO_INDEX, wasSet, sameValue(old, value) && wasSet === isSetNow);
    return;
  }

  checkReferenceValue(feature, value);
  const reference = feature as EReference;
  if (reference.container) {
    setContainerReference(object, reference, value);
    return;
  }

  const old = (slots[id] ?? null) as BasicEObject | null;
  if (old === value) {
    slots[id] = value;
    const isSetNow = reference.unsettable || value !== null;
    notify(object, EventType.SET, reference, old, value, NO_INDEX, wasSet, wasSet === isSetNow);
    return;
  }
  if (reference.containment && value !== null) {
    checkNoCycle(object, value);
  }
  if (old !== null) {
    inverseRemove(object, reference, old);
  }
  if (value !== null) {
    inverseAdd(object, reference, value);
  }
  slots[id] = value;
  notify(object, EventType.SET, reference, old, value, NO_INDEX, wasSet);
}

function unsetSingle(object: BasicEObject, id: number, feature: EStructuralFeature): void {
  const slots = slotsOf(object);
  const wasSet = isSetInSlot(object, id, feature);
  if (feature.isReference) {
    const reference = feature as EReference;
    if (reference.container) {
      // Unsetting a container reference detaches the object from its container.
      setContainerReference(object, reference, null);
      slots[id] = undefined;
      return;
    }
    const old = (slots[id] ?? null) as BasicEObject | null;
    if (old !== null) {
      inverseRemove(object, reference, old);
    }
    slots[id] = undefined;
    notify(object, EventType.UNSET, reference, old, null, NO_INDEX, wasSet, !wasSet);
    return;
  }
  const old = slots[id] === undefined ? feature.defaultValue : slots[id];
  slots[id] = undefined;
  notify(object, EventType.UNSET, feature, old, feature.defaultValue, NO_INDEX, wasSet, !wasSet);
}

/**
 * Sets a container reference (the single-valued opposite of a containment), which moves the
 * object into the new container's containment feature.
 */
function setContainerReference(child: BasicEObject, reference: EReference, container: BasicEObject | null): void {
  const containment = reference.eOpposite as EReference;
  const currentContainer = containerOf(child);
  const currentFeature = containingFeatureOf(child);
  const old = currentFeature === containment ? currentContainer : null;
  const wasSet = old !== null;
  // The same container again is a touch; so is null for an object that has no container at all
  // (`containment/set-lists-with-inverses`).
  if (old === container && (container !== null || currentContainer === null)) {
    notify(child, EventType.SET, reference, old, container, NO_INDEX, wasSet, true);
    return;
  }
  if (container !== null) {
    checkNoCycle(container, child);
  }
  // As recorded on Java EMF (`notifications/observed-container`): the child has its new
  // container, or none, before the old container reports the removal.
  setContainer(child, container, container === null ? null : containment);
  if (currentContainer !== null && currentFeature !== null) {
    basicRemoveFromContainer(child, currentContainer, currentFeature);
    if (currentFeature !== containment) {
      notifyContainerReferenceCleared(child, currentFeature, currentContainer);
    }
  }
  if (container !== null) {
    leaveResource(child, containment);
    basicAddToFeature(container, containment, child);
  }
  notify(child, EventType.SET, reference, old, container, NO_INDEX, wasSet);
}

// -----------------------------------------------------------------------------------------------
// Inverse updates. "Inverse" means the other end of a bidirectional reference: the contained
// object's container for a containment, or the opposite feature for an eOpposite pair. Inverse
// updates notify on the other objects before the operation's own notification, as Java EMF does.

/** Reports whether changes to this reference update another object. */
export function hasInverse(feature: EStructuralFeature): boolean {
  return feature.isReference && ((feature as EReference).containment || (feature as EReference).eOpposite !== null);
}

/** `owner.reference` now includes `value`: update `value`'s side. */
export function inverseAdd(owner: BasicEObject, reference: EReference, value: BasicEObject): void {
  if (reference.containment) {
    attach(value, owner, reference);
    return;
  }
  const opposite = reference.eOpposite;
  if (opposite === null) {
    return;
  }
  if (opposite.many) {
    listOf(value, value.eClass().getFeatureID(opposite), opposite).basicAdd(owner);
    return;
  }
  const map = groupOf(value, opposite);
  if (map !== null) {
    map.memberBasicAdd(opposite, owner);
    return;
  }
  const id = value.eClass().getFeatureID(opposite);
  const slots = slotsOf(value);
  const old = (slots[id] ?? null) as BasicEObject | null;
  if (old === owner) {
    return;
  }
  if (old !== null) {
    removeFromOpposite(old, reference, value);
  }
  slots[id] = owner;
  notify(value, EventType.SET, opposite, old, owner, NO_INDEX, old !== null);
}

/** `owner.reference` no longer includes `value`: update `value`'s side. */
export function inverseRemove(owner: BasicEObject, reference: EReference, value: BasicEObject): void {
  if (reference.containment) {
    // As recorded on Java EMF (`proxies/containment-proxy-remove`): leaving a containment list
    // always clears the container, even when the container is another object (which a resolved
    // containment proxy can cause). A container reference reports the container it had.
    const container = containerOf(value);
    setContainer(value, null, null);
    const opposite = reference.eOpposite;
    if (opposite !== null && container !== null) {
      notify(value, EventType.SET, opposite, container, null, NO_INDEX, true);
    }
    return;
  }
  const opposite = reference.eOpposite;
  if (opposite !== null) {
    removeFromOpposite(value, opposite, owner);
  }
}

/** Removes `owner` from `value.feature` without further inverse updates. */
function removeFromOpposite(value: BasicEObject, feature: EReference, owner: BasicEObject): void {
  const id = value.eClass().getFeatureID(feature);
  if (feature.many) {
    listOf(value, id, feature).basicRemove(owner);
    return;
  }
  const map = groupOf(value, feature);
  if (map !== null) {
    map.memberBasicRemove(feature, owner);
    return;
  }
  const slots = slotsOf(value);
  if (slots[id] === owner) {
    slots[id] = null;
    notify(value, EventType.SET, feature, owner, null, NO_INDEX, true);
  }
}

/** Makes `container.containment` the container of `child`, removing it from its old container. */
function attach(child: BasicEObject, container: BasicEObject, containment: EReference): void {
  const oldContainer = containerOf(child);
  const oldFeature = containingFeatureOf(child);
  // As recorded on Java EMF (`notifications/observed-container`): the child has its new container
  // before the old container reports the removal.
  setContainer(child, container, containment);
  if (oldContainer !== null && oldFeature !== null) {
    basicRemoveFromContainer(child, oldContainer, oldFeature);
  }
  leaveResource(child, containment);
  if (oldContainer !== null && oldFeature !== null && oldFeature !== containment) {
    notifyContainerReferenceCleared(child, oldFeature, oldContainer);
  }
  const opposite = containment.eOpposite;
  if (opposite !== null) {
    const old = oldFeature === containment ? oldContainer : null;
    notify(child, EventType.SET, opposite, old, container, NO_INDEX, old !== null);
  }
}

/**
 * A resource root that gains a container through a containment with resolveProxies=false stops
 * being a root. Through a resolving containment it stays one: that is cross-resource containment,
 * where the object is both contained and the root of its own resource, as in Java EMF.
 */
function leaveResource(child: BasicEObject, containment: EReference): void {
  if (containment.resolveProxies) {
    return;
  }
  const resource = directResourceOf(child);
  if (resource !== null && removeRoot !== null) {
    removeRoot(resource, child);
  }
}

let removeRoot: ((resource: Resource, root: BasicEObject) => void) | null = null;

/** Lets the resource module provide root removal without this module importing it. */
export function internalOnRemoveRoot(hook: (resource: Resource, root: BasicEObject) => void): void {
  removeRoot = hook;
}

/**
 * Whether adding `child` to a resource's contents takes it out of its container. Only a
 * containment with resolveProxies=false does; otherwise the object stays contained and becomes
 * the root of its own resource as well.
 */
export function leavesContainerForResource(child: BasicEObject): boolean {
  const feature = containingFeatureOf(child);
  return feature !== null && !feature.resolveProxies;
}

/**
 * The container side of replacing a containment proxy with its target, before the `RESOLVE`
 * notification, as recorded on Java EMF: the proxy loses its container, and the target gains
 * this one unless it already has a container, which it then keeps. Only a container reference
 * (the containment's opposite) is notified.
 */
export function resolveContainment(
  holder: BasicEObject,
  containment: EReference,
  proxy: BasicEObject,
  target: BasicEObject,
): void {
  const adopt = containerOf(target) === null;
  if (adopt) {
    checkNoCycle(holder, target);
  }
  const opposite = containment.eOpposite;
  setContainer(proxy, null, null);
  if (opposite !== null) {
    notify(proxy, EventType.SET, opposite, holder, null, NO_INDEX, true);
  }
  if (adopt) {
    setContainer(target, holder, containment);
    if (opposite !== null) {
      notify(target, EventType.SET, opposite, null, holder, NO_INDEX, false);
    }
  }
}

/** Removes `child` from its container, if any, notifying on the container and on the child. */
export function detachFromContainer(child: BasicEObject): void {
  const container = containerOf(child);
  const feature = containingFeatureOf(child);
  if (container === null || feature === null) {
    return;
  }
  // As recorded on Java EMF (`notifications/observed-container`): the child has no container
  // before the old container reports the removal.
  setContainer(child, null, null);
  basicRemoveFromContainer(child, container, feature);
  notifyContainerReferenceCleared(child, feature, container);
}

/** When a child leaves a containment that has a container reference, that reference becomes null. */
function notifyContainerReferenceCleared(child: BasicEObject, oldFeature: EReference, oldContainer: BasicEObject): void {
  const opposite = oldFeature.eOpposite;
  if (opposite !== null) {
    notify(child, EventType.SET, opposite, oldContainer, null, NO_INDEX, true);
  }
}

/** Removes `child` from its container's feature, notifying on the container only. */
function basicRemoveFromContainer(child: BasicEObject, container: BasicEObject, feature: EReference): void {
  if (container.eReleaseContained(feature, child)) {
    return;
  }
  const id = container.eClass().getFeatureID(feature);
  if (feature.many) {
    listOf(container, id, feature).basicRemove(child);
    return;
  }
  const map = groupOf(container, feature);
  if (map !== null) {
    map.memberBasicRemove(feature, child);
    return;
  }
  const slots = slotsOf(container);
  if (slots[id] === child) {
    slots[id] = null;
    notify(container, EventType.SET, feature, child, null, NO_INDEX, true);
  }
}

/** Adds `child` to `container.feature`, notifying on the container only. */
function basicAddToFeature(container: BasicEObject, feature: EReference, child: BasicEObject): void {
  const id = container.eClass().getFeatureID(feature);
  if (feature.many) {
    listOf(container, id, feature).basicAdd(child);
    return;
  }
  const map = groupOf(container, feature);
  if (map !== null) {
    // As recorded (`featuremaps/group-opposites`): a single-valued member that already holds an
    // object keeps it, still contained, and gains a second entry.
    map.memberBasicAdd(feature, child);
    return;
  }
  const slots = slotsOf(container);
  const old = (slots[id] ?? null) as BasicEObject | null;
  if (old !== null) {
    setContainer(old, null, null);
    notifyContainerReferenceCleared(old, feature, container);
  }
  slots[id] = child;
  notify(container, EventType.SET, feature, old, child, NO_INDEX, old !== null);
}

/**
 * Rejects making `child` a descendant of itself (spec, containment rule 3). Java EMF allows it;
 * see conformance deviation D1.
 */
export function checkNoCycle(container: BasicEObject, child: BasicEObject): void {
  for (let current: BasicEObject | null = container; current !== null; current = containerOf(current)) {
    if (current === child) {
      throw illegalArgument("containment cycle: an object cannot contain itself or one of its ancestors");
    }
  }
}

