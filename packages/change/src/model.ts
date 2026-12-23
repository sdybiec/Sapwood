import {
  Resource,
  SapwoodError,
  isFeatureMapEntry,
  type EAttribute,
  type EDataType,
  type EFactory,
  type EList,
  type EObject,
  type EReference,
  type EStructuralFeature,
} from "@emf-sapwood/core";
import { equalize, equalizeMap, type EditableList, type ListEdit } from "./list-diff.js";

/** The kinds of list change, named as Java EMF's `ChangeKind` literals. */
export type ChangeKind = "ADD" | "REMOVE" | "MOVE";

/** One edit to a list: add `values` at `index`, remove at `index`, or move `index` to `moveToIndex`. */
export class ListChange {
  constructor(
    readonly kind: ChangeKind,
    readonly index: number,
    readonly moveToIndex: number = 0,
    readonly values: readonly unknown[] = [],
  ) {}

  /** @internal */
  static of(edit: ListEdit<unknown>): ListChange {
    return new ListChange(
      edit.kind,
      edit.index,
      edit.kind === "MOVE" ? edit.moveToIndex : 0,
      edit.kind === "ADD" ? edit.values : [],
    );
  }

  /** Makes the edit on a list. */
  apply(list: EList<unknown>): void {
    switch (this.kind) {
      case "ADD":
        if (this.values.length === 1) {
          list.addAt(this.index, this.values[0]);
        } else {
          list.addAllAt(this.index, this.values);
        }
        break;
      case "REMOVE":
        list.removeAt(this.index);
        break;
      case "MOVE":
        list.move(this.moveToIndex, this.index);
        break;
    }
  }
}

/** The list that `changes` make of `list`. */
export function played(list: readonly unknown[], changes: readonly ListChange[]): unknown[] {
  const working = [...list];
  for (const change of changes) {
    if (change.kind === "ADD") {
      working.splice(change.index, 0, ...change.values);
    } else if (change.kind === "REMOVE") {
      working.splice(change.index, 1);
    } else {
      working.splice(change.moveToIndex, 0, ...working.splice(change.index, 1));
    }
  }
  return working;
}

/** The edits that take back `changes`, given the list they are about to be made on. */
function reversed(changes: readonly ListChange[], list: readonly unknown[]): ListChange[] {
  const working = [...list];
  const out: ListChange[] = [];
  for (const change of changes) {
    switch (change.kind) {
      case "ADD":
        working.splice(change.index, 0, ...change.values);
        for (let n = 0; n < change.values.length; n++) {
          out.unshift(new ListChange("REMOVE", change.index));
        }
        break;
      case "REMOVE":
        out.unshift(new ListChange("ADD", change.index, 0, working.splice(change.index, 1)));
        break;
      case "MOVE":
        working.splice(change.moveToIndex, 0, ...working.splice(change.index, 1));
        out.unshift(new ListChange("MOVE", change.moveToIndex, change.index));
        break;
    }
  }
  return out;
}

/** Whether a feature is a reference that changes together with another: containment, or one with an opposite. */
/** A list of references that can't be changed reflectively, kept in step by its opposite. */
function byOpposite(feature: EStructuralFeature): boolean {
  return feature.isReference && feature.many && !feature.changeable && (feature as EReference).eOpposite !== null;
}

function linked(feature: EStructuralFeature): boolean {
  return feature.isReference && ((feature as EReference).containment || (feature as EReference).eOpposite !== null);
}

/**
 * The state one feature of one object goes back to: whether it was set, and its value. For a
 * many-valued feature `value` is the whole list and `listChanges` are the edits that lead to it
 * from the list as it was when the change was described. A description that was read from a
 * document has no `value` for a many-valued feature: the list changes alone say where it leads.
 */
export class FeatureChange {
  #value: unknown;
  #later: (() => unknown) | null;

  /** `later` gives the value when it is asked for, for a list that only its changes describe. */
  constructor(
    readonly feature: EStructuralFeature,
    readonly set: boolean,
    value: unknown,
    readonly listChanges: readonly ListChange[] = [],
    later: (() => unknown) | null = null,
  ) {
    this.#value = value;
    this.#later = later;
  }

  get value(): unknown {
    return this.#later === null ? this.#value : this.#later();
  }

  /**
   * Fixes a value that only list changes describe, from the list as it is now. Done for every
   * change before the first is applied, because applying one can change another's list.
   * @internal
   */
  settle(): void {
    if (this.#later !== null) {
      this.#value = this.#later();
      this.#later = null;
    }
  }

  get featureName(): string {
    return this.feature.name as string;
  }

  /** The value of a single-valued attribute as a literal; null for anything else. */
  get dataValue(): string | null {
    if (this.feature.isReference || this.feature.many || this.value == null) {
      return null;
    }
    const [type, factory] = conversion(this.feature);
    return factory.convertToString(type, this.value);
  }

  /** The value of a single-valued reference; null for anything else. */
  get referenceValue(): EObject | null {
    return this.feature.isReference && !this.feature.many ? (this.value as EObject | null) : null;
  }

  /** The change that takes this one back, read off the object before this one is applied. */
  reverse(object: EObject): FeatureChange {
    if (byOpposite(this.feature)) {
      // Not applied (see apply): the change that takes it back keeps whether it was set. As
      // recorded, a set one reverses its list changes and gives the list as its opposite leaves
      // it; one that isn't gives the list as it is now.
      const list = object.eGet(this.feature) as EList<unknown>;
      const now = list.toArray();
      return this.set
        ? new FeatureChange(this.feature, true, undefined, reversed(this.listChanges, now), () => list.toArray())
        : new FeatureChange(this.feature, false, now);
    }
    const set = object.eIsSet(this.feature);
    if (!this.feature.many) {
      return new FeatureChange(this.feature, set, object.eGet(this.feature));
    }
    const now = (object.eGet(this.feature) as EList<unknown>).toArray();
    const changes = !set
      ? []
      : !this.set
        ? now.length > 0
          ? [new ListChange("ADD", 0, 0, now)]
          : []
        : reversed(this.listChanges, now);
    return new FeatureChange(this.feature, set, now, changes);
  }

  /** Puts the feature of `object` back to this state. */
  apply(object: EObject): void {
    const feature = this.feature;
    if (feature.isReference && (feature as EReference).container) {
      // A container reference is put back by the change to the list or reference that contains
      // the object, as recorded: changing it here would notify in another order.
      return;
    }
    if (byOpposite(feature)) {
      // A list that can't be changed is put back by the change to its opposite, as recorded:
      // Java EMF leaves it alone, which also keeps the order its notifications come in.
      return;
    }
    if (!this.set) {
      object.eUnset(feature);
    } else if (!feature.many) {
      object.eSet(feature, this.value);
    } else {
      const list = object.eGet(feature) as EList<unknown>;
      const to = this.value as readonly unknown[];
      if (isFeatureMapEntry(to[0]) || (list.size > 0 && isFeatureMapEntry(list.get(0)))) {
        // The features for text belong to no class, and a map takes any number of their entries.
        equalizeMap(list, to, (member) => !member.many && object.eClass().getFeatureID(member) >= 0);
      } else if (linked(feature)) {
        // Earlier changes may already have moved objects in or out through an opposite.
        equalize(list as EditableList<unknown>, this.value as readonly unknown[]);
      } else {
        for (const change of this.listChanges) {
          change.apply(list);
        }
      }
    }
  }
}

/** The contents a resource goes back to. */
export class ResourceChange {
  #value: readonly EObject[] | null;

  /** Without a `value`, the contents are what the list changes make of the resource's. */
  constructor(
    readonly resource: Resource,
    value: readonly EObject[] | null,
    readonly listChanges: readonly ListChange[] = [],
  ) {
    this.#value = value;
  }

  get value(): readonly EObject[] {
    return this.#value ?? (played(this.resource.contents.toArray(), this.listChanges) as EObject[]);
  }

  get resourceURI(): string {
    return this.resource.uri.toString();
  }

  /** @internal */
  settle(): void {
    this.#value = this.value;
  }

  reverse(): ResourceChange {
    const now = this.resource.contents.toArray();
    return new ResourceChange(this.resource, now, reversed(this.listChanges, now));
  }

  apply(): void {
    equalize(this.resource.contents as EditableList<EObject>, this.value);
  }
}

/**
 * What it takes to bring a model back to an earlier state: for each changed object the features
 * to put back, the objects to take out of the model and those to put back in, and the contents
 * of changed resources. Shaped like Java EMF's `ChangeDescription`.
 */
export class ChangeDescription {
  /** The changes per object, in the order the objects first changed. */
  objectChanges = new Map<EObject, FeatureChange[]>();
  /** Objects that left the model and that applying this description brings back. */
  objectsToAttach: EObject[] = [];
  /** Objects that joined the model and that applying this description takes out. */
  objectsToDetach: EObject[] = [];
  resourceChanges: ResourceChange[] = [];

  /** Whether applying this description would change nothing. */
  get isEmpty(): boolean {
    return this.objectChanges.size === 0 && this.resourceChanges.length === 0 && this.objectsToAttach.length === 0 && this.objectsToDetach.length === 0;
  }

  /** Puts the model back, and leaves this description empty. */
  apply(): void {
    this.#apply();
    this.objectChanges = new Map();
    this.objectsToAttach = [];
    this.objectsToDetach = [];
    this.resourceChanges = [];
  }

  /** Puts the model back, and turns this description into the one that redoes the changes. */
  applyAndReverse(): void {
    const objectChanges = new Map<EObject, FeatureChange[]>();
    for (const [object, changes] of this.objectChanges) {
      objectChanges.set(
        object,
        changes.map((change) => change.reverse(object)),
      );
    }
    const resourceChanges = this.resourceChanges.map((change) => change.reverse());
    this.#apply();
    this.objectChanges = objectChanges;
    this.resourceChanges = resourceChanges;
    [this.objectsToAttach, this.objectsToDetach] = [this.objectsToDetach, this.objectsToAttach];
  }

  #apply(): void {
    for (const changes of this.objectChanges.values()) {
      changes.forEach((change) => change.settle());
    }
    this.resourceChanges.forEach((change) => change.settle());
    for (const [object, changes] of this.objectChanges) {
      for (const change of changes) {
        change.apply(object);
      }
    }
    for (const change of this.resourceChanges) {
      change.apply();
    }
  }
}

/**
 * An attribute's data type and the factory that converts its values. A type that is still a proxy
 * after looking for it without loading cannot convert anything: rather than write or read the
 * value as missing, this fails. Internal.
 */
export function conversion(feature: EStructuralFeature): [EDataType, EFactory] {
  const type = (feature as EAttribute).eAttributeType;
  const factory = type?.ePackage?.eGet("eFactoryInstance") as EFactory | null | undefined;
  if (type == null || factory == null) {
    const proxy = feature.eType?.eProxyURI() ?? null;
    throw new SapwoodError(
      "IllegalState",
      proxy === null
        ? `the type of '${feature.name ?? ""}' has no factory`
        : `the type of '${feature.name ?? ""}' is an unresolved proxy (${proxy.toString()}): resolve the metamodel first`,
    );
  }
  return [type, factory];
}
