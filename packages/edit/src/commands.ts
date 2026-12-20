import {
  EReference,
  type EClassifier,
  type EList,
  type EObject,
  type EStructuralFeature,
} from "@emf-sapwood/core";
import { RecordingCommand } from "./command.js";
import type { EditingDomain } from "./domain.js";

/** Given as a `SetCommand`'s value, unsets the feature instead. */
export const UNSET_VALUE: unique symbol = Symbol("UNSET_VALUE");

/** For a command's index: none given, so at the end of the list. */
export const NO_INDEX = -1;

function list(owner: EObject, feature: EStructuralFeature): EList<unknown> {
  return owner.eGet(feature) as EList<unknown>;
}

function belongs(owner: EObject, feature: EStructuralFeature): boolean {
  return owner.eClass().eAllStructuralFeatures.includes(feature);
}

function fits(feature: EStructuralFeature, value: unknown): boolean {
  if (value === null || value === undefined) {
    return !feature.many;
  }
  const type = feature.eType as EClassifier | null;
  return type === null || type.isInstance(value);
}

// Whether a containment reference may take this value: never the owner itself or one of its containers.
function noCycle(owner: EObject, feature: EStructuralFeature, value: unknown): boolean {
  if (!(feature instanceof EReference) || !feature.containment) {
    return true;
  }
  for (let container: EObject | null = owner; container !== null; container = container.eContainer()) {
    if (container === value) {
      return false;
    }
  }
  return true;
}

/**
 * Sets a single-valued reference that has an opposite, in the steps Java EMF.Edit takes, as
 * recorded: an old object whose opposite is a list lets go of the owner first; a new object whose
 * opposite is single-valued lets go of what it holds first; then the reference is set.
 */
function setWithOpposite(owner: EObject, feature: EReference, opposite: EReference, value: unknown): void {
  const old = owner.eGet(feature) as EObject | null;
  if (old !== null && old !== value && opposite.many) {
    list(old, opposite).remove(owner);
  }
  if (value !== null && !opposite.many) {
    const held = (value as EObject).eGet(opposite);
    if (held !== null && held !== owner) {
      (value as EObject).eSet(opposite, null);
    }
  }
  owner.eSet(feature, value);
}

/** The checks every feature command makes: the feature is the owner's, it can change, and the owner may. */
export abstract class FeatureCommand extends RecordingCommand {
  readonly domain: EditingDomain | null;
  readonly owner: EObject;
  readonly feature: EStructuralFeature;

  constructor(domain: EditingDomain | null, owner: EObject, feature: EStructuralFeature, label: string) {
    super(domain, label);
    this.domain = domain;
    this.owner = owner;
    this.feature = feature;
  }

  protected editable(): boolean {
    return (
      belongs(this.owner, this.feature) &&
      this.feature.changeable &&
      (this.domain === null || !this.domain.isReadOnlyObject(this.owner))
    );
  }

  /** The values the command names, besides the owner. */
  protected abstract named(): readonly unknown[];

  // Recorded on: the owner, and the objects the command names, wherever they are.
  protected override objectsToRecord(): Iterable<EObject> {
    return [this.owner, ...this.named().filter(isEObject)];
  }
}

function isEObject(value: unknown): value is EObject {
  return typeof value === "object" && value !== null && "eClass" in value;
}

/**
 * Sets a feature, as Java EMF's `SetCommand`: a single value, every value of a many-valued
 * feature, or with an index one value of a list. `UNSET_VALUE` unsets the feature.
 */
export class SetCommand extends FeatureCommand {
  readonly value: unknown;
  readonly index: number;

  constructor(
    domain: EditingDomain | null,
    owner: EObject,
    feature: EStructuralFeature,
    value: unknown,
    index: number = NO_INDEX,
  ) {
    super(domain, owner, feature, "Set");
    this.value = value;
    this.index = index;
  }

  protected prepare(): boolean {
    if (!this.editable()) {
      return false;
    }
    if (this.value === UNSET_VALUE) {
      return true;
    }
    if (this.index !== NO_INDEX) {
      return (
        this.feature.many &&
        this.index >= 0 &&
        this.index < list(this.owner, this.feature).size &&
        fits(this.feature, this.value)
      );
    }
    if (this.feature.many) {
      const values = this.value as Iterable<unknown> | null;
      return (
        values !== null &&
        typeof values === "object" &&
        Symbol.iterator in values &&
        [...values].every((each) => fits(this.feature, each) && noCycle(this.owner, this.feature, each))
      );
    }
    return (this.value === null || fits(this.feature, this.value)) && noCycle(this.owner, this.feature, this.value);
  }

  protected doExecute(): void {
    if (this.value === UNSET_VALUE) {
      const opposite = this.feature instanceof EReference ? this.feature.eOpposite : null;
      if (opposite !== null && opposite.many && !this.feature.many) {
        // As recorded: an old object whose opposite is a list lets go of the owner first.
        const old = this.owner.eGet(this.feature) as EObject | null;
        if (old !== null) {
          list(old, opposite).remove(this.owner);
        }
      }
      this.owner.eUnset(this.feature);
    } else if (this.index !== NO_INDEX) {
      list(this.owner, this.feature).set(this.index, this.value);
    } else {
      const opposite = this.feature instanceof EReference ? this.feature.eOpposite : null;
      if (opposite === null) {
        this.owner.eSet(this.feature, this.value);
      } else if (!this.feature.many) {
        setWithOpposite(this.owner, this.feature as EReference, opposite, this.value);
      } else {
        // The steps Java EMF.Edit takes before the list is set, as recorded. With a many-valued
        // opposite, every value the list holds now lets go of the owner. With a single-valued
        // one, every new value lets go of what it holds, and its opposite is then set to null.
        const current = list(this.owner, this.feature);
        if (opposite.many) {
          for (const old of current.toArray() as EObject[]) {
            list(old, opposite).remove(this.owner);
          }
        } else {
          for (const value of this.value as Iterable<EObject>) {
            if (!current.contains(value)) {
              if (value.eGet(opposite) !== null) {
                setWithOpposite(value, opposite, this.feature as EReference, null);
              }
              value.eSet(opposite, null);
            }
          }
        }
        this.owner.eSet(this.feature, this.value);
      }
    }
  }

  protected named(): readonly unknown[] {
    if (this.value === UNSET_VALUE) {
      return [];
    }
    return this.feature.many && this.index === NO_INDEX ? [...(this.value as Iterable<unknown>)] : [this.value];
  }

  override get result(): readonly unknown[] {
    return [this.owner];
  }
}

/** Adds values to a list, at an index or at the end, as Java EMF's `AddCommand`. */
export class AddCommand extends FeatureCommand {
  readonly values: readonly unknown[];
  readonly index: number;

  constructor(
    domain: EditingDomain | null,
    owner: EObject,
    feature: EStructuralFeature,
    values: Iterable<unknown>,
    index: number = NO_INDEX,
  ) {
    super(domain, owner, feature, "Add");
    this.values = [...values];
    this.index = index;
  }

  protected prepare(): boolean {
    if (!this.editable() || !this.feature.many || this.values.length === 0) {
      return false;
    }
    const target = list(this.owner, this.feature);
    if (this.index !== NO_INDEX && (this.index < 0 || this.index > target.size)) {
      return false;
    }
    const seen = new Set<unknown>();
    for (const value of this.values) {
      if (!fits(this.feature, value) || !noCycle(this.owner, this.feature, value)) {
        return false;
      }
      if (this.feature.unique && (target.contains(value) || seen.has(value))) {
        return false;
      }
      seen.add(value);
    }
    return true;
  }

  protected doExecute(): void {
    const target = list(this.owner, this.feature);
    if (this.index === NO_INDEX) {
      target.addAll(this.values);
    } else {
      target.addAllAt(this.index, this.values);
    }
  }

  protected named(): readonly unknown[] {
    return this.values;
  }

  override get result(): readonly unknown[] {
    return this.values;
  }
}

/** Removes values from a list, as Java EMF's `RemoveCommand`. */
export class RemoveCommand extends FeatureCommand {
  readonly values: readonly unknown[];

  constructor(domain: EditingDomain | null, owner: EObject, feature: EStructuralFeature, values: Iterable<unknown>) {
    super(domain, owner, feature, "Remove");
    this.values = [...values];
  }

  protected prepare(): boolean {
    if (!this.editable() || !this.feature.many || this.values.length === 0) {
      return false;
    }
    const target = list(this.owner, this.feature);
    return this.values.every((value) => target.contains(value));
  }

  protected doExecute(): void {
    // One value at a time, from the last position to the first, so that the positions of those
    // still to go do not shift.
    const target = list(this.owner, this.feature);
    const positions = this.values.map((value) => target.indexOf(value)).sort((a, b) => b - a);
    for (const position of positions) {
      target.removeAt(position);
    }
  }

  protected named(): readonly unknown[] {
    return this.values;
  }

  override get result(): readonly unknown[] {
    return this.values;
  }

  override get affectedObjects(): readonly unknown[] {
    return [this.owner];
  }
}

/** Moves a value of a list to another index, as Java EMF's `MoveCommand`. */
export class MoveCommand extends FeatureCommand {
  readonly value: unknown;
  readonly index: number;

  constructor(domain: EditingDomain | null, owner: EObject, feature: EStructuralFeature, value: unknown, index: number) {
    super(domain, owner, feature, "Move");
    this.value = value;
    this.index = index;
  }

  protected prepare(): boolean {
    if (!this.editable() || !this.feature.many) {
      return false;
    }
    const target = list(this.owner, this.feature);
    return target.contains(this.value) && this.index >= 0 && this.index < target.size;
  }

  protected doExecute(): void {
    const target = list(this.owner, this.feature);
    target.move(this.index, target.indexOf(this.value));
  }

  protected named(): readonly unknown[] {
    return [this.value];
  }

  override get result(): readonly unknown[] {
    return [this.value];
  }
}

/** Replaces a value of a list by other values, where it stood, as Java EMF's `ReplaceCommand`. */
export class ReplaceCommand extends FeatureCommand {
  readonly value: unknown;
  readonly replacements: readonly unknown[];

  constructor(
    domain: EditingDomain | null,
    owner: EObject,
    feature: EStructuralFeature,
    value: unknown,
    replacements: Iterable<unknown>,
  ) {
    super(domain, owner, feature, "Replace");
    this.value = value;
    this.replacements = [...replacements];
  }

  protected prepare(): boolean {
    if (!this.editable() || !this.feature.many || !list(this.owner, this.feature).contains(this.value)) {
      return false;
    }
    const target = list(this.owner, this.feature);
    return this.replacements.every(
      (each) =>
        fits(this.feature, each) &&
        noCycle(this.owner, this.feature, each) &&
        (!this.feature.unique || each === this.value || !target.contains(each)),
    );
  }

  protected doExecute(): void {
    const target = list(this.owner, this.feature);
    const index = target.indexOf(this.value);
    target.removeAt(index);
    target.addAllAt(index, this.replacements);
  }

  protected named(): readonly unknown[] {
    return [this.value, ...this.replacements];
  }

  override get result(): readonly unknown[] {
    return this.replacements;
  }
}

/**
 * Deletes objects, as Java EMF's `DeleteCommand`: each is removed from its container (or its
 * resource), and then every reference to it or to its contents, anywhere in the domain's
 * resource set, is cleared.
 */
export class DeleteCommand extends RecordingCommand {
  readonly domain: EditingDomain;
  readonly objects: readonly EObject[];
  #owners: EObject[] = [];

  constructor(domain: EditingDomain, objects: Iterable<EObject>) {
    super(domain, "Delete");
    this.domain = domain;
    this.objects = [...objects];
  }

  protected prepare(): boolean {
    if (this.objects.length === 0) {
      return false;
    }
    return this.objects.every((object) => {
      const container = object.eContainer();
      if (container !== null) {
        const feature = object.eContainmentFeature() as EStructuralFeature;
        return feature.changeable && !this.domain.isReadOnlyObject(container);
      }
      const resource = object.eResource();
      return resource !== null && !this.domain.isReadOnly(resource);
    });
  }

  protected doExecute(): void {
    const deleted = new Set<EObject>();
    for (const object of this.objects) {
      deleted.add(object);
      for (const child of object.eAllContents()) {
        deleted.add(child);
      }
    }
    for (const object of this.objects) {
      const container = object.eContainer();
      if (container !== null) {
        const feature = object.eContainmentFeature() as EStructuralFeature;
        // The container of each deleted object, once for each, as Java EMF.Edit reports them.
        this.#owners.push(container);
        if (feature.many) {
          list(container, feature).remove(object);
        } else {
          container.eSet(feature, null);
        }
      } else {
        object.eResource()?.contents.remove(object);
      }
    }
    for (const resource of [...this.domain.resourceSet.resources]) {
      for (const root of resource.contents.toArray()) {
        for (const user of [root, ...root.eAllContents()]) {
          this.#clear(user, deleted);
        }
      }
    }
  }

  // Clears the references an object holds to anything deleted.
  #clear(user: EObject, deleted: ReadonlySet<EObject>): void {
    for (const feature of user.eClass().eAllStructuralFeatures) {
      if (
        !(feature instanceof EReference) ||
        feature.containment ||
        feature.eOpposite?.containment === true ||
        feature.derived ||
        !feature.changeable ||
        !user.eIsSet(feature)
      ) {
        continue;
      }
      if (feature.many) {
        const values = list(user, feature);
        for (const value of values.toArray()) {
          if (deleted.has(value as EObject)) {
            values.remove(value);
          }
        }
      } else if (deleted.has(user.eGet(feature) as EObject)) {
        user.eSet(feature, null);
      }
    }
  }

  protected override objectsToRecord(): Iterable<EObject> {
    return this.objects;
  }

  override get result(): readonly unknown[] {
    return this.objects;
  }

  override get affectedObjects(): readonly unknown[] {
    return this.#owners;
  }
}
