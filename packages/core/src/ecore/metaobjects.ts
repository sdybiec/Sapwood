import { ReadonlyEList, type EList } from "../elist.js";
import { BasicEObject, type EObject } from "../eobject.js";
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
    return this.eSlotList(F.ECLASS__ESUPER_TYPES, this.#ecoreFeature(F.ECLASS__ESUPER_TYPES));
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

export class EGenericType extends BasicEObject {}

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

  /** The type with its type arguments, when it has any; otherwise null and `eType` says it all. */
  get eGenericType(): EGenericType | null {
    return (this.eSlot(F.ETYPED_ELEMENT__EGENERIC_TYPE) ?? null) as EGenericType | null;
  }

  /**
   * As recorded on Java EMF's Ecore package: an element whose generic type is set reports its
   * `eType` as not set, so a type is stored once, in one feature or the other.
   */
  override eIsSet(featureOrName: EStructuralFeature | string): boolean {
    const feature = typeof featureOrName === "string" ? this.eClass().getEStructuralFeature(featureOrName) : featureOrName;
    if (feature !== null && feature.name === "eType" && this.eGenericType !== null) {
      return false;
    }
    return super.eIsSet(featureOrName);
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
}

export class EParameter extends ETypedElement {}

/** Narrows a model object to a metaobject class, for code that walks a metamodel reflectively. */
export function isEClass(object: EObject | null): object is EClass {
  return object instanceof EClass;
}
