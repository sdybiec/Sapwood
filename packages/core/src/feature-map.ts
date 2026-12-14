import type { EReference, EStructuralFeature } from "./ecore/metaobjects.js";
import type { EList, InternalList } from "./elist.js";
import {
  BasicEObject,
  checkNoCycle,
  hasInverse,
  internalIsFrozen,
  inverseAdd,
  inverseRemove,
  notify,
  sameValue,
} from "./eobject.js";
import { storedValue } from "./ecore/data-types.js";
import { illegalArgument, indexOutOfBounds, unsupported, wrongType } from "./errors.js";
import { EventType, NO_INDEX } from "./notification.js";

/** One element of a feature map: a value, and the feature it is a value of. */
export interface FeatureMapEntry {
  readonly eStructuralFeature: EStructuralFeature;
  readonly value: unknown;
}

/**
 * The value of a feature map: an ordered list of entries, each the value of one of the features
 * that belong to the map. Those features show the same values, each its own, in the map's order,
 * and a change through either is a change to both.
 */
export interface FeatureMap extends EList<FeatureMapEntry> {
  /** The values the map holds for one many-valued feature, as that feature's live list. */
  list<T>(feature: EStructuralFeature): EList<T>;
}

class Entry implements FeatureMapEntry {
  constructor(
    readonly eStructuralFeature: EStructuralFeature,
    readonly value: unknown,
  ) {
    Object.freeze(this);
  }
}

export function createFeatureMapEntry(feature: EStructuralFeature, value: unknown): FeatureMapEntry {
  return new Entry(feature, value);
}

export function isFeatureMapEntry(value: unknown): value is FeatureMapEntry {
  return (
    typeof value === "object" &&
    value !== null &&
    "value" in value &&
    (value as { eStructuralFeature?: unknown }).eStructuralFeature instanceof BasicEObject
  );
}

const textFeatures = new WeakSet<EStructuralFeature>();

/** Marks a feature as one of those for the text, comments and CDATA of mixed content. Internal. */
export function internalMarkTextFeature(feature: EStructuralFeature): void {
  textFeatures.add(feature);
}

/**
 * Whether a feature is for the text, comments or CDATA of mixed content. As recorded on Java EMF
 * (`featuremaps/mixed-*`), a map takes any number of entries of such a feature, reports one as a
 * `SET` like a single-valued feature, and reports the three as one feature in a batch.
 */
function isText(feature: EStructuralFeature): boolean {
  return textFeatures.has(feature);
}

/** Whether a member's values are reported as a list's: many-valued, and not text. */
function isMany(member: EStructuralFeature): boolean {
  return member.many && !isText(member);
}

/** A member's values in the map, where they stand in it, and for a reference, each value's first position. */
interface MemberCache {
  readonly values: unknown[];
  readonly mapIndices: number[];
  readonly positions: Map<unknown, number> | null;
}

function addToCache(cache: MemberCache, value: unknown, mapIndex: number): void {
  if (cache.positions !== null && !cache.positions.has(value)) {
    cache.positions.set(value, cache.values.length);
  }
  cache.values.push(value);
  cache.mapIndices.push(mapIndex);
}

function same(feature: EStructuralFeature, a: unknown, b: unknown): boolean {
  return feature.isReference ? a === b : sameValue(a, b);
}

function isContainment(feature: EStructuralFeature): boolean {
  return feature.isReference && (feature as EReference).containment;
}

/**
 * The list behind a feature map. Notifications are as recorded on Java EMF (`featuremaps/*`): a
 * change is reported on the feature the entry belongs to and then on the map, except a move,
 * which the map reports first. Internal.
 */
export class FeatureMapImpl implements FeatureMap, InternalList<FeatureMapEntry> {
  readonly #owner: BasicEObject;
  readonly #feature: EStructuralFeature;
  #entries: FeatureMapEntry[] = [];
  readonly #views = new Map<EStructuralFeature, MemberList<unknown>>();
  /**
   * Each member's values, in order, built when first asked for and dropped when the entries
   * change, except when entries are only appended: a large document's map is read by member
   * position and searched for each reference, which scanning every entry makes quadratic.
   */
  #members = new Map<EStructuralFeature, MemberCache>();

  constructor(owner: BasicEObject, feature: EStructuralFeature) {
    this.#owner = owner;
    this.#feature = feature;
  }

  // ---------------------------------------------------------------------------------------------
  // Reading

  get size(): number {
    return this.#entries.length;
  }

  get(index: number): FeatureMapEntry {
    this.#checkIndex(index, this.#entries.length - 1);
    return this.#entries[index] as FeatureMapEntry;
  }

  contains(entry: FeatureMapEntry): boolean {
    return this.indexOf(entry) >= 0;
  }

  indexOf(entry: FeatureMapEntry): number {
    if (!isFeatureMapEntry(entry)) {
      return -1;
    }
    return this.#find(entry.eStructuralFeature, entry.value);
  }

  toArray(): FeatureMapEntry[] {
    return [...this.#entries];
  }

  [Symbol.iterator](): Iterator<FeatureMapEntry> {
    return this.toArray()[Symbol.iterator]();
  }

  list<T>(feature: EStructuralFeature): EList<T> {
    this.#checkMember(feature);
    if (isText(feature)) {
      throw illegalArgument("text, comments and CDATA are read through the map's entries");
    }
    if (!feature.many) {
      throw illegalArgument(`feature '${feature.name}' is single-valued`);
    }
    return this.memberList(feature) as unknown as EList<T>;
  }

  /** The live list of a many-valued member. */
  memberList(feature: EStructuralFeature): MemberList<unknown> {
    let view = this.#views.get(feature);
    if (view === undefined) {
      view = new MemberList<unknown>(this, feature);
      this.#views.set(feature, view);
    }
    return view;
  }

  /** A member's values in order. The array is shared: do not change it. */
  memberValues(member: EStructuralFeature): readonly unknown[] {
    return this.#member(member).values;
  }

  memberCount(member: EStructuralFeature): number {
    return this.#member(member).values.length;
  }

  /** The position among a member's values of the first that is the same as a value, or -1. */
  memberIndexOf(member: EStructuralFeature, value: unknown): number {
    const cache = this.#member(member);
    if (cache.positions !== null) {
      return cache.positions.get(value) ?? -1;
    }
    return cache.values.findIndex((v) => same(member, v, value));
  }

  #member(member: EStructuralFeature): MemberCache {
    let cache = this.#members.get(member);
    if (cache === undefined) {
      cache = { values: [], mapIndices: [], positions: member.isReference ? new Map() : null };
      this.#entries.forEach((entry, index) => {
        if (entry.eStructuralFeature === member) {
          addToCache(cache as MemberCache, entry.value, index);
        }
      });
      this.#members.set(member, cache);
    }
    return cache;
  }

  /** The entries changed: every member's values are worked out again when next asked for. */
  #stale(): void {
    if (this.#members.size > 0) {
      this.#members = new Map();
    }
  }

  /** Inserts entries at a position in the map, or at its end when the position is past it. */
  #insertEntries(index: number, entries: readonly FeatureMapEntry[]): void {
    if (index >= this.#entries.length) {
      this.#entries.push(...entries);
      this.#appended(entries);
    } else {
      this.#entries.splice(index, 0, ...entries);
      this.#stale();
    }
  }

  /** Entries were appended at the end of the map, and nothing else changed. */
  #appended(entries: readonly FeatureMapEntry[]): void {
    let index = this.#entries.length - entries.length;
    for (const entry of entries) {
      const cache = this.#members.get(entry.eStructuralFeature);
      if (cache !== undefined) {
        addToCache(cache, entry.value, index);
      }
      index++;
    }
  }

  /** The value of a single-valued member: its entry's value, or the feature's default. */
  singleGet(member: EStructuralFeature): unknown {
    const index = this.#indices(member)[0];
    if (index === undefined) {
      return member.isReference ? null : member.defaultValue;
    }
    return (this.#entries[index] as FeatureMapEntry).value;
  }

  // ---------------------------------------------------------------------------------------------
  // Changes through the map

  add(entry: FeatureMapEntry): boolean {
    this.#checkWritable();
    const { eStructuralFeature: member, value } = this.#checked(entry);
    if (isText(member)) {
      this.#textInsert(member, value, this.#entries.length);
      return true;
    }
    if (!member.many) {
      return this.#singleSet(member, value, true);
    }
    return this.memberAdd(member, value, null);
  }

  addAt(index: number, entry: FeatureMapEntry): void {
    this.#checkWritable();
    this.#checkIndex(index, this.#entries.length);
    const { eStructuralFeature: member, value } = this.#checked(entry);
    if (isText(member)) {
      this.#textInsert(member, value, index);
      return;
    }
    if (!member.many) {
      if (this.#indices(member).length > 0) {
        throw illegalArgument(`the map already has a value for the single-valued feature '${member.name}'`);
      }
      this.#prepare(member, value);
      const wasSet = this.#entries.length > 0;
      this.#insertEntries(index, [new Entry(member, value)]);
      notify(this.#owner, EventType.SET, member, this.#defaultOf(member), value, NO_INDEX, false);
      notify(this.#owner, EventType.ADD, this.#feature, null, new Entry(member, value), index, wasSet);
      return;
    }
    if (member.unique && this.#find(member, value) >= 0) {
      throw illegalArgument("the feature is unique and already has the value");
    }
    const memberIndex = this.#entries.slice(0, index).filter((e) => e.eStructuralFeature === member).length;
    this.#insert(member, [value], memberIndex, index);
  }

  addAll(entries: Iterable<FeatureMapEntry>): boolean {
    this.#checkWritable();
    const added: FeatureMapEntry[] = [];
    for (const entry of entries) {
      const { eStructuralFeature: member, value } = this.#checked(entry);
      if (isText(member)) {
        // Text is never a duplicate.
      } else if (!member.many) {
        const current = this.#indices(member)[0];
        if (current !== undefined && same(member, (this.#entries[current] as FeatureMapEntry).value, value)) {
          continue;
        }
        const earlier = added.findIndex((e) => e.eStructuralFeature === member);
        if (earlier >= 0) {
          added.splice(earlier, 1);
        }
      } else if (member.unique && (this.#find(member, value) >= 0 || added.some((e) => e.eStructuralFeature === member && same(member, e.value, value)))) {
        continue;
      }
      added.push(new Entry(member, value));
    }
    if (added.length === 0) {
      return false;
    }
    if (added.length === 1) {
      return this.add(added[0] as FeatureMapEntry);
    }
    const groups = this.#grouped(added.map((entry, i) => ({ entry, mapIndex: i })));
    for (const group of groups) {
      if (!group.member.many && !isText(group.member) && this.#indices(group.member).length > 0) {
        // Not recorded on Java EMF.
        throw unsupported(`a batch cannot replace the value of the single-valued feature '${group.member.name}'`);
      }
    }
    const sizeBefore = this.#entries.length;
    const counts = new Map(groups.map((group) => [group.member, this.memberCount(group.member)]));
    for (const entry of added) {
      if (isContainment(entry.eStructuralFeature)) {
        checkNoCycle(this.#owner, entry.value as BasicEObject);
      }
    }
    this.#entries.push(...added);
    this.#appended(added);
    // As recorded (`featuremaps/group-opposites`): each member updates the other ends of its
    // values, then reports; the map reports last.
    for (const group of groups) {
      const values = group.entries.map((e) => e.value);
      if (hasInverse(group.member)) {
        for (const value of values) {
          inverseAdd(this.#owner, group.member as EReference, value as BasicEObject);
        }
      }
      if (isText(group.member)) {
        // As recorded: one notification for all the text, with the last value.
        notify(this.#owner, EventType.SET, group.member, null, values[values.length - 1], NO_INDEX, false);
      } else if (!group.member.many) {
        notify(this.#owner, EventType.SET, group.member, this.#defaultOf(group.member), values[0], NO_INDEX, false);
      } else if (values.length === 1) {
        notify(this.#owner, EventType.ADD, group.member, null, values[0], counts.get(group.member) as number, true);
      } else {
        notify(this.#owner, EventType.ADD_MANY, group.member, null, values, counts.get(group.member) as number, true);
      }
    }
    notify(this.#owner, EventType.ADD_MANY, this.#feature, null, added, sizeBefore, sizeBefore > 0);
    return true;
  }

  addAllAt(index: number, entries: Iterable<FeatureMapEntry>): boolean {
    if (index === this.#entries.length) {
      return this.addAll(entries);
    }
    // Not recorded on Java EMF.
    throw unsupported("a feature map takes a batch of entries only at its end");
  }

  set(index: number, entry: FeatureMapEntry): FeatureMapEntry {
    this.#checkWritable();
    this.#checkIndex(index, this.#entries.length - 1);
    const { eStructuralFeature: member, value } = this.#checked(entry);
    const old = this.#entries[index] as FeatureMapEntry;
    if (old.eStructuralFeature !== member) {
      // Java EMF reports this as a change of the old entry's feature to a value it cannot hold.
      throw unsupported("an entry can only be replaced by an entry of the same feature");
    }
    this.#replace(member, index, value);
    return old;
  }

  remove(entry: FeatureMapEntry): boolean {
    this.#checkWritable();
    const index = this.indexOf(entry);
    if (index < 0) {
      return false;
    }
    this.removeAt(index);
    return true;
  }

  removeAt(index: number): FeatureMapEntry {
    this.#checkWritable();
    this.#checkIndex(index, this.#entries.length - 1);
    const entry = this.#entries[index] as FeatureMapEntry;
    this.#removeOne(index, true);
    return entry;
  }

  removeAll(entries: Iterable<FeatureMapEntry>): boolean {
    this.#checkWritable();
    const indices = new Set<number>();
    for (const entry of entries) {
      const index = this.indexOf(entry);
      if (index >= 0) {
        indices.add(index);
      }
    }
    return this.#removeIndices([...indices].sort((a, b) => a - b), true);
  }

  move(newPosition: number, oldPosition: number): FeatureMapEntry {
    this.#checkWritable();
    const last = this.#entries.length - 1;
    this.#checkIndex(oldPosition, last);
    this.#checkIndex(newPosition, last);
    const entry = this.#entries[oldPosition] as FeatureMapEntry;
    const member = entry.eStructuralFeature;
    const before = (index: number): number => this.#entries.slice(0, index).filter((e) => e.eStructuralFeature === member).length;
    const oldMemberIndex = before(oldPosition);
    this.#entries.splice(oldPosition, 1);
    this.#entries.splice(newPosition, 0, entry);
    this.#stale();
    const newMemberIndex = before(newPosition);
    notify(this.#owner, EventType.MOVE, this.#feature, oldPosition, entry, newPosition, true, oldPosition === newPosition);
    // As recorded, text reports a move as a many-valued feature does.
    if ((member.many || isText(member)) && oldMemberIndex !== newMemberIndex) {
      notify(this.#owner, EventType.MOVE, member, oldMemberIndex, entry.value, newMemberIndex, true);
    }
    return entry;
  }

  clear(): void {
    this.#checkWritable();
    const size = this.#entries.length;
    if (size === 0) {
      notify(this.#owner, EventType.REMOVE_MANY, this.#feature, [], null, NO_INDEX, false);
      return;
    }
    this.#removeIndices([...this.#entries.keys()], false);
  }

  // ---------------------------------------------------------------------------------------------
  // Changes through a member

  /** Adds a value of a many-valued member: at the map's end, or at a position among the member's values. */
  memberAdd(member: EStructuralFeature, value: unknown, memberIndex: number | null): boolean {
    this.#checkWritable();
    const count = this.memberCount(member);
    if (memberIndex !== null && (!Number.isInteger(memberIndex) || memberIndex < 0 || memberIndex > count)) {
      throw indexOutOfBounds(memberIndex, count);
    }
    this.#checkValue(member, value);
    if (member.unique && this.#find(member, value) >= 0) {
      if (memberIndex === null) {
        return false;
      }
      throw illegalArgument("the list is unique and already contains the value");
    }
    this.#insert(member, [value], memberIndex ?? count, this.#mapIndexFor(member, memberIndex));
    return true;
  }

  memberAddAll(member: EStructuralFeature, values: Iterable<unknown>, memberIndex: number | null): boolean {
    this.#checkWritable();
    const count = this.memberCount(member);
    if (memberIndex !== null && (!Number.isInteger(memberIndex) || memberIndex < 0 || memberIndex > count)) {
      throw indexOutOfBounds(memberIndex, count);
    }
    const added: unknown[] = [];
    for (const value of values) {
      this.#checkValue(member, value);
      if (member.unique && (this.#find(member, value) >= 0 || added.some((v) => same(member, v, value)))) {
        continue;
      }
      added.push(value);
    }
    if (added.length === 0) {
      return false;
    }
    this.#insert(member, added, memberIndex ?? count, this.#mapIndexFor(member, memberIndex));
    return true;
  }

  memberSet(member: EStructuralFeature, memberIndex: number, value: unknown): unknown {
    this.#checkWritable();
    const indices = this.#indices(member);
    if (!Number.isInteger(memberIndex) || memberIndex < 0 || memberIndex >= indices.length) {
      throw indexOutOfBounds(memberIndex, indices.length);
    }
    this.#checkValue(member, value);
    const index = indices[memberIndex] as number;
    const old = (this.#entries[index] as FeatureMapEntry).value;
    if (member.unique) {
      const existing = this.#find(member, value);
      if (existing >= 0 && existing !== index) {
        throw illegalArgument("the list is unique and already contains the value");
      }
    }
    this.#replace(member, index, value);
    return old;
  }

  memberRemoveAt(member: EStructuralFeature, memberIndex: number): unknown {
    this.#checkWritable();
    const indices = this.#indices(member);
    if (!Number.isInteger(memberIndex) || memberIndex < 0 || memberIndex >= indices.length) {
      throw indexOutOfBounds(memberIndex, indices.length);
    }
    const index = indices[memberIndex] as number;
    const value = (this.#entries[index] as FeatureMapEntry).value;
    this.#removeOne(index, true);
    return value;
  }

  memberRemoveAll(member: EStructuralFeature, values: Iterable<unknown>): boolean {
    this.#checkWritable();
    const targets = [...values];
    const indices = this.#indices(member).filter((index) =>
      targets.some((target) => same(member, (this.#entries[index] as FeatureMapEntry).value, target)),
    );
    return this.#removeIndices(indices, true);
  }

  memberClear(member: EStructuralFeature): void {
    this.#checkWritable();
    const indices = this.#indices(member);
    if (indices.length === 0) {
      notify(this.#owner, EventType.REMOVE_MANY, member, [], null, NO_INDEX, false);
      return;
    }
    this.#removeIndices(indices, true);
  }

  memberMove(member: EStructuralFeature, newPosition: number, oldPosition: number): unknown {
    this.#checkWritable();
    const indices = this.#indices(member);
    for (const position of [oldPosition, newPosition]) {
      if (!Number.isInteger(position) || position < 0 || position >= indices.length) {
        throw indexOutOfBounds(position, indices.length);
      }
    }
    const from = indices[oldPosition] as number;
    const to = indices[newPosition] as number;
    const [entry] = this.#entries.splice(from, 1) as [FeatureMapEntry];
    this.#entries.splice(to, 0, entry);
    this.#stale();
    notify(this.#owner, EventType.MOVE, this.#feature, from, entry, to, true, from === to);
    notify(this.#owner, EventType.MOVE, member, oldPosition, entry.value, newPosition, true, oldPosition === newPosition);
    return entry.value;
  }

  /** Sets a single-valued member; null takes its entry out of the map. */
  singleSet(member: EStructuralFeature, value: unknown): void {
    this.#checkWritable();
    if (value !== null) {
      this.#checkValue(member, value);
    }
    this.#singleSet(member, value, false);
  }

  /** Unsets a single-valued member. As recorded, unsetting one that has no entry still notifies. */
  singleUnset(member: EStructuralFeature): void {
    this.#checkWritable();
    const index = this.#indices(member)[0];
    if (index === undefined) {
      const none = this.#defaultOf(member);
      notify(this.#owner, EventType.SET, member, none, none, NO_INDEX, false);
      return;
    }
    this.#removeOne(index, true);
  }

  // ---------------------------------------------------------------------------------------------
  // The other end of a reference, and readers. No inverse updates.

  /** Appends an entry when the other end of a reference gained this object. */
  basicAdd(entry: FeatureMapEntry): void {
    this.memberBasicAdd(entry.eStructuralFeature, entry.value);
  }

  basicRemove(entry: FeatureMapEntry): void {
    this.memberBasicRemove(entry.eStructuralFeature, entry.value);
  }

  basicResolve(index: number, target: FeatureMapEntry): void {
    const old = this.#entries[index] as FeatureMapEntry;
    this.#entries[index] = new Entry(target.eStructuralFeature, target.value);
    this.#stale();
    notify(this.#owner, EventType.RESOLVE, this.#feature, old, this.#entries[index], index, false, true);
  }

  /**
   * Appends `value` when the other end of a reference gained this object. As recorded
   * (`featuremaps/group-opposites`), the map notifies before the member, and a single-valued member
   * that already has a value gets a second entry rather than a replacement: the member still reads
   * the first, and its notification reports the default as the old value.
   */
  memberBasicAdd(member: EStructuralFeature, value: unknown): void {
    if (member.many && member.unique && this.#find(member, value) >= 0) {
      return;
    }
    const entry = new Entry(member, value);
    const size = this.#entries.length;
    const count = this.memberCount(member);
    this.#entries.push(entry);
    this.#appended([entry]);
    notify(this.#owner, EventType.ADD, this.#feature, null, entry, size, size > 0);
    if (member.many) {
      notify(this.#owner, EventType.ADD, member, null, value, count, count > 0);
    } else {
      notify(this.#owner, EventType.SET, member, this.#defaultOf(member), value, NO_INDEX, false);
    }
  }

  memberBasicRemove(member: EStructuralFeature, value: unknown): void {
    const index = this.#find(member, value);
    if (index >= 0) {
      this.#removeOne(index, false);
    }
  }

  /**
   * Replaces a proxy with its target. As recorded, both notifications carry the same position:
   * for a many-valued member the position among its values (`xmi/load-groups`), for a
   * single-valued one the entry's position in the map (`xmi/load-mixed`).
   */
  memberBasicResolve(member: EStructuralFeature, memberIndex: number, target: unknown): void {
    const index = this.#indices(member)[memberIndex] as number;
    const old = this.#entries[index] as FeatureMapEntry;
    const entry = new Entry(member, target);
    this.#entries[index] = entry;
    this.#stale();
    const position = member.many ? memberIndex : index;
    notify(this.#owner, EventType.RESOLVE, member, old.value, target, position, false, true);
    notify(this.#owner, EventType.RESOLVE, this.#feature, old, entry, position, false, true);
  }

  /**
   * Appends a value the way Java EMF does while it reads a document: no uniqueness check, and a
   * second value of a single-valued member replaces the first in place. Internal; for readers.
   */
  loadAppend(member: EStructuralFeature, value: unknown): void {
    this.#checkWritable();
    this.#checkMember(member);
    this.#checkValue(member, value);
    if (!member.many) {
      this.#singleSet(member, value, false);
      return;
    }
    this.#insert(member, [value], this.memberCount(member), this.#entries.length);
  }

  // ---------------------------------------------------------------------------------------------

  #indices(member: EStructuralFeature): number[] {
    const indices: number[] = [];
    this.#entries.forEach((entry, i) => {
      if (entry.eStructuralFeature === member) {
        indices.push(i);
      }
    });
    return indices;
  }

  #find(member: EStructuralFeature, value: unknown): number {
    const position = this.memberIndexOf(member, value);
    return position < 0 ? -1 : (this.#member(member).mapIndices[position] as number);
  }

  #defaultOf(member: EStructuralFeature): unknown {
    return member.isReference ? null : member.defaultValue;
  }

  /**
   * Where in the map a new value of a member goes, as recorded: at the end when no position is
   * given; before the member's value now at that position; after its last value when the
   * position is the member's size.
   */
  #mapIndexFor(member: EStructuralFeature, memberIndex: number | null): number {
    if (memberIndex === null) {
      return this.#entries.length;
    }
    const indices = this.#indices(member);
    if (memberIndex < indices.length) {
      return indices[memberIndex] as number;
    }
    return indices.length === 0 ? this.#entries.length : (indices[indices.length - 1] as number) + 1;
  }

  /** Containment and the other end of the reference, before a value joins the map. */
  #prepare(member: EStructuralFeature, value: unknown): void {
    if (isContainment(member)) {
      checkNoCycle(this.#owner, value as BasicEObject);
    }
    if (hasInverse(member)) {
      inverseAdd(this.#owner, member as EReference, value as BasicEObject);
    }
  }

  /**
   * Inserts values of one many-valued member in a row. A contained value that was elsewhere in
   * this map leaves it first; as recorded, the map still reports the position worked out before.
   */
  #insert(member: EStructuralFeature, values: unknown[], memberIndex: number, mapIndex: number): void {
    const wasSet = this.#entries.length > 0;
    if (isContainment(member)) {
      for (const value of values) {
        checkNoCycle(this.#owner, value as BasicEObject);
      }
    }
    if (hasInverse(member)) {
      for (const value of values) {
        inverseAdd(this.#owner, member as EReference, value as BasicEObject);
      }
    }
    const entries = values.map((value) => new Entry(member, value));
    this.#insertEntries(mapIndex, entries);
    if (values.length === 1) {
      notify(this.#owner, EventType.ADD, member, null, values[0], memberIndex, true);
      notify(this.#owner, EventType.ADD, this.#feature, null, entries[0], mapIndex, wasSet);
    } else {
      notify(this.#owner, EventType.ADD_MANY, member, null, values, memberIndex, true);
      notify(this.#owner, EventType.ADD_MANY, this.#feature, null, entries, mapIndex, wasSet);
    }
  }

  /** Inserts text, a comment or CDATA. As recorded, each is reported as a `SET` from null. */
  #textInsert(member: EStructuralFeature, value: unknown, index: number): void {
    const wasSet = this.#entries.length > 0;
    const entry = new Entry(member, value);
    this.#insertEntries(index, [entry]);
    notify(this.#owner, EventType.SET, member, null, value, NO_INDEX, false);
    notify(this.#owner, EventType.ADD, this.#feature, null, entry, index, wasSet);
  }

  /** Replaces the value of the entry at `index` with another value of the same feature. */
  #replace(member: EStructuralFeature, index: number, value: unknown): void {
    const old = this.#entries[index] as FeatureMapEntry;
    const memberIndex = isMany(member) ? this.#indices(member).indexOf(index) : NO_INDEX;
    const entry = new Entry(member, value);
    const touch = same(member, old.value, value);
    if (!touch && hasInverse(member)) {
      if (isContainment(member)) {
        checkNoCycle(this.#owner, value as BasicEObject);
      }
      inverseRemove(this.#owner, member as EReference, old.value as BasicEObject);
      inverseAdd(this.#owner, member as EReference, value as BasicEObject);
    }
    // The new value may have left this map on the way, which moves the old entry.
    const at = this.#entries.indexOf(old);
    this.#entries[at] = entry;
    this.#stale();
    notify(this.#owner, EventType.SET, member, old.value, value, memberIndex, true, touch);
    notify(this.#owner, EventType.SET, this.#feature, old, entry, index, true, touch);
  }

  /** Returns whether the map changed; through `add`, an entry the map already has changes nothing. */
  #singleSet(member: EStructuralFeature, value: unknown, viaAdd: boolean): boolean {
    const index = this.#indices(member)[0];
    if (value === null) {
      if (index === undefined) {
        return false;
      }
      this.#removeOne(index, true);
      return true;
    }
    if (index === undefined) {
      const size = this.#entries.length;
      this.#prepare(member, value);
      const entry = new Entry(member, value);
      this.#entries.push(entry);
      this.#appended([entry]);
      notify(this.#owner, EventType.SET, member, this.#defaultOf(member), value, NO_INDEX, false);
      notify(this.#owner, EventType.ADD, this.#feature, null, entry, size, size > 0);
      return true;
    }
    if (viaAdd && same(member, (this.#entries[index] as FeatureMapEntry).value, value)) {
      return false;
    }
    this.#replace(member, index, value);
    return true;
  }

  /** Removes one entry: the member reports it first (`SET` to null for a single-valued one), then the map. */
  #removeOne(index: number, inverse: boolean): void {
    const entry = this.#entries[index] as FeatureMapEntry;
    const member = entry.eStructuralFeature;
    const memberIndex = this.#indices(member).indexOf(index);
    this.#entries.splice(index, 1);
    this.#stale();
    // As recorded (`featuremaps/group-opposites`): the member, then the other end, then the map.
    if (isMany(member)) {
      notify(this.#owner, EventType.REMOVE, member, entry.value, null, memberIndex, true);
    } else {
      notify(this.#owner, EventType.SET, member, entry.value, this.#defaultOf(member), NO_INDEX, true);
    }
    if (inverse && hasInverse(member)) {
      inverseRemove(this.#owner, member as EReference, entry.value as BasicEObject);
    }
    notify(this.#owner, EventType.REMOVE, this.#feature, entry, null, index, true);
  }

  #grouped(
    items: readonly { entry: FeatureMapEntry; mapIndex: number }[],
  ): { member: EStructuralFeature; entries: FeatureMapEntry[]; mapIndices: number[] }[] {
    const groups: { member: EStructuralFeature; entries: FeatureMapEntry[]; mapIndices: number[] }[] = [];
    for (const { entry, mapIndex } of items) {
      // Text, comments and CDATA are one group, under the feature of the first of them.
      const text = isText(entry.eStructuralFeature);
      let group = groups.find((g) => g.member === entry.eStructuralFeature || (text && isText(g.member)));
      if (group === undefined) {
        group = { member: entry.eStructuralFeature, entries: [], mapIndices: [] };
        groups.push(group);
      }
      group.entries.push(entry);
      group.mapIndices.push(mapIndex);
    }
    return groups;
  }

  /**
   * Removes the entries at the given ascending indices. Each member reports its own values, in
   * the order the members first appear; then the other ends of references are updated; then the
   * map reports once, with the indices unless it
   * was cleared.
   */
  #removeIndices(indices: number[], reportIndices: boolean): boolean {
    if (indices.length === 0) {
      return false;
    }
    if (indices.length === 1) {
      this.#removeOne(indices[0] as number, true);
      return true;
    }
    const removed = indices.map((index) => ({ entry: this.#entries[index] as FeatureMapEntry, mapIndex: index }));
    const groups = this.#grouped(removed).map((group) => {
      const all = this.#indices(group.member);
      return { ...group, memberIndices: group.mapIndices.map((index) => all.indexOf(index)) };
    });
    for (let k = indices.length - 1; k >= 0; k--) {
      this.#entries.splice(indices[k] as number, 1);
      this.#stale();
    }
    for (const group of groups) {
      const values = group.entries.map((e) => e.value);
      const first = group.memberIndices[0] as number;
      if (!isMany(group.member)) {
        notify(this.#owner, EventType.SET, group.member, values[0], this.#defaultOf(group.member), NO_INDEX, true);
      } else if (values.length === 1) {
        notify(this.#owner, EventType.REMOVE, group.member, values[0], null, first, true);
      } else {
        notify(this.#owner, EventType.REMOVE_MANY, group.member, values, group.memberIndices, first, true);
      }
    }
    // As recorded (`featuremaps/group-opposites`): the members, then the other ends, then the map.
    for (const { entry } of removed) {
      if (hasInverse(entry.eStructuralFeature)) {
        inverseRemove(this.#owner, entry.eStructuralFeature as EReference, entry.value as BasicEObject);
      }
    }
    notify(
      this.#owner,
      EventType.REMOVE_MANY,
      this.#feature,
      removed.map((r) => r.entry),
      reportIndices ? indices : null,
      reportIndices ? (indices[0] as number) : NO_INDEX,
      true,
    );
    return true;
  }

  #checked(entry: FeatureMapEntry): FeatureMapEntry {
    if (!isFeatureMapEntry(entry)) {
      throw wrongType(`feature '${this.#feature.name}' takes feature map entries`);
    }
    this.#checkMember(entry.eStructuralFeature);
    if (isText(entry.eStructuralFeature)) {
      if (typeof entry.value !== "string") {
        throw wrongType(`feature '${entry.eStructuralFeature.name}' takes a string`);
      }
      return entry;
    }
    if (entry.value !== null || entry.eStructuralFeature.many) {
      this.#checkValue(entry.eStructuralFeature, entry.value);
    }
    return entry;
  }

  #checkMember(feature: EStructuralFeature): void {
    if (isText(feature)) {
      if (this.#owner.eClass().eMixedFeature !== this.#feature) {
        throw illegalArgument(`the feature map '${this.#feature.name}' does not hold mixed content`);
      }
      return;
    }
    if (this.#owner.eClass().eGroupOf(feature) !== this.#feature) {
      throw illegalArgument(`feature '${feature.name}' does not belong to the feature map '${this.#feature.name}'`);
    }
  }

  #checkValue(member: EStructuralFeature, value: unknown): void {
    if (!member.isReference) {
      return;
    }
    if (!(value instanceof BasicEObject)) {
      throw wrongType(`feature '${member.name}' takes model objects`);
    }
    const type = (member as EReference).eReferenceType;
    if (type !== null && !type.isInstance(value)) {
      throw wrongType(`a ${value.eClass().name} is not a ${type.name}`);
    }
  }

  #checkIndex(index: number, max: number): void {
    if (!Number.isInteger(index) || index < 0 || index > max) {
      throw indexOutOfBounds(index, this.#entries.length);
    }
  }

  #checkWritable(): void {
    if (internalIsFrozen(this.#owner)) {
      throw unsupported("the object is frozen: it belongs to a registered package or a read-only resource");
    }
  }
}

/** The values a feature map holds for one many-valued feature, as that feature's list. Internal. */
export class MemberList<T> implements InternalList<T> {
  readonly #map: FeatureMapImpl;
  readonly #member: EStructuralFeature;

  constructor(map: FeatureMapImpl, member: EStructuralFeature) {
    this.#map = map;
    this.#member = member;
  }

  get size(): number {
    return this.#map.memberCount(this.#member);
  }

  get(index: number): T {
    const values = this.#map.memberValues(this.#member);
    if (!Number.isInteger(index) || index < 0 || index >= values.length) {
      throw indexOutOfBounds(index, values.length);
    }
    return values[index] as T;
  }

  contains(value: T): boolean {
    return this.indexOf(value) >= 0;
  }

  indexOf(value: T): number {
    return this.#map.memberIndexOf(this.#member, value);
  }

  toArray(): T[] {
    return [...this.#map.memberValues(this.#member)] as T[];
  }

  [Symbol.iterator](): Iterator<T> {
    return this.toArray()[Symbol.iterator]();
  }

  add(value: T): boolean {
    return this.#map.memberAdd(this.#member, storedValue(this.#member, value), null);
  }

  addAt(index: number, value: T): void {
    this.#map.memberAdd(this.#member, storedValue(this.#member, value), index);
  }

  addAll(values: Iterable<T>): boolean {
    return this.#map.memberAddAll(this.#member, [...values].map((value) => storedValue(this.#member, value)), null);
  }

  addAllAt(index: number, values: Iterable<T>): boolean {
    return this.#map.memberAddAll(this.#member, [...values].map((value) => storedValue(this.#member, value)), index);
  }

  set(index: number, value: T): T {
    return this.#map.memberSet(this.#member, index, storedValue(this.#member, value)) as T;
  }

  remove(value: T): boolean {
    const index = this.indexOf(value);
    if (index < 0) {
      return false;
    }
    this.#map.memberRemoveAt(this.#member, index);
    return true;
  }

  removeAt(index: number): T {
    return this.#map.memberRemoveAt(this.#member, index) as T;
  }

  removeAll(values: Iterable<T>): boolean {
    return this.#map.memberRemoveAll(this.#member, values);
  }

  move(newPosition: number, oldPosition: number): T {
    return this.#map.memberMove(this.#member, newPosition, oldPosition) as T;
  }

  clear(): void {
    this.#map.memberClear(this.#member);
  }

  basicAdd(value: T): void {
    this.#map.memberBasicAdd(this.#member, value);
  }

  basicRemove(value: T): void {
    this.#map.memberBasicRemove(this.#member, value);
  }

  basicResolve(index: number, target: T): void {
    this.#map.memberBasicResolve(this.#member, index, target);
  }

  /** Appends as a reader does; see {@link FeatureMapImpl.loadAppend}. */
  loadAppend(value: T): void {
    this.#map.loadAppend(this.#member, value);
  }
}

