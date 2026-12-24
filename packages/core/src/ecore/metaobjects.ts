import { ReadonlyEList, type EList, type EListImpl, type InternalList } from "../elist.js";
import {
  BasicEObject,
  checkReferenceValue,
  detachFromContainer,
  featureOf,
  holdingNotifications,
  internalIsFrozen,
  internalListOf,
  internalSetContainer,
  internalSlotsOf,
  notify,
  setSingle,
  type EObject,
  type FeatureRef,
} from "../eobject.js";
import { illegalArgument, indexOutOfBounds, unsupported, wrongType } from "../errors.js";
import { EventType, NO_INDEX } from "../notification.js";
import { Decimal } from "../decimal.js";
import type { ConversionOptions } from "../time-zone.js";
import {
  convertToString,
  createFromString,
  type DataTypeConversion,
  intrinsicDefault,
  setConversion,
  valueKind,
} from "./data-types.js";
import * as F from "./feature-ids.js";

/** The namespace URI of the Ecore package. */
export const ECORE_NS_URI = "http://www.eclipse.org/emf/2002/Ecore";

// Ecore's metaobjects are ordinary model objects: their values sit in slots, indexed by the feature
// IDs in feature-ids.ts. The accessors below read slots directly with Ecore's own defaults, so
// reading a feature never recurses into the metamodel. Derived features are computed here, on the
// class, and cached once the package is frozen.

export class EModelElement extends BasicEObject {
  get eAnnotations(): EList<EAnnotation> {
    return this.eGet("eAnnotations") as EList<EAnnotation>;
  }

  /** The first annotation with this source, or null. */
  getEAnnotation(source: string | null): EAnnotation | null {
    for (const annotation of this.eSlotItems<EAnnotation>(F.EMODEL_ELEMENT__EANNOTATIONS)) {
      if (annotation.source === source) {
        return annotation;
      }
    }
    return null;
  }

  override eInvoke(operation: EOperation, args?: readonly unknown[] | null): unknown {
    return invokeEcore(this, operation, args ?? []);
  }
}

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

  // As recorded on Java EMF (`resources/metamodel-fragments`), a package has a factory from the
  // start. Sapwood makes it when `eFactoryInstance` is first read.
  #ensureFactory(featureOrName: FeatureRef): void {
    const feature = featureOf(this, featureOrName);
    if (
      feature !== null &&
      this.eClass().getFeatureID(feature) === F.EPACKAGE__EFACTORY_INSTANCE &&
      this.eSlot(F.EPACKAGE__EFACTORY_INSTANCE) === undefined
    ) {
      const factory = new EFactory(feature.eType as EClass);
      internalSlotsOf(factory)[F.EFACTORY__EPACKAGE] = this;
      internalSlotsOf(this)[F.EPACKAGE__EFACTORY_INSTANCE] = factory;
    }
  }

  override eGet(featureOrName: FeatureRef): unknown {
    this.#ensureFactory(featureOrName);
    return super.eGet(featureOrName);
  }

  override eIsSet(featureOrName: FeatureRef): boolean {
    this.#ensureFactory(featureOrName);
    return super.eIsSet(featureOrName);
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

  /** This classifier's position among its package's classifiers, or -1 outside a package. */
  get classifierID(): number {
    const pkg = this.ePackage;
    return pkg === null ? -1 : [...pkg.eClassifiers].indexOf(this);
  }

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
  readonly allGenericSuperTypes: readonly EGenericType[];
  readonly allFeatures: readonly EStructuralFeature[];
  readonly ids: ReadonlyMap<EStructuralFeature, number>;
  readonly byName: ReadonlyMap<string, EStructuralFeature>;
  readonly allOperations: readonly EOperation[];
  readonly operationIds: ReadonlyMap<EOperation, number>;
  /** For each feature that belongs to a feature map, that map; null when the class has no map. */
  readonly groups: ReadonlyMap<EStructuralFeature, EStructuralFeature> | null;
  readonly mixed: EStructuralFeature | null;
}

/** The annotation source of extended metadata, which says which features belong to a feature map. */
const EXTENDED_META_DATA = "http:///org/eclipse/emf/ecore/util/ExtendedMetaData";
const FEATURE_MAP_ENTRY_CLASS = "org.eclipse.emf.ecore.util.FeatureMap$Entry";

function extendedMetaData(element: EStructuralFeature | EClass, key: string): string | null {
  const annotation = element.getEAnnotation(EXTENDED_META_DATA);
  if (annotation === null) {
    return null;
  }
  for (const detail of annotation.eDetailItems()) {
    if (detail.eGet("key") === key) {
      return (detail.eGet("value") ?? null) as string | null;
    }
  }
  return null;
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

  /**
   * The two lists `eSuperTypes` and `eGenericSuperTypes`, which stay in step. Internal.
   * @internal
   */
  eTypeLists(): TypeLists {
    return typeLists(this, F.ECLASS__ESUPER_TYPES, F.ECLASS__EGENERIC_SUPER_TYPES, (generic) => {
      // A super type is a class; anything else (a wildcard, an unbounded type parameter, a data
      // type) stands for EObject.
      const raw = generic.eRawType;
      return raw instanceof EClass ? raw : (this.eClass().ePackage?.getEClassifier("EObject") as EClassifier);
    });
  }

  /** @internal */
  protected override eListView(id: number, feature: EStructuralFeature, list: InternalList<unknown>): EList<unknown> {
    if (id === F.ECLASS__ESUPER_TYPES) {
      return this.eTypeLists().plainView;
    }
    return id === F.ECLASS__EGENERIC_SUPER_TYPES ? this.eTypeLists().genericView : super.eListView(id, feature, list);
  }

  /** @internal */
  override eResolving(id: number, index: number, proxy: BasicEObject, target: BasicEObject): void {
    if (id === F.ECLASS__ESUPER_TYPES) {
      this.eTypeLists().resolving(index, proxy, target);
    }
  }

  /** @internal */
  override eReleaseContained(feature: EReference, child: BasicEObject): boolean {
    return this.eClass().getFeatureID(feature) === F.ECLASS__EGENERIC_SUPER_TYPES
      ? this.eTypeLists().release(child as EGenericType)
      : super.eReleaseContained(feature, child);
  }

  override eIsSet(featureOrName: FeatureRef): boolean {
    const feature = featureOf(this, featureOrName);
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
   * class once at its first occurrence. Recorded in `bootstrap/inheritance-feature-ids`. A class
   * that is its own supertype appears in the list (`generics/super-types-edges`).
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

  /**
   * The feature map a feature of this class belongs to, or null. A feature belongs to a map when
   * its extended metadata names the map as its `group`, or when it is an element feature of a
   * class of kind "mixed" ({@link eMixedFeature}): its values are then entries of the map, which
   * stores them, and a change to it is also announced by the map (ADR 0018).
   */
  eGroupOf(feature: EStructuralFeature): EStructuralFeature | null {
    const groups = this.#computed().groups;
    return groups === null ? null : (groups.get(feature) ?? null);
  }

  /**
   * The feature map that holds this class's mixed content, or null: the map named ":mixed" of a
   * class whose own extended metadata says kind "mixed". Its element features belong to that
   * map, which also takes text, comments and CDATA as entries.
   */
  get eMixedFeature(): EStructuralFeature | null {
    return this.#computed().mixed;
  }

  getEStructuralFeature(nameOrID: string | number): EStructuralFeature | null {
    if (typeof nameOrID === "number") {
      return this.eAllStructuralFeatures[nameOrID] ?? null;
    }
    return this.#computed().byName.get(nameOrID) ?? null;
  }

  /**
   * The supertypes' operations in {@link eAllSuperTypes} order, then this class's own.
   * Index = operation ID (`operations/operation-ids`).
   */
  get eAllOperations(): readonly EOperation[] {
    return this.#computed().allOperations;
  }

  get operationCount(): number {
    return this.eAllOperations.length;
  }

  /** The operation's ID in this class, or -1. */
  getOperationID(operation: EOperation): number {
    return this.#computed().operationIds.get(operation) ?? -1;
  }

  getEOperation(id: number): EOperation | null {
    return this.eAllOperations[id] ?? null;
  }

  /** The most specific other operation of this class that overrides `operation`, or null. */
  getOverride(operation: EOperation): EOperation | null {
    const all = this.eAllOperations;
    for (let i = all.length - 1; i >= 0; i--) {
      const candidate = all[i] as EOperation;
      if (candidate !== operation && candidate.isOverrideOf(operation)) {
        return candidate;
      }
    }
    return null;
  }

  /** The generic type of a feature as this class sees it. */
  getFeatureType(feature: EStructuralFeature): EGenericType | null {
    return feature.eGenericType;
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
        return new ReadonlyEList(this.eAllOperations);
      case F.ECLASS__EALL_GENERIC_SUPER_TYPES:
        // For each class in eAllSuperTypes, the generic type through which it is first reached.
        return new ReadonlyEList(this.#computed().allGenericSuperTypes);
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
    const allGenericSuperTypes: EGenericType[] = [];
    const visit = (eClass: EClass, path: Set<EClass>): void => {
      const generics = eClass.eSlotItems<EGenericType>(F.ECLASS__EGENERIC_SUPER_TYPES);
      eClass.#superTypeItems().forEach((superType, i) => {
        // An inheritance cycle (validation reports it) is not followed, but the class is listed.
        if (!path.has(superType)) {
          visit(superType, new Set(path).add(superType));
        }
        if (!allSuperTypes.includes(superType)) {
          allSuperTypes.push(superType);
          const generic = generics[i];
          if (generic !== undefined) {
            allGenericSuperTypes.push(generic);
          }
        }
      });
    };
    visit(this, new Set([this]));
    const allFeatures: EStructuralFeature[] = [];
    for (const eClass of [...allSuperTypes.filter((c) => c !== this), this]) {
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
    const allOperations: EOperation[] = [];
    for (const eClass of [...allSuperTypes.filter((c) => c !== this), this]) {
      allOperations.push(...eClass.eSlotItems<EOperation>(F.ECLASS__EOPERATIONS));
    }
    const operationIds = new Map<EOperation, number>();
    allOperations.forEach((operation, i) => operationIds.set(operation, i));
    let groups: Map<EStructuralFeature, EStructuralFeature> | null = null;
    const maps = allFeatures.filter((feature) => feature.isFeatureMap);
    if (maps.length > 0) {
      groups = new Map();
      for (const feature of allFeatures) {
        const group = feature.isFeatureMap ? null : extendedMetaData(feature, "group");
        if (group === null) {
          continue;
        }
        // "#name" names a map of the same namespace by its extended metadata name.
        const name = group.slice(group.lastIndexOf("#") + 1);
        const map = maps.find((candidate) => (extendedMetaData(candidate, "name") ?? candidate.name) === name);
        if (map !== undefined) {
          groups.set(feature, map);
        }
      }
    }
    // A class of kind "mixed" keeps its element features in its ":mixed" map, with the text
    // between them. As recorded, the kind is the class's own: a subclass does not inherit it.
    let mixed: EStructuralFeature | null = null;
    if (groups !== null && extendedMetaData(this, "kind") === "mixed") {
      mixed =
        maps.find(
          (candidate) => extendedMetaData(candidate, "kind") === "elementWildcard" && extendedMetaData(candidate, "name") === ":mixed",
        ) ?? null;
      if (mixed !== null) {
        for (const feature of allFeatures) {
          if (!feature.isFeatureMap && !groups.has(feature) && extendedMetaData(feature, "kind") === "element") {
            groups.set(feature, mixed);
          }
        }
      }
    }
    const cache: ClassCache = { allSuperTypes, allGenericSuperTypes, allFeatures, ids, byName, allOperations, operationIds, groups, mixed };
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
    switch (valueKind(this)) {
      case "integer":
        return typeof value === "number" && Number.isInteger(value);
      case "float":
        return typeof value === "number";
      case "bigint":
        return typeof value === "bigint";
      case "boolean":
        return typeof value === "boolean";
      case "char":
        return typeof value === "string" && value.length === 1;
      case "date":
        return value instanceof Date;
      case "bytes":
        return value instanceof Uint8Array;
      case "decimal":
        return value instanceof Decimal;
      case "string":
        return typeof value === "string";
      default:
        return value !== undefined && value !== null;
    }
  }
}

export class EEnum extends EDataType {
  get eLiterals(): EList<EEnumLiteral> {
    return this.eSlotList(F.EENUM__ELITERALS, this.eClass().getEStructuralFeature("eLiterals") as EStructuralFeature);
  }

  override isInstance(value: unknown): boolean {
    return value instanceof EEnumLiteral && value.eEnum === this;
  }

  /** The literal with this name or, given a number, this value; or null. */
  getEEnumLiteral(nameOrValue: string | number): EEnumLiteral | null {
    for (const literal of this.eSlotItems<EEnumLiteral>(F.EENUM__ELITERALS)) {
      if (typeof nameOrValue === "number" ? literal.value === nameOrValue : literal.name === nameOrValue) {
        return literal;
      }
    }
    return null;
  }

  getEEnumLiteralByLiteral(text: string): EEnumLiteral | null {
    return this.eSlotItems<EEnumLiteral>(F.EENUM__ELITERALS).find((literal) => literal.literal === text) ?? null;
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

export class EFactory extends EModelElement {
  get ePackage(): EPackage | null {
    return (this.eSlot(F.EFACTORY__EPACKAGE) ?? null) as EPackage | null;
  }

  /** Creates an instance of a class of this factory's package. */
  create(eClass: EClass): EObject {
    if (eClass.ePackage !== this.ePackage) {
      throw illegalArgument(`class '${eClass.name}' is not a class of this factory's package`);
    }
    return factoryHooks.create(eClass);
  }

  /**
   * Reads a value of a data type of this factory's package from its text. `options.timeZone` is
   * the zone a date literal without an offset is read in; UTC by default.
   */
  createFromString(dataType: EDataType, literal: string | null, options: ConversionOptions = {}): unknown {
    this.#check(dataType);
    return createFromString(dataType, literal, options);
  }

  /**
   * Writes a value of a data type of this factory's package as text. `options.timeZone` is the
   * zone a date is written in; UTC by default.
   */
  convertToString(dataType: EDataType, value: unknown, options: ConversionOptions = {}): string | null {
    this.#check(dataType);
    return convertToString(dataType, value, options);
  }

  /**
   * Gives a data type of this factory's package its own conversion between literals and values, for
   * a type the runtime does not know; null removes it. Null values never reach the conversion.
   */
  setConversion(dataType: EDataType, conversion: DataTypeConversion | null): void {
    this.#check(dataType);
    setConversion(dataType, conversion);
  }

  #check(dataType: EDataType): void {
    if (!(dataType instanceof EDataType)) {
      throw wrongType("not a data type");
    }
    if (dataType.ePackage !== this.ePackage) {
      throw illegalArgument(`data type '${dataType.name}' is not a data type of this factory's package`);
    }
  }
}

/** Set by the factory module, which this module cannot import. Internal. */
export const factoryHooks: { create: (eClass: EClass) => EObject } = {
  create: () => {
    throw unsupported("no factory");
  },
};

export class EAnnotation extends EModelElement {
  get source(): string | null {
    return (this.eSlot(F.EANNOTATION__SOURCE) ?? null) as string | null;
  }

  /**
   * The details, read without creating the list. Internal.
   * @internal
   */
  eDetailItems(): readonly BasicEObject[] {
    return this.eSlotItems<BasicEObject>(F.EANNOTATION__DETAILS);
  }
}

/**
 * A type parameter. Its bounds decide the raw type of the generic types that use it, so a change
 * to the bounds is reported by those generic types first (`generics/type-parameter-bounds`).
 */
export class ETypeParameter extends ENamedElement {
  // In the order they took this parameter. Java EMF's order among them changes from run to run
  // (`generics/shared-type-parameter`), so any order conforms.
  #users: WeakRef<EGenericType>[] = [];
  #boundsView: BoundsList | null = null;

  /**
   * The bounds, read without creating the list. Internal.
   * @internal
   */
  eBoundItems(): readonly EGenericType[] {
    return this.eSlotItems<EGenericType>(F.ETYPE_PARAMETER__EBOUNDS);
  }

  /**
   * Records that a generic type has this as its type parameter. Internal.
   * @internal
   */
  eAddUser(user: EGenericType): void {
    this.#users.push(new WeakRef(user));
  }

  /** @internal */
  eRemoveUser(user: EGenericType): void {
    this.#users = this.#users.filter((ref) => ref.deref() !== undefined && ref.deref() !== user);
  }

  /**
   * Runs a change to the bounds, or to one bound. The generic types using this parameter then
   * report their raw type, changed or not. With `hold`, they do so only if the change notified,
   * and before its notifications. Internal.
   */
  eChangingBounds<T>(action: () => T, hold: boolean): T {
    const before: [EGenericType, EClassifier][] = [];
    for (const ref of this.#users) {
      const user = ref.deref();
      if (user !== undefined) {
        before.push([user, user.eRawType]);
      }
    }
    const report = (): void => before.forEach(([user, oldRaw]) => user.eReportRawType(oldRaw));
    if (hold) {
      return holdingNotifications(this, action, report);
    }
    const result = action();
    report();
    return result;
  }

  /** @internal */
  protected override eListView(id: number, feature: EStructuralFeature, list: InternalList<unknown>): EList<unknown> {
    if (id !== F.ETYPE_PARAMETER__EBOUNDS) {
      return super.eListView(id, feature, list);
    }
    this.#boundsView ??= new BoundsList(this, list as EListImpl<EGenericType>);
    return this.#boundsView;
  }

  /** @internal */
  override eReleaseContained(feature: EReference, child: BasicEObject): boolean {
    const id = this.eClass().getFeatureID(feature);
    if (id !== F.ETYPE_PARAMETER__EBOUNDS) {
      return super.eReleaseContained(feature, child);
    }
    this.eChangingBounds(() => internalListOf(this, id, feature).basicRemove(child), true);
    return true;
  }
}

/** The bounds list as callers see it: every change goes through `eChangingBounds`. */
class BoundsList implements EList<EGenericType> {
  readonly #owner: ETypeParameter;
  readonly #list: EListImpl<EGenericType>;

  constructor(owner: ETypeParameter, list: EListImpl<EGenericType>) {
    this.#owner = owner;
    this.#list = list;
  }

  #change<T>(action: () => T): T {
    return this.#owner.eChangingBounds(action, true);
  }

  get size(): number {
    return this.#list.size;
  }

  get(index: number): EGenericType {
    return this.#list.get(index);
  }

  contains(value: EGenericType): boolean {
    return this.#list.contains(value);
  }

  indexOf(value: EGenericType): number {
    return this.#list.indexOf(value);
  }

  toArray(): EGenericType[] {
    return this.#list.toArray();
  }

  [Symbol.iterator](): Iterator<EGenericType> {
    return this.#list[Symbol.iterator]();
  }

  add(value: EGenericType): boolean {
    return this.#change(() => this.#list.add(value));
  }

  addAt(index: number, value: EGenericType): void {
    this.#change(() => this.#list.addAt(index, value));
  }

  addAll(values: Iterable<EGenericType>): boolean {
    return this.#change(() => this.#list.addAll(values));
  }

  addAllAt(index: number, values: Iterable<EGenericType>): boolean {
    return this.#change(() => this.#list.addAllAt(index, values));
  }

  set(index: number, value: EGenericType): EGenericType {
    return this.#change(() => this.#list.set(index, value));
  }

  remove(value: EGenericType): boolean {
    return this.#change(() => this.#list.remove(value));
  }

  removeAt(index: number): EGenericType {
    return this.#change(() => this.#list.removeAt(index));
  }

  removeAll(values: Iterable<EGenericType>): boolean {
    return this.#change(() => this.#list.removeAll(values));
  }

  move(newPosition: number, oldPosition: number): EGenericType {
    return this.#change(() => this.#list.move(newPosition, oldPosition));
  }

  clear(): void {
    this.#change(() => this.#list.clear());
  }
}

/** Type parameters whose bounds are being read, so a parameter bounded by itself ends. */
const readingBounds = new Set<ETypeParameter>();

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

  /** Whether `value` is an instance of this type's raw type. */
  isInstance(value: unknown): boolean {
    return this.eRawType?.isInstance(value) ?? false;
  }

  override eInvoke(operation: EOperation, args?: readonly unknown[] | null): unknown {
    return invokeEcore(this, operation, args ?? []);
  }

  get hasTypeArguments(): boolean {
    return this.eSlotItems(F.EGENERIC_TYPE__ETYPE_ARGUMENTS).length > 0;
  }

  /**
   * The raw type is kept, as in Java EMF, and worked out again only when this type's classifier
   * or type parameter is set, when the parameter's bounds change, and when a typed element takes
   * this as its generic type. Joining or leaving a super type or exception list, or leaving a
   * typed element, keeps it (`generics/raw-type-by-holder`, `generics/raw-type-in-type-lists`).
   */
  #raw: EClassifier | null = null;

  /** The classifier this type erases to. */
  get eRawType(): EClassifier {
    return (this.#raw ??= this.#erasure());
  }

  /**
   * Works the raw type out again and returns it. Internal.
   * @internal
   */
  eRefreshRawType(): EClassifier {
    return (this.#raw = this.#erasure());
  }

  /**
   * As recorded in `generics/type-parameter-bounds`. Without a type parameter: the classifier,
   * or `EJavaObject` for a wildcard. With one: the raw type of its first bound that fits where
   * this type is held, which is a data type in an attribute, a class in a reference or among
   * super types, and anything elsewhere. Failing that, `EObject` in a reference and `EJavaObject`
   * elsewhere.
   */
  #erasure(): EClassifier {
    const ecore = this.eClass().ePackage as EPackage;
    const parameter = this.eTypeParameter;
    if (parameter === null) {
      return this.eClassifier ?? (ecore.getEClassifier("EJavaObject") as EClassifier);
    }
    const holder = this.eContainer();
    const wantsClass = holder instanceof EReference || holder instanceof EClass;
    const wantsDataType = holder instanceof EAttribute;
    if (!readingBounds.has(parameter)) {
      readingBounds.add(parameter);
      try {
        for (const bound of parameter.eBoundItems()) {
          const raw = bound.eRawType;
          if (wantsClass ? raw instanceof EClass : !wantsDataType || raw instanceof EDataType) {
            return raw;
          }
        }
      } finally {
        readingBounds.delete(parameter);
      }
    }
    return ecore.getEClassifier(holder instanceof EReference ? "EObject" : "EJavaObject") as EClassifier;
  }

  /**
   * The raw type may have changed from `oldRaw`: reports it (a touch when it did not), and when
   * it did, whatever holds this type follows. Internal.
   * @internal
   */
  eReportRawType(oldRaw: EClassifier): void {
    const newRaw = this.eRefreshRawType();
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
  }

  /**
   * A classifier proxy resolves in every place that states this type at once: `eClassifier`, the
   * raw type, and the holder's `eType` or entry in a classifier list. Each sends its own
   * `RESOLVE`, in that order. Java EMF resolves only the place that was asked and leaves the
   * others holding the proxy (`generics/proxy-types`); this is deviation D4.
   *
   * The holder resolved the proxy and is about to report it: this type follows first. Internal.
   * @internal
   */
  eResolveClassifier(proxy: EClassifier, target: EClassifier): void {
    if (this.eClassifier !== proxy) {
      return;
    }
    void this.eRawType;
    internalSlotsOf(this)[F.EGENERIC_TYPE__ECLASSIFIER] = target;
    const classifier = this.eClass().getEStructuralFeature(F.EGENERIC_TYPE__ECLASSIFIER) as EStructuralFeature;
    notify(this, EventType.RESOLVE, classifier, proxy, target, NO_INDEX, false, true);
    this.#resolveRaw(proxy, target);
  }

  #resolveRaw(proxy: EClassifier, target: EClassifier): void {
    if (this.#raw === proxy) {
      this.#raw = target;
      const rawType = this.eClass().getEStructuralFeature(F.EGENERIC_TYPE__ERAW_TYPE) as EStructuralFeature;
      notify(this, EventType.RESOLVE, rawType, proxy, target, NO_INDEX, false, true);
    }
  }

  /**
   * `eClassifier` is about to be resolved: the raw type is worked out while it is still the proxy.
   * @internal
   */
  override eResolving(id: number): void {
    if (id === F.EGENERIC_TYPE__ECLASSIFIER) {
      void this.eRawType;
    }
  }

  /**
   * `eClassifier` was resolved: the raw type follows, then whatever holds this type.
   * @internal
   */
  override eResolved(id: number, _index: number, proxy: BasicEObject, target: BasicEObject): void {
    if (id !== F.EGENERIC_TYPE__ECLASSIFIER) {
      return;
    }
    this.#resolveRaw(proxy as EClassifier, target as EClassifier);
    const holder = this.eContainer();
    if (holder instanceof ETypedElement && holder.eGenericType === this) {
      holder.eTypeResolved(proxy as EClassifier, target as EClassifier);
    } else if (holder instanceof EClass || holder instanceof EOperation) {
      const lists = holder.eTypeLists();
      if (this.eContainmentFeature() === lists.genericFeature) {
        lists.resolved(this, proxy as EClassifier, target as EClassifier);
      }
    }
  }

  protected override eDerivedGet(id: number, feature: EStructuralFeature): unknown {
    return id === F.EGENERIC_TYPE__ERAW_TYPE ? this.eRawType : super.eDerivedGet(id, feature);
  }

  /**
   * Changing the classifier or type parameter also reports the raw type, and when that changed,
   * whatever holds this type follows.
   * @internal
   */
  protected override eCustomSet(id: number, feature: EStructuralFeature, value: unknown): boolean {
    if (id !== F.EGENERIC_TYPE__ECLASSIFIER && id !== F.EGENERIC_TYPE__ETYPE_PARAMETER) {
      return false;
    }
    if ((this.eSlot(id) ?? null) === value) {
      return false;
    }
    const change = (): void => {
      const oldRaw = this.eRawType;
      if (id === F.EGENERIC_TYPE__ETYPE_PARAMETER) {
        this.eTypeParameter?.eRemoveUser(this);
        (value as ETypeParameter | null)?.eAddUser(this);
      }
      setSingle(this, id, feature, value);
      this.eReportRawType(oldRaw);
    };
    // A bound's change is followed by the generic types that use its type parameter.
    const bounded = this.eContainer();
    if (bounded instanceof ETypeParameter) {
      bounded.eChangingBounds(change, false);
    } else {
      change();
    }
    return true;
  }
}

// -----------------------------------------------------------------------------------------------
// Typed elements

/**
 * Resolves a typed element's `eType` in place when its target can be found without loading: in a
 * resource the element's resource set holds, or in a registered package. Set by the resource set
 * module, which owns resolution. Internal.
 */
let typeResolver: ((element: ETypedElement) => void) | null = null;

/** Installs the resolver {@link ETypedElement.eResolvedType} uses. Internal. */
export function internalSetTypeResolver(resolver: (element: ETypedElement) => void): void {
  typeResolver = resolver;
}

export class ETypedElement extends ENamedElement {
  /**
   * The type, resolved in place first when it is a proxy that can be found without loading, as Java
   * EMF resolves a type wherever it needs one: for a default value, an unset value, a set or a save
   * (`proxies/registered-package-types`). A proxy that cannot be found is returned as it is.
   * Internal: `eType` and `eGet` never resolve.
   */
  eResolvedType(): EClassifier | null {
    const type = this.eType;
    if (type === null || !type.eIsProxy()) {
      return type;
    }
    typeResolver?.(this);
    return this.eType;
  }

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

  /** Whether this is a feature map: a many-valued attribute whose values are feature map entries. */
  get isFeatureMap(): boolean {
    const type = this.eSlot(F.ETYPED_ELEMENT__ETYPE) as EClassifier | null | undefined;
    return type != null && type.instanceClassName === FEATURE_MAP_ENTRY_CLASS && this.many;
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
  override eIsSet(featureOrName: FeatureRef): boolean {
    const feature = featureOf(this, featureOrName);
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
   * @internal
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
      const oldRaw = generic.eRawType;
      detachFromContainer(generic);
      internalSetContainer(generic, this, genericFeature);
      // Where a type is held can change what it erases to; that is reported first.
      const newRaw = generic.eRefreshRawType();
      if (oldRaw !== newRaw) {
        const rawType = generic.eClass().getEStructuralFeature(F.EGENERIC_TYPE__ERAW_TYPE) as EStructuralFeature;
        notify(generic, EventType.SET, rawType, oldRaw, newRaw, NO_INDEX, true);
        this.eSyncType(newRaw);
      }
    }
    if (oldGeneric !== null) {
      internalSetContainer(oldGeneric, null, null);
    }
    slots[F.ETYPED_ELEMENT__EGENERIC_TYPE] = generic;
    notify(this, EventType.SET, feature, oldGeneric, generic, NO_INDEX, true);
    this.eSyncType(generic?.eRawType ?? null);
    return true;
  }

  /**
   * `eType` is about to be resolved: the generic type follows first (deviation D4).
   * @internal
   */
  override eResolving(id: number, _index: number, proxy: BasicEObject, target: BasicEObject): void {
    if (id === F.ETYPED_ELEMENT__ETYPE) {
      this.eGenericType?.eResolveClassifier(proxy as EClassifier, target as EClassifier);
    }
  }

  /**
   * The generic type's classifier was resolved: `eType` follows (deviation D4). Internal.
   * @internal
   */
  eTypeResolved(proxy: EClassifier, target: EClassifier): void {
    if (this.eType === proxy) {
      internalSlotsOf(this)[F.ETYPED_ELEMENT__ETYPE] = target;
      notify(this, EventType.RESOLVE, this.eClass().getEStructuralFeature(F.ETYPED_ELEMENT__ETYPE) as EStructuralFeature, proxy, target, NO_INDEX, false, true);
    }
  }

  /**
   * Sets `eType` to follow the generic type, notifying only when it changes. Internal.
   * @internal
   */
  eSyncType(type: EClassifier | null): void {
    const oldType = this.eType;
    if (oldType !== type) {
      internalSlotsOf(this)[F.ETYPED_ELEMENT__ETYPE] = type;
      notify(this, EventType.SET, this.eClass().getEStructuralFeature(F.ETYPED_ELEMENT__ETYPE) as EStructuralFeature, oldType, type, NO_INDEX, true);
    }
  }

  /** @internal */
  override eReleaseContained(feature: EReference, child: BasicEObject): boolean {
    if (this.eClass().getFeatureID(feature) === F.ETYPED_ELEMENT__EGENERIC_TYPE && this.eGenericType === child) {
      this.eReleaseGenericType();
      return true;
    }
    return super.eReleaseContained(feature, child);
  }

  /**
   * Gives up the generic type because another element takes it: type first, then generic type. Internal.
   * @internal
   */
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

  /** This feature's ID in its containing class, or -1. */
  get featureID(): number {
    return this.eContainingClass?.getFeatureID(this) ?? -1;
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

  /**
   * The type as a data type, resolved in place first when it is a proxy that can be found without
   * loading (see {@link ETypedElement.eResolvedType}). Reading the derived feature with `eGet` does
   * not resolve, as recorded on Java EMF (`proxies/registered-package-types`).
   */
  get eAttributeType(): EDataType | null {
    const type = this.eResolvedType();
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
      const type = this.eType;
      return type instanceof EDataType ? type : null;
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

  /** The attributes that tell this reference's objects apart; with any, paths name its objects by them. */
  get eKeys(): EList<EAttribute> {
    return this.eGet("eKeys") as EList<EAttribute>;
  }

  /** The type as a class, resolved in place first as {@link EAttribute.eAttributeType} is. */
  get eReferenceType(): EClass | null {
    const type = this.eResolvedType();
    return type instanceof EClass ? type : null;
  }

  get defaultValue(): null {
    return null;
  }

  protected override eDerivedGet(id: number, feature: EStructuralFeature): unknown {
    switch (id) {
      case F.EREFERENCE__CONTAINER:
        return this.container;
      case F.EREFERENCE__EREFERENCE_TYPE: {
        const type = this.eType;
        return type instanceof EClass ? type : null;
      }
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

  get eParameters(): EList<EParameter> {
    return this.eGet("eParameters") as EList<EParameter>;
  }

  /**
   * The parameters, read without creating the list. Internal.
   * @internal
   */
  eParameterItems(): readonly EParameter[] {
    return this.eSlotItems<EParameter>(F.EOPERATION__EPARAMETERS);
  }

  /** This operation's ID in its containing class, or -1. */
  get operationID(): number {
    return this.eContainingClass?.getOperationID(this) ?? -1;
  }

  /**
   * Whether this operation overrides `other`: the same name and parameter types, declared by
   * `other`'s class or a subtype of it. An operation overrides itself.
   */
  isOverrideOf(other: EOperation): boolean {
    const mine = this.eContainingClass;
    const theirs = other.eContainingClass;
    if (mine === null || theirs === null || !theirs.isSuperTypeOf(mine) || this.name !== other.name) {
      return false;
    }
    const a = this.eParameterItems();
    const b = other.eParameterItems();
    return a.length === b.length && a.every((parameter, i) => parameter.eType === (b[i] as EParameter).eType);
  }

  /**
   * The two lists `eExceptions` and `eGenericExceptions`, which stay in step. Internal.
   * @internal
   */
  eTypeLists(): TypeLists {
    return typeLists(this, F.EOPERATION__EEXCEPTIONS, F.EOPERATION__EGENERIC_EXCEPTIONS, (generic) => generic.eRawType);
  }

  /** @internal */
  protected override eListView(id: number, feature: EStructuralFeature, list: InternalList<unknown>): EList<unknown> {
    if (id === F.EOPERATION__EEXCEPTIONS) {
      return this.eTypeLists().plainView;
    }
    return id === F.EOPERATION__EGENERIC_EXCEPTIONS ? this.eTypeLists().genericView : super.eListView(id, feature, list);
  }

  /** @internal */
  override eResolving(id: number, index: number, proxy: BasicEObject, target: BasicEObject): void {
    if (id === F.EOPERATION__EEXCEPTIONS) {
      this.eTypeLists().resolving(index, proxy, target);
    } else {
      super.eResolving(id, index, proxy, target);
    }
  }

  /** @internal */
  override eReleaseContained(feature: EReference, child: BasicEObject): boolean {
    return this.eClass().getFeatureID(feature) === F.EOPERATION__EGENERIC_EXCEPTIONS
      ? this.eTypeLists().release(child as EGenericType)
      : super.eReleaseContained(feature, child);
  }

  override eIsSet(featureOrName: FeatureRef): boolean {
    const feature = featureOf(this, featureOrName);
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
      throw unsupported("the object is frozen: it belongs to a registered package or a read-only resource");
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
    internalSetContainer(generic, this.owner, this.genericFeature);
    const plain = this.plainOf(generic);
    this.plain.rawInsert(index, plain);
    notify(this.owner, EventType.ADD, this.plainFeature, null, plain, index, false);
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

  /** The classifier list is about to replace a proxy: the generic type follows first (deviation D4). */
  resolving(index: number, proxy: BasicEObject, target: BasicEObject): void {
    this.generic.get(index).eResolveClassifier(proxy as EClassifier, target as EClassifier);
  }

  /** A generic type's classifier was resolved: its classifier entry follows (deviation D4). */
  resolved(generic: EGenericType, proxy: EClassifier, target: EClassifier): void {
    const index = this.generic.indexOf(generic);
    if (index >= 0 && this.plain.get(index) === proxy) {
      this.plain.basicResolve(index, target);
    }
  }

  /** Clearing empty lists, through either list, reports on the generic list, as recorded. */
  clearEmpty(): void {
    notify(this.owner, EventType.REMOVE_MANY, this.genericFeature, [], null, NO_INDEX, true);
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
      if (this.contains(value)) {
        throw illegalArgument("the list is unique and already contains the value");
      }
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
      this.lists.clearEmpty();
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
      internalSetContainer(value, owner, genericFeature);
      const classifier = this.lists.plainOf(value);
      plain.rawInsert(index + k, classifier);
      notify(owner, EventType.ADD, plainFeature, null, classifier, index + k, false);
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
      // As recorded: both lists report a touch, the classifier list first, with its position.
      const same = plain.get(index);
      notify(owner, EventType.SET, plainFeature, same, same, index, true, true);
      notify(owner, EventType.SET, genericFeature, old, value, index, true, true);
      return old;
    }
    if (this.contains(value)) {
      throw illegalArgument("the list is unique and already contains the value");
    }
    detachFromContainer(value);
    internalSetContainer(value, owner, genericFeature);
    const oldPlain = plain.rawRemoveAt(index);
    const newPlain = this.lists.plainOf(value);
    plain.rawInsert(index, newPlain);
    // As recorded: this SET carries no position, reports wasSet as false, and is not a touch
    // even when both generic types stand for the same classifier.
    notify(owner, EventType.SET, plainFeature, oldPlain, newPlain, NO_INDEX, false);
    generic.rawRemoveAt(index);
    internalSetContainer(old, null, null);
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
    const classifier = plain.rawRemoveAt(oldPosition);
    plain.rawInsert(newPosition, classifier);
    notify(owner, EventType.MOVE, plainFeature, oldPosition, classifier, newPosition, true, touch);
    return value;
  }

  clear(): void {
    this.lists.checkWritable();
    if (this.size === 0) {
      this.lists.clearEmpty();
    } else if (this.size === 1) {
      this.lists.removeAt(0);
    } else {
      this.lists.removeMany([...this.toArray().keys()], false);
    }
  }
}

// -----------------------------------------------------------------------------------------------
// eInvoke on Ecore's own objects (`operations/invoke-ecore`)

/**
 * Invokes one of Ecore's operations on a metaobject, as Java EMF does:
 *
 * - An operation that Ecore does not declare is refused.
 * - An operation that is not one of the object's class is refused, as a dynamic object refuses
 *   it. Java EMF runs whichever operation of the object's class has the same number, by accident
 *   (`operations/invoke-ecore`); this is deviation D5.
 * - Missing arguments are `IndexOutOfBounds`, arguments of the wrong kind `WrongType`, and extra
 *   arguments are ignored.
 */
function invokeEcore(self: BasicEObject, operation: EOperation, args: readonly unknown[]): unknown {
  const eClass = self.eClass();
  const declaring = operation.eContainingClass;
  if (declaring === null || declaring.ePackage !== eClass.ePackage) {
    throw illegalArgument(`operation '${operation.name}' cannot be invoked on a '${eClass.name}'`);
  }
  if (eClass.getOperationID(operation) < 0) {
    throw illegalArgument(`operation '${operation.name}' is not an operation of class '${eClass.name}'`);
  }
  const found = operation;
  const arg = <T>(index: number, check: (value: unknown) => boolean): T => {
    if (index >= args.length) {
      throw indexOutOfBounds(index, args.length);
    }
    const value = args[index];
    if (!check(value)) {
      throw value === null || value === undefined
        ? illegalArgument(`argument ${index} of '${found.name}' is null`) // Java EMF: a NullPointerException.
        : wrongType(`argument ${index} of '${found.name}' has the wrong type`);
    }
    return value as T;
  };
  const text = (value: unknown): boolean => typeof value === "string";
  const integer = (value: unknown): boolean => typeof value === "number" && Number.isInteger(value);
  const any = (): boolean => true;
  const is =
    (ctor: abstract new (...ctorArgs: never[]) => unknown) =>
    (value: unknown): boolean =>
      value instanceof ctor;
  const parameters = found.eParameterItems().map((parameter) => parameter.eType?.name);
  const key = `${found.eContainingClass?.name}.${found.name}(${parameters.join(",")})`;
  switch (key) {
    case "EModelElement.getEAnnotation(EString)":
      return (self as EModelElement).getEAnnotation(arg(0, (value) => value === null || text(value)));
    case "EPackage.getEClassifier(EString)":
      return (self as EPackage).getEClassifier(arg<string>(0, text));
    case "EClassifier.isInstance(EJavaObject)":
      return (self as EClassifier).isInstance(arg(0, any));
    case "EClassifier.getClassifierID()":
      return (self as EClassifier).classifierID;
    case "EClass.isSuperTypeOf(EClass)":
      return (self as EClass).isSuperTypeOf(arg(0, is(EClass)));
    case "EClass.getFeatureCount()":
      return (self as EClass).featureCount;
    case "EClass.getEStructuralFeature(EInt)":
      return (self as EClass).getEStructuralFeature(arg<number>(0, integer));
    case "EClass.getEStructuralFeature(EString)":
      return (self as EClass).getEStructuralFeature(arg<string>(0, text));
    case "EClass.getFeatureID(EStructuralFeature)":
      return (self as EClass).getFeatureID(arg(0, is(EStructuralFeature)));
    case "EClass.getOperationCount()":
      return (self as EClass).operationCount;
    case "EClass.getEOperation(EInt)":
      return (self as EClass).getEOperation(arg<number>(0, integer));
    case "EClass.getOperationID(EOperation)":
      return (self as EClass).getOperationID(arg(0, is(EOperation)));
    case "EClass.getOverride(EOperation)":
      return (self as EClass).getOverride(arg(0, is(EOperation)));
    case "EClass.getFeatureType(EStructuralFeature)":
      return (self as EClass).getFeatureType(arg(0, is(EStructuralFeature)));
    case "EEnum.getEEnumLiteral(EString)":
      return (self as EEnum).getEEnumLiteral(arg<string>(0, text));
    case "EEnum.getEEnumLiteral(EInt)":
      return (self as EEnum).getEEnumLiteral(arg<number>(0, integer));
    case "EEnum.getEEnumLiteralByLiteral(EString)":
      return (self as EEnum).getEEnumLiteralByLiteral(arg<string>(0, text));
    case "EFactory.create(EClass)":
      return (self as EFactory).create(arg(0, is(EClass)));
    case "EFactory.createFromString(EDataType,EString)":
      return (self as EFactory).createFromString(arg(0, is(EDataType)), arg(1, (value) => value === null || text(value)));
    case "EFactory.convertToString(EDataType,EJavaObject)":
      return (self as EFactory).convertToString(arg(0, is(EDataType)), arg(1, any));
    case "EOperation.getOperationID()":
      return (self as EOperation).operationID;
    case "EOperation.isOverrideOf(EOperation)":
      return (self as EOperation).isOverrideOf(arg(0, is(EOperation)));
    case "EStructuralFeature.getFeatureID()":
      return (self as EStructuralFeature).featureID;
    case "EStructuralFeature.getContainerClass()":
      // A Java class on Java EMF, and null there too for a feature of a dynamic class.
      return null;
    case "EGenericType.isInstance(EJavaObject)":
      return (self as EGenericType).isInstance(arg(0, any));
    default:
      throw unsupported(`operation '${key}' has no behavior`);
  }
}
