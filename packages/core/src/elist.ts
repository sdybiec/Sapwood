import type { EReference, EStructuralFeature } from "./ecore/metaobjects.js";
import {
  BasicEObject,
  checkNoCycle,
  hasInverse,
  internalIsFrozen,
  batchingInverseUpdates,
  inverseAdd,
  inverseRemove,
  notify,
  sameValue,
} from "./eobject.js";
import { storedValue } from "./ecore/data-types.js";
import { illegalArgument, indexOutOfBounds, unsupported, wrongType } from "./errors.js";
import { EventType, NO_INDEX } from "./notification.js";

/**
 * The live value of a many-valued feature. Every change notifies; batch operations notify once
 * with `ADD_MANY` or `REMOVE_MANY`.
 */
export interface EList<T> extends Iterable<T> {
  readonly size: number;
  get(index: number): T;
  contains(value: T): boolean;
  indexOf(value: T): number;
  /** A snapshot of the elements. */
  toArray(): T[];

  /** Appends `value`. Returns false, changing nothing, when the list is unique and has it already. */
  add(value: T): boolean;
  /** Inserts `value`. Throws `IllegalArgument` when the list is unique and has it already. */
  addAt(index: number, value: T): void;
  addAll(values: Iterable<T>): boolean;
  addAllAt(index: number, values: Iterable<T>): boolean;
  /** Replaces the element at `index` and returns the old one. */
  set(index: number, value: T): T;
  remove(value: T): boolean;
  removeAt(index: number): T;
  removeAll(values: Iterable<T>): boolean;
  /** Moves the element at `oldPosition` to `newPosition` and returns it. Argument order as in Java EMF. */
  move(newPosition: number, oldPosition: number): T;
  clear(): void;
}

/** What the object model needs of the list behind a many-valued feature. Internal. */
export interface InternalList<T> extends EList<T> {
  /** Appends without inverse updates. */
  basicAdd(value: T): void;
  /** Removes without inverse updates. */
  basicRemove(value: T): void;
  /** Replaces a proxy with its target in place. */
  basicResolve(index: number, target: T): void;
}

/** The list behind a many-valued feature of a {@link BasicEObject}. Internal. */
export class EListImpl<T> implements InternalList<T> {
  readonly #owner: BasicEObject;
  readonly #feature: EStructuralFeature;
  #items: T[] = [];

  constructor(owner: BasicEObject, feature: EStructuralFeature) {
    this.#owner = owner;
    this.#feature = feature;
  }

  get size(): number {
    return this.#items.length;
  }

  get(index: number): T {
    this.#checkIndex(index, this.#items.length - 1);
    return this.#items[index] as T;
  }

  contains(value: T): boolean {
    const feature = this.#feature;
    if (
      feature.isReference &&
      (feature as EReference).containment &&
      value instanceof BasicEObject &&
      value.eContainer() === null &&
      !value.eIsProxy()
    ) {
      // An object with no container is in no containment list: answering at once keeps adding n
      // new objects, as loading does, linear instead of quadratic.
      return false;
    }
    return this.indexOf(value) >= 0;
  }

  indexOf(value: T): number {
    if (this.#feature.isReference) {
      return this.#items.indexOf(value);
    }
    return this.#items.findIndex((item) => sameValue(item, value));
  }

  toArray(): T[] {
    return [...this.#items];
  }

  [Symbol.iterator](): Iterator<T> {
    return this.toArray()[Symbol.iterator]();
  }

  // ---------------------------------------------------------------------------------------------
  // Changes

  add(value: T): boolean {
    this.#checkWritable();
    if (this.#feature.unique && this.contains(value)) {
      return false;
    }
    this.addAt(this.#items.length, value);
    return true;
  }

  addAt(index: number, given: T): void {
    const value = storedValue(this.#feature, given);
    this.#checkWritable();
    this.#checkIndex(index, this.#items.length);
    this.#checkValue(value);
    if (this.#feature.unique && this.contains(value)) {
      throw illegalArgument("the list is unique and already contains the value");
    }
    this.#insert(index, value);
  }

  /**
   * Inserts like {@link addAt} but without the uniqueness check, as Java EMF does while it reads
   * a document: a unique list can then hold a value twice. Internal; format readers use it.
   */
  uncheckedAddAt(index: number, given: T): void {
    const value = storedValue(this.#feature, given);
    this.#checkWritable();
    this.#checkIndex(index, this.#items.length);
    this.#checkValue(value);
    this.#insert(index, value);
  }

  #insert(index: number, value: T): void {
    if (this.#isContainment()) {
      checkNoCycle(this.#owner, value as BasicEObject);
    }
    const wasSet = this.#items.length > 0;
    if (this.#isContainment()) {
      // As recorded on Java EMF (`notifications/observed-index`): the object is in this list before
      // its old container reports the removal, so a listener there can read where it went.
      this.#items.splice(index, 0, value);
      inverseAdd(this.#owner, this.#feature as EReference, value as BasicEObject);
    } else {
      if (hasInverse(this.#feature)) {
        inverseAdd(this.#owner, this.#feature as EReference, value as BasicEObject);
      }
      this.#items.splice(index, 0, value);
    }
    notify(this.#owner, EventType.ADD, this.#feature, null, value, index, wasSet);
  }

  addAll(values: Iterable<T>): boolean {
    return this.addAllAt(this.#items.length, values);
  }

  addAllAt(index: number, values: Iterable<T>): boolean {
    this.#checkWritable();
    this.#checkIndex(index, this.#items.length);
    const added: T[] = [];
    for (const given of values) {
      const value = storedValue(this.#feature, given);
      this.#checkValue(value);
      if (this.#feature.unique && (this.contains(value) || this.#includes(added, value))) {
        continue;
      }
      added.push(value);
    }
    if (added.length === 0) {
      return false;
    }
    if (added.length === 1) {
      this.addAt(index, added[0] as T);
      return true;
    }
    if (this.#isContainment()) {
      for (const value of added) {
        checkNoCycle(this.#owner, value as BasicEObject);
      }
    }
    const wasSet = this.#items.length > 0;
    if (hasInverse(this.#feature)) {
      batchingInverseUpdates(() => {
        for (const value of added) {
          inverseAdd(this.#owner, this.#feature as EReference, value as BasicEObject);
        }
      });
    }
    this.#items.splice(index, 0, ...added);
    notify(this.#owner, EventType.ADD_MANY, this.#feature, null, added, index, wasSet);
    return true;
  }

  set(index: number, given: T): T {
    const value = storedValue(this.#feature, given);
    this.#checkWritable();
    this.#checkIndex(index, this.#items.length - 1);
    this.#checkValue(value);
    const old = this.#items[index] as T;
    if (this.#feature.unique) {
      const existing = this.indexOf(value);
      if (existing >= 0 && existing !== index) {
        throw illegalArgument("the list is unique and already contains the value");
      }
    }
    const same = this.#feature.isReference ? old === value : sameValue(old, value);
    if (!same && hasInverse(this.#feature)) {
      if (this.#isContainment()) {
        checkNoCycle(this.#owner, value as BasicEObject);
      }
      inverseRemove(this.#owner, this.#feature as EReference, old as BasicEObject);
      inverseAdd(this.#owner, this.#feature as EReference, value as BasicEObject);
    }
    this.#items[index] = value;
    notify(this.#owner, EventType.SET, this.#feature, old, value, index, true, same);
    return old;
  }

  remove(value: T): boolean {
    this.#checkWritable();
    const index = this.indexOf(value);
    if (index < 0) {
      return false;
    }
    this.removeAt(index);
    return true;
  }

  removeAt(index: number): T {
    this.#checkWritable();
    this.#checkIndex(index, this.#items.length - 1);
    const value = this.#items[index] as T;
    if (hasInverse(this.#feature)) {
      inverseRemove(this.#owner, this.#feature as EReference, value as BasicEObject);
    }
    this.#items.splice(index, 1);
    notify(this.#owner, EventType.REMOVE, this.#feature, value, null, index, true);
    return value;
  }

  removeAll(values: Iterable<T>): boolean {
    this.#checkWritable();
    const targets = [...values];
    const indices: number[] = [];
    this.#items.forEach((item, i) => {
      if (this.#includes(targets, item)) {
        indices.push(i);
      }
    });
    if (indices.length === 0) {
      return false;
    }
    if (indices.length === 1) {
      this.removeAt(indices[0] as number);
      return true;
    }
    this.#removeIndices(indices, true);
    return true;
  }

  clear(): void {
    this.#checkWritable();
    const size = this.#items.length;
    if (size === 0) {
      notify(this.#owner, EventType.REMOVE_MANY, this.#feature, [], null, NO_INDEX, false);
      return;
    }
    if (size === 1) {
      this.removeAt(0);
      return;
    }
    this.#removeIndices([...this.#items.keys()], false);
  }

  move(newPosition: number, oldPosition: number): T {
    this.#checkWritable();
    const last = this.#items.length - 1;
    this.#checkIndex(oldPosition, last);
    this.#checkIndex(newPosition, last);
    const [value] = this.#items.splice(oldPosition, 1) as [T];
    this.#items.splice(newPosition, 0, value);
    notify(this.#owner, EventType.MOVE, this.#feature, oldPosition, value, newPosition, true, oldPosition === newPosition);
    return value;
  }

  /**
   * Fills a new, empty list of a new object that nothing observes, as loading does: no checks, no
   * notifications. Each value must be new to the list, and a contained one new to any container.
   * @internal
   */
  internalFill(values: readonly T[]): void {
    for (const value of values) {
      this.#items.push(value);
    }
  }

  // ---------------------------------------------------------------------------------------------
  // Basic changes: no inverse updates. Used for the other end of a bidirectional reference.

  /** Appends without inverse updates, notifying `ADD`. Ignores a value already present. */
  basicAdd(value: T): void {
    if (this.#feature.unique && this.contains(value)) {
      return;
    }
    const wasSet = this.#items.length > 0;
    this.#items.push(value);
    notify(this.#owner, EventType.ADD, this.#feature, null, value, this.#items.length - 1, wasSet);
  }

  /** Removes without inverse updates, notifying `REMOVE`. */
  basicRemove(value: T): void {
    const index = this.indexOf(value);
    if (index < 0) {
      return;
    }
    this.#items.splice(index, 1);
    notify(this.#owner, EventType.REMOVE, this.#feature, value, null, index, true);
  }

  // ---------------------------------------------------------------------------------------------

  /** Removes the elements at the given ascending indices with one `REMOVE_MANY`. */
  #removeIndices(indices: number[], reportIndices: boolean): void {
    const removed = indices.map((i) => this.#items[i] as T);
    if (hasInverse(this.#feature)) {
      for (const value of removed) {
        inverseRemove(this.#owner, this.#feature as EReference, value as BasicEObject);
      }
    }
    for (let k = indices.length - 1; k >= 0; k--) {
      this.#items.splice(indices[k] as number, 1);
    }
    notify(
      this.#owner,
      EventType.REMOVE_MANY,
      this.#feature,
      removed,
      reportIndices ? indices : null,
      reportIndices ? (indices[0] as number) : NO_INDEX,
      true,
    );
  }

  #includes(values: readonly T[], value: T): boolean {
    return this.#feature.isReference ? values.includes(value) : values.some((v) => sameValue(v, value));
  }

  #isContainment(): boolean {
    return this.#feature.isReference && (this.#feature as EReference).containment;
  }

  #checkIndex(index: number, max: number): void {
    if (!Number.isInteger(index) || index < 0 || index > max) {
      throw indexOutOfBounds(index, this.#items.length);
    }
  }

  #checkValue(value: T): void {
    if (!this.#feature.isReference) {
      return;
    }
    if (!(value instanceof BasicEObject)) {
      throw wrongType(`feature '${this.#feature.name}' takes model objects`);
    }
    const type = (this.#feature as EReference).eReferenceType;
    if (type !== null && !type.isInstance(value)) {
      throw wrongType(`a ${value.eClass().name} is not a ${type.name}`);
    }
  }

  #checkWritable(): void {
    if (internalIsFrozen(this.#owner)) {
      throw unsupported("the object is frozen: it belongs to a registered package or a read-only resource");
    }
  }

  /** Replaces a proxy with its target in place: no checks, no inverse updates, notifies `RESOLVE`. */
  basicResolve(index: number, target: T): void {
    const proxy = this.#items[index] as T;
    this.#items[index] = target;
    notify(this.#owner, EventType.RESOLVE, this.#feature, proxy, target, index, false, true);
  }

  /** Inserts with no checks, notifications or inverse updates, for lists a class keeps in step itself. */
  rawInsert(index: number, ...values: T[]): void {
    this.#items.splice(index, 0, ...values);
  }

  /** Removes with no checks, notifications or inverse updates, for lists a class keeps in step itself. */
  rawRemoveAt(index: number): T {
    return this.#items.splice(index, 1)[0] as T;
  }

  /** Fills the list during bootstrap: no checks, no notifications, no inverse updates. */
  bootstrapPush(value: T): void {
    this.#items.push(value);
  }
}

/** A read-only list over a computed array, for derived features. */
export class ReadonlyEList<T> implements EList<T> {
  readonly #items: readonly T[];

  constructor(items: readonly T[]) {
    this.#items = items;
  }

  get size(): number {
    return this.#items.length;
  }

  get(index: number): T {
    if (!Number.isInteger(index) || index < 0 || index >= this.#items.length) {
      throw indexOutOfBounds(index, this.#items.length);
    }
    return this.#items[index] as T;
  }

  contains(value: T): boolean {
    return this.#items.includes(value);
  }

  indexOf(value: T): number {
    return this.#items.indexOf(value);
  }

  toArray(): T[] {
    return [...this.#items];
  }

  [Symbol.iterator](): Iterator<T> {
    return this.#items[Symbol.iterator]();
  }

  add(): boolean {
    throw unsupported("the list is read-only");
  }
  addAt(): void {
    throw unsupported("the list is read-only");
  }
  addAll(): boolean {
    throw unsupported("the list is read-only");
  }
  addAllAt(): boolean {
    throw unsupported("the list is read-only");
  }
  set(): T {
    throw unsupported("the list is read-only");
  }
  remove(): boolean {
    throw unsupported("the list is read-only");
  }
  removeAt(): T {
    throw unsupported("the list is read-only");
  }
  removeAll(): boolean {
    throw unsupported("the list is read-only");
  }
  move(): T {
    throw unsupported("the list is read-only");
  }
  clear(): void {
    throw unsupported("the list is read-only");
  }
}
