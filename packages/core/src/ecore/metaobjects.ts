import { ReadonlyEList, type EList, type EListImpl } from "../elist.js";
import {
  BasicEObject,
  checkReferenceValue,
  detachFromContainer,
  internalIsFrozen,
  internalListOf,
  internalSetContainer,
  internalSlotsOf,
  notify,
  setSingle,
  type EObject,
} from "../eobject.js";
import { illegalArgument, indexOutOfBounds, unsupported, wrongType } from "../errors.js";
import { EventType, NO_INDEX } from "../notification.js";
import { createFromString, intrinsicDefault } from "./data-types.js";
import * as F from "./feature-ids.js";

/** The namespace URI of the Ecore package. */
export const ECORE_NS_URI = "http://www.eclipse.org/emf/2002/Ecore";

// Ecore's metaobjects are ordinary model objects: their values sit in slots, indexed by the feature
// IDs in feature-ids.ts. The accessors below read slots directly with Ecore's own defaults, so
// reading a feature never recurses into the metamodel. Derived features are computed here, on the
// class, and cached once the package is frozen.

export class EModelElement extends BasicEObject {}

export class ENamedElement extends EModelElement {
  get name(): string | null {
    return (this.eSlot(F.ENAMED_ELEMENT__NAME) ?? null) as string | null;
  }
}

// -----------------------------------------------------------------------------------------------
// Packages and classifiers

export class EPackage extends ENamedElement {
  get nsURI(): string | null {
    return (this.eSlot(F.EPACKAGE__NS_URI) ?? null) as string | null;
  }

  get nsPrefix(): string | null {
    return (this.eSlot(F.EPACKAGE__NS_PREFIX) ?? null) as string | null;
  }

  get eClassifiers(): EList<EClassifier> {
    return this.eSlotList(F.EPACKAGE__ECLASSIFIERS, this.#feature("eClassifiers"));
  }

  get eSubpackages(): EList<EPackage> {
    return this.eSlotList(F.EPACKAGE__ESUBPACKAGES, this.#feature("eSubpackages"));
  }

  getEClassifier(name: string): EClassifier | null {
    for (const classifier of this.eClassifiers) {
      if (classifier.name === name) {
        return classifier;
      }
    }
    return null;
  }

  #feature(name: string): EStructuralFeature {
    return this.eClass().getEStructuralFeature(name) as EStructuralFeature;
  }
}

export abstract class EClassifier extends ENamedElement {
  get instanceClassName(): string | null {
    return (this.eSlot(F.ECLASSIFIER__INSTANCE_CLASS_NAME) ?? null) as string | null;
  }

  get ePackage(): EPackage | null {
    const container = this.eContainer();
    return container instanceof EPackage ? container : null;
  }

  /** The value an unset attribute of this type reads as. */
  get defaultValue(): unknown {
    return null;
  }

  /** Whether `value` is an instance of this classifier. */
  abstract isInstance(value: unknown): boolean;

  protected override eDerivedGet(id: number, feature: EStructuralFeature): unknown {
    switch (id) {
      case F.ECLASSIFIER__DEFAULT_VALUE:
        return this.defaultValue;
      case F.ECLASSIFIER__INSTANCE_CLASS:
        return null;
      default:
        return super.eDerivedGet(id, feature);
    }
  }
}

interface ClassCache {
  readonly allSuperTypes: readonly EClass[];
  readonly allFeatures: readonly EStructuralFeature[];
  readonly ids: ReadonlyMap<EStructuralFeature, number>;
  readonly byName: ReadonlyMap<string, EStructuralFeature>;
}

export class EClass extends EClassifier {
  #cache: ClassCache | null = null;

  get abstract(): boolean {
    return (this.eSlot(F.ECLASS__ABSTRACT) ?? false) as boolean;
  }

  get interface(): boolean {
    return (this.eSlot(F.ECLASS__INTERFACE) ?? false) as boolean;
  }

  get eSuperTypes(): EList<EClass> {
    return this.eGet(this.#ecoreFeature(F.ECLASS__ESUPER_TYPES)) as EList<EClass>;
  }

  /** The two lists `eSuperTypes` and `eGenericSuperTypes`, which stay in step. Internal. */
  eTypeLists(): TypeLists {
    return typeLists(this, F.ECLASS__ESUPER_TYPES, F.ECLASS__EGENERIC_SUPER_TYPES, (generic) => {
      // A super type is a class; a wildcard or type parameter stands for EObject.
      const classifier = generic.eTypeParameter === null ? generic.eClassifier : null;
      return classifier instanceof EClass ? classifier : (this.eClass().ePackage?.getEClassifier("EObject") as EClassifier);
    });
  }

  protected override eListView(id: number, feature: EStructuralFeature, list: EListImpl<unknown>): EList<unknown> {
    if (id === F.ECLASS__ESUPER_TYPES) {
      return this.eTypeLists().plainView;
    }
    return id === F.ECLASS__EGENERIC_SUPER_TYPES ? this.eTypeLists().genericView : super.eListView(id, feature, list);
  }

  override eReleaseContained(feature: EReference, child: BasicEObject): boolean {
    return this.eClass().getFeatureID(feature) === F.ECLASS__EGENERIC_SUPER_TYPES
      ? this.eTypeLists().release(child as EGenericType)
      : super.eReleaseContained(feature, child);
  }

  override eIsSet(featureOrName: EStructuralFeature | string): boolean {
    const feature = typeof featureOrName === "string" ? this.eClass().getEStructuralFeature(featureOrName) : featureOrName;
    const id = feature === null ? -1 : this.eClass().getFeatureID(feature);
    if (id === F.ECLASS__ESUPER_TYPES) {
      return this.eTypeLists().plainIsSet;
    }
    return id === F.ECLASS__EGENERIC_SUPER_TYPES ? this.eTypeLists().genericIsSet : super.eIsSet(featureOrName);
  }

  get eStructuralFeatures(): EList<EStructuralFeature> {
    return this.eSlotList(F.ECLASS__ESTRUCTURAL_FEATURES, this.#ecoreFeature(F.ECLASS__ESTRUCTURAL_FEATURES));
  }

  get eOperations(): EList<EOperation> {
    return this.eSlotList(F.ECLASS__EOPERATIONS, this.#ecoreFeature(F.ECLASS__EOPERATIONS));
  }

  /**
   * Every supertype, transitively: depth first, each supertype's own supertypes before it, each
   * class once at its first occurrence. Recorded in `bootstrap/inheritance-feature-ids`.
   */
  get eAllSuperTypes(): readonly EClass[] {
    return this.#computed().allSuperTypes;
  }

  /** The supertypes' features in {@link eAllSuperTypes} order, then this class's own. Index = feature ID. */
  get eAllStructuralFeatures(): readonly EStructuralFeature[] {
    return this.#computed().allFeatures;
  }

  get eAllAttributes(): readonly EAttribute[] {
    return this.eAllStructuralFeatures.filter((f): f is EAttribute => f instanceof EAttribute);
  }

  get eAllReferences(): readonly EReference[] {
    return this.eAllStructuralFeatures.filter((f): f is EReference => f instanceof EReference);
  }

  get eAllContainments(): readonly EReference[] {
    return this.eAllReferences.filter((f) => f.containment);
  }

  get eAttributes(): readonly EAttribute[] {
    return [...this.eStructuralFeatures].filter((f): f is EAttribute => f instanceof EAttribute);
  }

  get eReferences(): readonly EReference[] {
    return [...this.eStructuralFeatures].filter((f): f is EReference => f instanceof EReference);
  }

  get eIDAttribute(): EAttribute | null {
    return this.eAllAttributes.find((a) => a.iD) ?? null;
  }

  get featureCount(): number {
    return this.eAllStructuralFeatures.length;
  }

  /** The feature's ID in this class, or -1. */
  getFeatureID(feature: EStructuralFeature): number {
    return this.#computed().ids.get(feature) ?? -1;
  }

  getEStructuralFeature(nameOrID: string | number): EStructuralFeature | null {
    if (typeof nameOrID === "number") {
      return this.eAllStructuralFeatures[nameOrID] ?? null;
    }
    return this.#computed().byName.get(nameOrID) ?? null;
  }

  isSuperTypeOf(other: EClass): boolean {
    return other === this || other.eAllSuperTypes.includes(this);
  }

  isInstance(value: unknown): boolean {
    if (!(value instanceof BasicEObject)) {
      return false;
    }
    if (this.name === "EObject" && this.ePackage?.nsURI === ECORE_NS_URI) {
      return true;
    }
    return this.isSuperTypeOf(value.eClass());
  }

  protected override eDerivedGet(id: number, feature: EStructuralFeature): unknown {
    switch (id) {
      case F.ECLASS__EALL_SUPER_TYPES:
        return new ReadonlyEList(this.eAllSuperTypes);
      case F.ECLASS__EALL_STRUCTURAL_FEATURES:
        return new ReadonlyEList(this.eAllStructuralFeatures);
      case F.ECLASS__EALL_ATTRIBUTES:
        return new ReadonlyEList(this.eAllAttributes);
      case F.ECLASS__EALL_REFERENCES:
        return new ReadonlyEList(this.eAllReferences);
      case F.ECLASS__EALL_CONTAINMENTS:
        return new ReadonlyEList(this.eAllContainments);
      case F.ECLASS__EATTRIBUTES:
        return new ReadonlyEList(this.eAttributes);
      case F.ECLASS__EREFERENCES:
        return new ReadonlyEList(this.eReferences);
      case F.ECLASS__EID_ATTRIBUTE:
        return this.eIDAttribute;
      case F.ECLASS__EALL_OPERATIONS:
        return new ReadonlyEList([...this.eAllSuperTypes, this].flatMap((c) => c.eSlotItems<EOperation>(F.ECLASS__EOPERATIONS)));
      case F.ECLASS__EALL_GENERIC_SUPER_TYPES:
        // The generic types behind eAllSuperTypes. Only one level is recorded on Java EMF so far.
        return new ReadonlyEList(
          [...this.eAllSuperTypes, this].flatMap((c) => c.eSlotItems<EGenericType>(F.ECLASS__EGENERIC_SUPER_TYPES)),
        );
      default:
        return super.eDerivedGet(id, feature);
    }
  }

  /** Ecore's own feature by ID. Valid because Ecore's classes use single inheritance. */
  #ecoreFeature(id: number): EStructuralFeature {
    return this.eClass().eAllStructuralFeatures[id] as EStructuralFeature;
  }

  // Raw slot reads: computing the cache must not create lists, which needs the cache of the
  // meta-EClass, which during the bootstrap is this computation.
  #superTypeItems(): readonly EClass[] {
    return this.eSlotItems<EClass>(F.ECLASS__ESUPER_TYPES);
  }

  #featureItems(): readonly EStructuralFeature[] {
    return this.eSlotItems<EStructuralFeature>(F.ECLASS__ESTRUCTURAL_FEATURES);
  }

  #computed(): ClassCache {
    if (this.#cache !== null) {
      return this.#cache;
    }
    const allSuperTypes: EClass[] = [];
    const visit = (eClass: EClass, path: Set<EClass>): void => {
      for (const superType of eClass.#superTypeItems()) {
        if (path.has(superType)) {
          continue; // an inheritance cycle; validation reports it
        }
        visit(superType, new Set(path).add(superType));
        if (!allSuperTypes.includes(superType)) {
          allSuperTypes.push(superType);
        }
      }
    };
    visit(this, new Set([this]));
    const allFeatures: EStructuralFeature[] = [];
    for (const eClass of [...allSuperTypes, this]) {
      allFeatures.push(...eClass.#featureItems());
    }
    const ids = new Map<EStructuralFeature, number>();
    const byName = new Map<string, EStructuralFeature>();
    allFeatures.forEach((feature, i) => {
      ids.set(feature, i);
      const name = feature.name;
      if (name !== null && !byName.has(name)) {
        byName.set(name, feature);
      }
    });
    const cache: ClassCache = { allSuperTypes, allFeatures, ids, byName };
    if (this.eFrozen) {
      this.#cache = cache;
    }
    return cache;
  }
}

export class EDataType extends EClassifier {
  #default: { value: unknown } | null = null;

  get serializable(): boolean {
    return (this.eSlot(F.EDATA_TYPE__SERIALIZABLE) ?? true) as boolean;
  }

  override get defaultValue(): unknown {
    if (this.#default !== null) {
      return this.#default.value;
    }
    const value = intrinsicDefault(this);
    if (this.eFrozen) {
      this.#default = { value };
    }
    return value;
  }

  createFromString(literal: string | null): unknown {
    return createFromString(this, literal);
  }

  isInstance(value: unknown): boolean {
    // Phase 0: data type instance checks arrive with the data type scenarios (phase 2).
    return value !== undefined;
  }
}

export class EEnum extends EDataType {
  get eLiterals(): EList<EEnumLiteral> {
    return this.eSlotList(F.EENUM__ELITERALS, this.eClass().getEStructuralFeature("eLiterals") as EStructuralFeature);
  }

  override isInstance(value: unknown): boolean {
    return value instanceof EEnumLiteral && value.eEnum === this;
  }
}

export class EEnumLiteral extends ENamedElement {
  get value(): number {
    return (this.eSlot(F.EENUM_LITERAL__VALUE) ?? 0) as number;
  }

  get literal(): string | null {
    return (this.eSlot(F.EENUM_LITERAL__LITERAL) ?? this.name) as string | null;
  }

  get eEnum(): EEnum | null {
    const container = this.eContainer();
    return container instanceof EEnum ? container : null;
  }
}

export class EFactory extends EModelElement {}

export class EAnnotation extends EModelElement {
  get source(): string | null {
    return (this.eSlot(F.EANNOTATION__SOURCE) ?? null) as string | null;
  }
}

export class ETypeParameter extends ENamedElement {}

/**
 * A type as it is used: a classifier or type parameter, with type arguments. Behavior follows
 * the `generics/*` conformance scenarios.
 */
export class EGenericType extends BasicEObject {
  get eClassifier(): EClassifier | null {
    return (this.eSlot(F.EGENERIC_TYPE__ECLASSIFIER) ?? null) as EClassifier | null;
  }

  get eTypeParameter(): ETypeParameter | null {
    return (this.eSlot(F.EGENERIC_TYPE__ETYPE_PARAMETER) ?? null) as ETypeParameter | null;
  }

  get hasTypeArguments(): boolean {
    return this.eSlotItems(F.EGENERIC_TYPE__ETYPE_ARGUMENTS).length > 0;
  }

  /**
   * The classifier this type erases to: its classifier, or `EJavaObject` for a wildcard or a
   * type parameter. (A type parameter's bounds are not recorded yet and do not count.)
   */
  get eRawType(): EClassifier {
    const classifier = this.eTypeParameter === null ? this.eClassifier : null;
    return classifier ?? (this.eClass().ePackage?.getEClassifier("EJavaObject") as EClassifier);
  }

  protected override eDerivedGet(id: number, feature: EStructuralFeature): unknown {
    return id === F.EGENERIC_TYPE__ERAW_TYPE ? this.eRawType : super.eDerivedGet(id, feature);
  }

  /**
   * Changing the classifier or type parameter also reports the raw type, and updates the `eType`
   * of the typed element that holds this as its generic type when the raw type changed.
   */
  protected override eCustomSet(id: number, feature: EStructuralFeature, value: unknown): boolean {
    if (id !== F.EGENERIC_TYPE__ECLASSIFIER && id !== F.EGENERIC_TYPE__ETYPE_PARAMETER) {
      return false;
    }
    if ((this.eSlot(id) ?? null) === value) {
      return false;
    }
    const oldRaw = this.eRawType;
    setSingle(this, id, feature, value);
    const newRaw = this.eRawType;
    const rawType = this.eClass().getEStructuralFeature(F.EGENERIC_TYPE__ERAW_TYPE) as EStructuralFeature;
    notify(this, EventType.SET, rawType, oldRaw, newRaw, NO_INDEX, true, oldRaw === newRaw);
    const holder = this.eContainer();
    if (oldRaw !== newRaw && holder instanceof ETypedElement && holder.eGenericType === this) {
      holder.eSyncType(newRaw);
    } else if (holder instanceof EClass || holder instanceof EOperation) {
      const lists = holder.eTypeLists();
      if (this.eContainmentFeature() === lists.genericFeature) {
        lists.sync(this);
      }
    }
    return true;
  }
}

// -----------------------------------------------------------------------------------------------
// Typed elements

export class ETypedElement extends ENamedElement {
  get ordered(): boolean {
    return (this.eSlot(F.ETYPED_ELEMENT__ORDERED) ?? true) as boolean;
  }

  get unique(): boolean {
    return (this.eSlot(F.ETYPED_ELEMENT__UNIQUE) ?? true) as boolean;
  }

  get lowerBound(): number {
    return (this.eSlot(F.ETYPED_ELEMENT__LOWER_BOUND) ?? 0) as number;
  }

  /** The upper bound; -1 means unbounded. */
  get upperBound(): number {
    return (this.eSlot(F.ETYPED_ELEMENT__UPPER_BOUND) ?? 1) as number;
  }

  get many(): boolean {
    const upper = this.upperBound;
    return upper > 1 || upper === -1;
  }

  get required(): boolean {
    return this.lowerBound >= 1;
  }

  get eType(): EClassifier | null {
    return (this.eSlot(F.ETYPED_ELEMENT__ETYPE) ?? null) as EClassifier | null;
  }

  /** The type as a generic type. Every element with a type has one; `eType` is its raw type. */
  get eGenericType(): EGenericType | null {
    return (this.eSlot(F.ETYPED_ELEMENT__EGENERIC_TYPE) ?? null) as EGenericType | null;
  }

  /**
   * As recorded on Java EMF: the generic type counts as set only when it says more than a
   * classifier does (type arguments or a type parameter), and `eType` counts as set otherwise.
   * A type is thus stored once, in one feature or the other.
   */
  override eIsSet(featureOrName: EStructuralFeature | string): boolean {
    const feature = typeof featureOrName === "string" ? this.eClass().getEStructuralFeature(featureOrName) : featureOrName;
    const id = feature === null ? -1 : this.eClass().getFeatureID(feature);
    if (id !== F.ETYPED_ELEMENT__ETYPE && id !== F.ETYPED_ELEMENT__EGENERIC_TYPE) {
      return super.eIsSet(featureOrName);
    }
    const generic = this.eGenericType;
    const genericIsSet = generic !== null && (generic.hasTypeArguments || generic.eTypeParameter !== null);
    return id === F.ETYPED_ELEMENT__EGENERIC_TYPE ? genericIsSet : this.eType !== null && !genericIsSet;
  }

  /**
   * Keeps `eType` and `eGenericType` in step, with the notifications and their order as recorded
   * on Java EMF (`generics/*`). Both always report `wasSet` as true.
   */
  protected override eCustomSet(id: number, feature: EStructuralFeature, value: unknown): boolean {
    if (id !== F.ETYPED_ELEMENT__ETYPE && id !== F.ETYPED_ELEMENT__EGENERIC_TYPE) {
      return false;
    }
    checkReferenceValue(feature, value);
    const slots = internalSlotsOf(this);
    const genericFeature = this.eClass().getEStructuralFeature(F.ETYPED_ELEMENT__EGENERIC_TYPE) as EReference;
    const oldGeneric = this.eGenericType;
    if (id === F.ETYPED_ELEMENT__ETYPE) {
      // Setting the type always makes a fresh generic type for it, even when the type is the same.
      const type = value as EClassifier | null;
      const oldType = this.eType;
      slots[F.ETYPED_ELEMENT__ETYPE] = type;
      notify(this, EventType.SET, feature, oldType, type, NO_INDEX, true, oldType === type);
      let generic: EGenericType | null = null;
      if (type !== null) {
        generic = new EGenericType(genericFeature.eType as EClass);
        internalSlotsOf(generic)[F.EGENERIC_TYPE__ECLASSIFIER] = type;
        internalSetContainer(generic, this, genericFeature);
      }
      if (oldGeneric !== null) {
        internalSetContainer(oldGeneric, null, null);
      }
      slots[F.ETYPED_ELEMENT__EGENERIC_TYPE] = generic;
      notify(this, EventType.SET, genericFeature, oldGeneric, generic, NO_INDEX, true, oldGeneric === generic);
      return true;
    }
    const generic = value as EGenericType | null;
    if (generic === oldGeneric) {
      notify(this, EventType.SET, feature, oldGeneric, generic, NO_INDEX, true, true);
      return true;
    }
    if (generic !== null) {
      detachFromContainer(generic);
      internalSetContainer(generic, this, genericFeature);
    }
    if (oldGeneric !== null) {
      internalSetContainer(oldGeneric, null, null);
    }
    slots[F.ETYPED_ELEMENT__EGENERIC_TYPE] = generic;
    notify(this, EventType.SET, feature, oldGeneric, generic, NO_INDEX, true);
    this.eSyncType(generic?.eRawType ?? null);
    return true;
  }

  /** Sets `eType` to follow the generic type, notifying only when it changes. Internal. */
  eSyncType(type: EClassifier | null): void {
    const oldType = this.eType;
    if (oldType !== type) {
      internalSlotsOf(this)[F.ETYPED_ELEMENT__ETYPE] = type;
      notify(this, EventType.SET, this.eClass().getEStructuralFeature(F.ETYPED_ELEMENT__ETYPE) as EStructuralFeature, oldType, type, NO_INDEX, true);
    }
  }

  override eReleaseContained(feature: EReference, child: BasicEObject): boolean {
    if (this.eClass().getFeatureID(feature) === F.ETYPED_ELEMENT__EGENERIC_TYPE && this.eGenericType === child) {
      this.eReleaseGenericType();
      return true;
    }
    return super.eReleaseContained(feature, child);
  }

  /** Gives up the generic type because another element takes it: type first, then generic type. Internal. */
  eReleaseGenericType(): void {
    const generic = this.eGenericType;
    this.eSyncType(null);
    internalSlotsOf(this)[F.ETYPED_ELEMENT__EGENERIC_TYPE] = null;
    if (generic !== null) {
      internalSetContainer(generic, null, null);
    }
    notify(this, EventType.SET, this.eClass().getEStructuralFeature(F.ETYPED_ELEMENT__EGENERIC_TYPE) as EStructuralFeature, generic, null, NO_INDEX, true);
  }

  protected override eDerivedGet(id: number, feature: EStructuralFeature): unknown {
    switch (id) {
      case F.ETYPED_ELEMENT__MANY:
        return this.many;
      case F.ETYPED_ELEMENT__REQUIRED:
        return this.required;
      default:
        return super.eDerivedGet(id, feature);
    }
  }
}

export abstract class EStructuralFeature extends ETypedElement {
  get changeable(): boolean {
    return (this.eSlot(F.ESTRUCTURAL_FEATURE__CHANGEABLE) ?? true) as boolean;
  }

  get volatile(): boolean {
    return (this.eSlot(F.ESTRUCTURAL_FEATURE__VOLATILE) ?? false) as boolean;
  }

  get transient(): boolean {
    return (this.eSlot(F.ESTRUCTURAL_FEATURE__TRANSIENT) ?? false) as boolean;
  }

  get unsettable(): boolean {
    return (this.eSlot(F.ESTRUCTURAL_FEATURE__UNSETTABLE) ?? false) as boolean;
  }

  get derived(): boolean {
    return (this.eSlot(F.ESTRUCTURAL_FEATURE__DERIVED) ?? false) as boolean;
  }

  get defaultValueLiteral(): string | null {
    return (this.eSlot(F.ESTRUCTURAL_FEATURE__DEFAULT_VALUE_LITERAL) ?? null) as string | null;
  }

  get eContainingClass(): EClass | null {
    const container = this.eContainer();
    return container instanceof EClass ? container : null;
  }

  /** True for references, false for attributes. */
  abstract get isReference(): boolean;

  /** The value an unset single-valued feature reads as. */
  abstract get defaultValue(): unknown;

  protected override eDerivedGet(id: number, feature: EStructuralFeature): unknown {
    if (id === F.ESTRUCTURAL_FEATURE__DEFAULT_VALUE) {
      return this.defaultValue;
    }
    return super.eDerivedGet(id, feature);
  }
}

export class EAttribute extends EStructuralFeature {
  #default: { value: unknown } | null = null;

  get isReference(): false {
    return false;
  }

  get iD(): boolean {
    return (this.eSlot(F.EATTRIBUTE__ID) ?? false) as boolean;
  }

  get eAttributeType(): EDataType | null {
    const type = this.eType;
    return type instanceof EDataType ? type : null;
  }

  get defaultValue(): unknown {
    if (this.#default !== null) {
      return this.#default.value;
    }
    const type = this.eAttributeType;
    let value: unknown = null;
    if (type !== null && !this.many) {
      const literal = this.defaultValueLiteral;
      value = literal !== null ? type.createFromString(literal) : type.defaultValue;
    }
    if (this.eFrozen) {
      this.#default = { value };
    }
    return value;
  }

  protected override eDerivedGet(id: number, feature: EStructuralFeature): unknown {
    if (id === F.EATTRIBUTE__EATTRIBUTE_TYPE) {
      return this.eAttributeType;
    }
    return super.eDerivedGet(id, feature);
  }
}

export class EReference extends EStructuralFeature {
  get isReference(): true {
    return true;
  }

  get containment(): boolean {
    return (this.eSlot(F.EREFERENCE__CONTAINMENT) ?? false) as boolean;
  }

  /** Whether this is the container-side opposite of a containment. */
  get container(): boolean {
    return this.eOpposite?.containment ?? false;
  }

  get resolveProxies(): boolean {
    return (this.eSlot(F.EREFERENCE__RESOLVE_PROXIES) ?? true) as boolean;
  }

  get eOpposite(): EReference | null {
    return (this.eSlot(F.EREFERENCE__EOPPOSITE) ?? null) as EReference | null;
  }

  get eReferenceType(): EClass | null {
    const type = this.eType;
    return type instanceof EClass ? type : null;
  }

  get defaultValue(): null {
    return null;
  }

  protected override eDerivedGet(id: number, feature: EStructuralFeature): unknown {
    switch (id) {
      case F.EREFERENCE__CONTAINER:
        return this.container;
      case F.EREFERENCE__EREFERENCE_TYPE:
        return this.eReferenceType;
      default:
        return super.eDerivedGet(id, feature);
    }
  }
}

export class EOperation extends ETypedElement {
  get eContainingClass(): EClass | null {
    const container = this.eContainer();
    return container instanceof EClass ? container : null;
  }

  /** The two lists `eExceptions` and `eGenericExceptions`, which stay in step. Internal. */
  eTypeLists(): TypeLists {
    return typeLists(this, F.EOPERATION__EEXCEPTIONS, F.EOPERATION__EGENERIC_EXCEPTIONS, (generic) => generic.eRawType);
  }

  protected override eListView(id: number, feature: EStructuralFeature, list: EListImpl<unknown>): EList<unknown> {
    if (id === F.EOPERATION__EEXCEPTIONS) {
      return this.eTypeLists().plainView;
    }
    return id === F.EOPERATION__EGENERIC_EXCEPTIONS ? this.eTypeLists().genericView : super.eListView(id, feature, list);
  }

  override eReleaseContained(feature: EReference, child: BasicEObject): boolean {
    return this.eClass().getFeatureID(feature) === F.EOPERATION__EGENERIC_EXCEPTIONS
      ? this.eTypeLists().release(child as EGenericType)
      : super.eReleaseContained(feature, child);
  }

  override eIsSet(featureOrName: EStructuralFeature | string): boolean {
    const feature = typeof featureOrName === "string" ? this.eClass().getEStructuralFeature(featureOrName) : featureOrName;
    const id = feature === null ? -1 : this.eClass().getFeatureID(feature);
    if (id === F.EOPERATION__EEXCEPTIONS) {
      return this.eTypeLists().plainIsSet;
    }
    return id === F.EOPERATION__EGENERIC_EXCEPTIONS ? this.eTypeLists().genericIsSet : super.eIsSet(featureOrName);
  }
}

export class EParameter extends ETypedElement {}

/** Narrows a model object to a metaobject class, for code that walks a metamodel reflectively. */
export function isEClass(object: EObject | null): object is EClass {
  return object instanceof EClass;
}

// -----------------------------------------------------------------------------------------------
// Type lists: a list of classifiers and the list of generic types behind it (eSuperTypes with
// eGenericSuperTypes, eExceptions with eGenericExceptions). The two always have the same length,
// and each classifier is its generic type's erasure. Notifications, their order and their
// arguments follow the `generics/super-types*` and `generics/exceptions` conformance scenarios,
// including Java EMF's quirks: on the classifier list, ADD and REMOVE report `wasSet` as false,
// and REMOVE_MANY reports shifted indices.

const typeListsByOwner = new WeakMap<BasicEObject, TypeLists>();

function typeLists(
  owner: BasicEObject,
  plainID: number,
  genericID: number,
  plainOf: (generic: EGenericType) => EClassifier,
): TypeLists {
  let lists = typeListsByOwner.get(owner);
  if (lists === undefined) {
    lists = new TypeLists(owner, plainID, genericID, plainOf);
    typeListsByOwner.set(owner, lists);
  }
  return lists;
}

/** The pair of stored lists and the two views callers see. Internal. */
export class TypeLists {
  readonly owner: BasicEObject;
  readonly plainFeature: EReference;
  readonly genericFeature: EReference;
  readonly plain: EListImpl<EClassifier>;
  readonly generic: EListImpl<EGenericType>;
  readonly plainOf: (generic: EGenericType) => EClassifier;
  readonly plainView: EList<EClassifier>;
  readonly genericView: EList<EGenericType>;

  constructor(owner: BasicEObject, plainID: number, genericID: number, plainOf: (generic: EGenericType) => EClassifier) {
    const eClass = owner.eClass();
    this.owner = owner;
    this.plainFeature = eClass.getEStructuralFeature(plainID) as EReference;
    this.genericFeature = eClass.getEStructuralFeature(genericID) as EReference;
    this.plain = internalListOf(owner, plainID, this.plainFeature) as EListImpl<EClassifier>;
    this.generic = internalListOf(owner, genericID, this.genericFeature) as EListImpl<EGenericType>;
    this.plainOf = plainOf;
    this.plainView = new PlainTypeList(this);
    this.genericView = new GenericTypeList(this);
  }

  /** The generic list counts as set when a generic type says more than its classifier does. */
  get genericIsSet(): boolean {
    return this.generic.toArray().some((g) => g.hasTypeArguments || g.eTypeParameter !== null);
  }

  get plainIsSet(): boolean {
    return this.plain.size > 0 && !this.genericIsSet;
  }

  checkWritable(): void {
    if (internalIsFrozen(this.owner)) {
      throw unsupported("the object belongs to a frozen package");
    }
  }

  checkIndex(index: number, max: number): void {
    if (!Number.isInteger(index) || index < 0 || index > max) {
      throw indexOutOfBounds(index, this.plain.size);
    }
  }

  checkValue(feature: EReference, value: unknown): void {
    if (!(value instanceof BasicEObject)) {
      throw wrongType(`feature '${feature.name}' takes model objects`);
    }
    const type = feature.eReferenceType;
    if (type !== null && !type.isInstance(value)) {
      throw wrongType(`a ${value.eClass().name} is not a ${type.name}`);
    }
  }

  /** Inserts a generic type and its classifier: the classifier is reported first. */
  insert(index: number, generic: EGenericType): void {
    const wasSet = this.generic.size > 0;
    const plain = this.plainOf(generic);
    this.plain.rawInsert(index, plain);
    notify(this.owner, EventType.ADD, this.plainFeature, null, plain, index, false);
    internalSetContainer(generic, this.owner, this.genericFeature);
    this.generic.rawInsert(index, generic);
    notify(this.owner, EventType.ADD, this.genericFeature, null, generic, index, wasSet);
  }

  removeAt(index: number): [EClassifier, EGenericType] {
    const plain = this.plain.rawRemoveAt(index);
    notify(this.owner, EventType.REMOVE, this.plainFeature, plain, null, index, false);
    const generic = this.generic.rawRemoveAt(index);
    internalSetContainer(generic, null, null);
    notify(this.owner, EventType.REMOVE, this.genericFeature, generic, null, index, true);
    return [plain, generic];
  }

  /** Removes the entries at ascending indices with one REMOVE_MANY per list. */
  removeMany(indices: readonly number[], reportIndices: boolean): void {
    const plains = indices.map((i) => this.plain.get(i));
    const generics = indices.map((i) => this.generic.get(i));
    for (let k = indices.length - 1; k >= 0; k--) {
      this.plain.rawRemoveAt(indices[k] as number);
      internalSetContainer(this.generic.rawRemoveAt(indices[k] as number), null, null);
    }
    // As recorded: each reported index is shifted by its place in the batch, and the position
    // drops by one for every element beyond two, never below -1.
    const first = indices[0] as number;
    const shifted = indices.map((i, k) => i + k);
    const position = Math.max(NO_INDEX, first - (indices.length - 2));
    notify(this.owner, EventType.REMOVE_MANY, this.plainFeature, plains, shifted, position, false);
    notify(this.owner, EventType.REMOVE_MANY, this.genericFeature, generics, reportIndices ? [...indices] : null, reportIndices ? first : NO_INDEX, true);
  }

  /** A generic type in the list changed: its classifier entry follows. */
  sync(generic: EGenericType): void {
    const index = this.generic.indexOf(generic);
    if (index < 0) {
      return;
    }
    const old = this.plain.get(index);
    const plain = this.plainOf(generic);
    if (old !== plain) {
      this.plain.rawRemoveAt(index);
      this.plain.rawInsert(index, plain);
      notify(this.owner, EventType.SET, this.plainFeature, old, plain, index, true);
    }
  }

  /** A generic type leaves for another container: only the generic list reports it. */
  release(generic: EGenericType): boolean {
    const index = this.generic.indexOf(generic);
    if (index < 0) {
      return false;
    }
    this.plain.rawRemoveAt(index);
    this.generic.rawRemoveAt(index);
    notify(this.owner, EventType.REMOVE, this.genericFeature, generic, null, index, true);
    return true;
  }

  /** A fresh generic type for a classifier. */
  wrap(classifier: EClassifier): EGenericType {
    const generic = new EGenericType(this.genericFeature.eType as EClass);
    internalSlotsOf(generic)[F.EGENERIC_TYPE__ECLASSIFIER] = classifier;
    return generic;
  }
}

abstract class TypeListView<T> implements EList<T> {
  protected readonly lists: TypeLists;

  constructor(lists: TypeLists) {
    this.lists = lists;
  }

  protected abstract get stored(): EListImpl<T>;
  abstract addAt(index: number, value: T): void;
  abstract addAllAt(index: number, values: Iterable<T>): boolean;
  abstract set(index: number, value: T): T;
  abstract removeAll(values: Iterable<T>): boolean;
  abstract move(newPosition: number, oldPosition: number): T;
  abstract clear(): void;

  get size(): number {
    return this.stored.size;
  }

  get(index: number): T {
    return this.stored.get(index);
  }

  contains(value: T): boolean {
    return this.stored.contains(value);
  }

  indexOf(value: T): number {
    return this.stored.indexOf(value);
  }

  toArray(): T[] {
    return this.stored.toArray();
  }

  [Symbol.iterator](): Iterator<T> {
    return this.toArray()[Symbol.iterator]();
  }

  add(value: T): boolean {
    this.lists.checkWritable();
    if (this.contains(value)) {
      return false;
    }
    this.addAt(this.size, value);
    return true;
  }

  addAll(values: Iterable<T>): boolean {
    return this.addAllAt(this.size, values);
  }

  remove(value: T): boolean {
    this.lists.checkWritable();
    const index = this.indexOf(value);
    if (index < 0) {
      return false;
    }
    this.removeAt(index);
    return true;
  }

  removeAt(index: number): T {
    this.lists.checkWritable();
    this.lists.checkIndex(index, this.size - 1);
    const value = this.get(index);
    this.lists.removeAt(index);
    return value;
  }

  /** The distinct values to add that the list does not hold yet. */
  protected fresh(feature: EReference, values: Iterable<T>): T[] {
    const added: T[] = [];
    for (const value of values) {
      this.lists.checkValue(feature, value);
      if (!this.contains(value) && !added.includes(value)) {
        added.push(value);
      }
    }
    return added;
  }

  protected indicesOf(values: Iterable<T>): number[] {
    const targets = [...values];
    return this.toArray().flatMap((item, i) => (targets.includes(item) ? [i] : []));
  }
}

/** The classifier list (`eSuperTypes`, `eExceptions`): each change makes or drops a generic type. */
class PlainTypeList extends TypeListView<EClassifier> {
  protected get stored(): EListImpl<EClassifier> {
    return this.lists.plain;
  }

  addAt(index: number, value: EClassifier): void {
    this.lists.checkWritable();
    this.lists.checkIndex(index, this.size);
    this.lists.checkValue(this.lists.plainFeature, value);
    if (this.contains(value)) {
      throw illegalArgument("the list is unique and already contains the value");
    }
    this.#insert(index, value);
  }

  addAllAt(index: number, values: Iterable<EClassifier>): boolean {
    this.lists.checkWritable();
    this.lists.checkIndex(index, this.size);
    const added = this.fresh(this.lists.plainFeature, values);
    added.forEach((value, k) => this.#insert(index + k, value));
    return added.length > 0;
  }

  /** Replacing a classifier changes its generic type's classifier, which reports back here. */
  set(index: number, value: EClassifier): EClassifier {
    this.lists.checkWritable();
    this.lists.checkIndex(index, this.size - 1);
    this.lists.checkValue(this.lists.plainFeature, value);
    const old = this.get(index);
    if (old !== value) {
      this.lists.generic.get(index).eSet("eClassifier", value);
    }
    return old;
  }

  /** Removes one entry at a time, last first. */
  removeAll(values: Iterable<EClassifier>): boolean {
    this.lists.checkWritable();
    const indices = this.indicesOf(values);
    for (const index of indices.reverse()) {
      this.lists.removeAt(index);
    }
    return indices.length > 0;
  }

  /** A move is a removal and an insertion; the classifier gets a fresh generic type. */
  move(newPosition: number, oldPosition: number): EClassifier {
    this.lists.checkWritable();
    this.lists.checkIndex(oldPosition, this.size - 1);
    this.lists.checkIndex(newPosition, this.size - 1);
    const value = this.get(oldPosition);
    if (newPosition !== oldPosition) {
      this.lists.removeAt(oldPosition);
      this.#insert(newPosition, value);
    }
    return value;
  }

  clear(): void {
    this.lists.checkWritable();
    if (this.size === 0) {
      notify(this.lists.owner, EventType.REMOVE_MANY, this.lists.plainFeature, [], null, NO_INDEX, false);
    } else if (this.size === 1) {
      this.lists.removeAt(0);
    } else {
      this.lists.removeMany([...this.toArray().keys()], false);
    }
  }

  #insert(index: number, value: EClassifier): void {
    const wasSet = this.lists.generic.size > 0;
    this.lists.plain.rawInsert(index, value);
    notify(this.lists.owner, EventType.ADD, this.lists.plainFeature, null, value, index, false);
    const generic = this.lists.wrap(value);
    internalSetContainer(generic, this.lists.owner, this.lists.genericFeature);
    this.lists.generic.rawInsert(index, generic);
    notify(this.lists.owner, EventType.ADD, this.lists.genericFeature, null, generic, index, wasSet);
  }
}

/** The generic type list (`eGenericSuperTypes`, `eGenericExceptions`): a containment list. */
class GenericTypeList extends TypeListView<EGenericType> {
  protected get stored(): EListImpl<EGenericType> {
    return this.lists.generic;
  }

  addAt(index: number, value: EGenericType): void {
    this.lists.checkWritable();
    this.lists.checkIndex(index, this.size);
    this.lists.checkValue(this.lists.genericFeature, value);
    if (this.contains(value)) {
      throw illegalArgument("the list is unique and already contains the value");
    }
    detachFromContainer(value);
    this.lists.insert(index, value);
  }

  /** Several generic types: one ADD per classifier, then one ADD_MANY. */
  addAllAt(index: number, values: Iterable<EGenericType>): boolean {
    this.lists.checkWritable();
    this.lists.checkIndex(index, this.size);
    const added = this.fresh(this.lists.genericFeature, values);
    if (added.length === 1) {
      this.addAt(index, added[0] as EGenericType);
    }
    if (added.length < 2) {
      return added.length > 0;
    }
    const { owner, plain, plainFeature, generic, genericFeature } = this.lists;
    const wasSet = generic.size > 0;
    added.forEach((value, k) => {
      detachFromContainer(value);
      const classifier = this.lists.plainOf(value);
      plain.rawInsert(index + k, classifier);
      notify(owner, EventType.ADD, plainFeature, null, classifier, index + k, false);
      internalSetContainer(value, owner, genericFeature);
    });
    generic.rawInsert(index, ...added);
    notify(owner, EventType.ADD_MANY, genericFeature, null, added, index, wasSet);
    return true;
  }

  set(index: number, value: EGenericType): EGenericType {
    this.lists.checkWritable();
    this.lists.checkIndex(index, this.size - 1);
    this.lists.checkValue(this.lists.genericFeature, value);
    const { owner, plain, plainFeature, generic, genericFeature } = this.lists;
    const old = generic.get(index);
    if (old === value) {
      notify(owner, EventType.SET, genericFeature, old, value, index, true, true);
      return old;
    }
    if (this.contains(value)) {
      throw illegalArgument("the list is unique and already contains the value");
    }
    detachFromContainer(value);
    const oldPlain = plain.rawRemoveAt(index);
    const newPlain = this.lists.plainOf(value);
    plain.rawInsert(index, newPlain);
    // As recorded: this SET carries no position and reports wasSet as false.
    notify(owner, EventType.SET, plainFeature, oldPlain, newPlain, NO_INDEX, false, oldPlain === newPlain);
    generic.rawRemoveAt(index);
    internalSetContainer(old, null, null);
    internalSetContainer(value, owner, genericFeature);
    generic.rawInsert(index, value);
    notify(owner, EventType.SET, genericFeature, old, value, index, true);
    return old;
  }

  removeAll(values: Iterable<EGenericType>): boolean {
    this.lists.checkWritable();
    const indices = this.indicesOf(values);
    if (indices.length === 1) {
      this.lists.removeAt(indices[0] as number);
    } else if (indices.length > 1) {
      this.lists.removeMany(indices, true);
    }
    return indices.length > 0;
  }

  /** Both lists move: the generic list reports first. */
  move(newPosition: number, oldPosition: number): EGenericType {
    this.lists.checkWritable();
    this.lists.checkIndex(oldPosition, this.size - 1);
    this.lists.checkIndex(newPosition, this.size - 1);
    const { owner, plain, plainFeature, generic, genericFeature } = this.lists;
    const value = generic.rawRemoveAt(oldPosition);
    generic.rawInsert(newPosition, value);
    const touch = oldPosition === newPosition;
    notify(owner, EventType.MOVE, genericFeature, oldPosition, value, newPosition, true, touch);
    if (!touch) {
      const classifier = plain.rawRemoveAt(oldPosition);
      plain.rawInsert(newPosition, classifier);
      notify(owner, EventType.MOVE, plainFeature, oldPosition, classifier, newPosition, true);
    }
    return value;
  }

  clear(): void {
    this.lists.checkWritable();
    if (this.size === 0) {
      notify(this.lists.owner, EventType.REMOVE_MANY, this.lists.genericFeature, [], null, NO_INDEX, false);
    } else if (this.size === 1) {
      this.lists.removeAt(0);
    } else {
      this.lists.removeMany([...this.toArray().keys()], false);
    }
  }
}
