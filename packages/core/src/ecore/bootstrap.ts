import { BasicEObject, internalListOf, internalSetContainer, internalSetEClass, internalSlotsOf } from "../eobject.js";
import type { EListImpl } from "../elist.js";
import * as F from "./feature-ids.js";
import {
  EAnnotation,
  EAttribute,
  EClass,
  EClassifier,
  EDataType,
  EEnum,
  EEnumLiteral,
  EFactory,
  EGenericType,
  EModelElement,
  EOperation,
  EPackage,
  EParameter,
  EReference,
  EStructuralFeature,
  ETypeParameter,
} from "./metaobjects.js";
import type { AnnotationSpec, ClassSpec, FeatureSpec, GenericTypeSpec, PackageSpec, TypedSpec } from "./spec.js";
import { ECORE_SPEC } from "./table.js";

type MetaConstructor = new (eClass: EClass | null, slotCount?: number) => BasicEObject;

/** The TypeScript class that implements each Ecore class. */
export const ECORE_CONSTRUCTORS: Readonly<Record<string, MetaConstructor>> = {
  EAnnotation,
  EAttribute,
  EClass,
  EDataType,
  EEnum,
  EEnumLiteral,
  EFactory,
  EGenericType,
  EModelElement,
  EOperation,
  EPackage,
  EParameter,
  EReference,
  ETypeParameter,
};

/**
 * Builds the Ecore package from its spec. The metaobjects are wired by writing slots directly:
 * the reflective API needs a working metamodel, and this is where it comes from. Afterwards the
 * package behaves like any other: `EClass.eClass() === EClass`.
 */
export function bootstrapEcore(spec: PackageSpec = ECORE_SPEC): EPackage {
  const classSpecs = new Map<string, ClassSpec>();
  for (const c of spec.classifiers) {
    if (c.kind === "class") {
      classSpecs.set(c.name, c);
    }
  }
  const featureCount = (className: string): number => allFeatureNames(className, classSpecs).length;
  const make = <T extends BasicEObject>(ctor: new (eClass: EClass | null, slotCount?: number) => T, className: string): T => {
    const object = new ctor(null, featureCount(className));
    pending.push([object, className]);
    return object;
  };
  const pending: [BasicEObject, string][] = [];

  // 1. Create every metaobject, with slots sized for its class but no class yet.
  const pkg = make(EPackage, "EPackage");
  const classifiers = new Map<string, EClassifier>();
  const features = new Map<string, EStructuralFeature>();
  for (const c of spec.classifiers) {
    if (c.kind === "class") {
      classifiers.set(c.name, make(EClass, "EClass"));
      for (const f of c.features) {
        features.set(`${c.name}.${f.name}`, f.kind === "attribute" ? make(EAttribute, "EAttribute") : make(EReference, "EReference"));
      }
    } else {
      classifiers.set(c.name, make(EDataType, "EDataType"));
    }
  }

  // 2. Give every object its class.
  for (const [object, className] of pending) {
    internalSetEClass(object, classifiers.get(className) as EClass);
  }

  const feature = (className: string, name: string): EStructuralFeature => features.get(`${className}.${name}`) as EStructuralFeature;
  const classifier = (name: string): EClassifier => {
    const found = classifiers.get(name);
    if (found === undefined) {
      throw new Error(`bootstrap: unknown classifier ${name}`);
    }
    return found;
  };
  const set = (object: BasicEObject, id: number, value: unknown): void => {
    if (value !== undefined) {
      internalSlotsOf(object)[id] = value;
    }
  };
  const push = (owner: BasicEObject, id: number, listFeature: EStructuralFeature, value: BasicEObject, contain: boolean): void => {
    (internalListOf(owner, id, listFeature) as EListImpl<unknown>).bootstrapPush(value);
    if (contain) {
      internalSetContainer(value, owner, listFeature as EReference);
    }
  };
  /** Creates an object after step 2, with its class already known. */
  const late = <T extends BasicEObject>(ctor: new (eClass: EClass | null, slotCount?: number) => T, className: string): T =>
    new ctor(classifier(className) as EClass, featureCount(className));
  // Whether the feature is many comes from the spec: its metaobject may not be filled in yet.
  const contain = (owner: BasicEObject, id: number, ownerClass: string, featureName: string, value: BasicEObject): void => {
    const containment = feature(ownerClass, featureName);
    const upperBound = classSpecs.get(ownerClass)?.features.find((f) => f.name === featureName)?.upperBound ?? 1;
    if (upperBound !== 1) {
      push(owner, id, containment, value, true);
    } else {
      set(owner, id, value);
      internalSetContainer(value, owner, containment as EReference);
    }
  };
  const genericType = (g: GenericTypeSpec): EGenericType => {
    const object = late(EGenericType, "EGenericType");
    if (g.classifier !== undefined) {
      set(object, F.EGENERIC_TYPE__ECLASSIFIER, classifier(g.classifier));
    }
    for (const argument of g.typeArguments ?? []) {
      contain(object, F.EGENERIC_TYPE__ETYPE_ARGUMENTS, "EGenericType", "eTypeArguments", genericType(argument));
    }
    return object;
  };
  const annotate = (object: BasicEObject, annotations: readonly AnnotationSpec[] | undefined): void => {
    for (const a of annotations ?? []) {
      const annotation = late(EAnnotation, "EAnnotation");
      contain(object, F.EMODEL_ELEMENT__EANNOTATIONS, "EModelElement", "eAnnotations", annotation);
      set(annotation, F.EANNOTATION__SOURCE, a.source);
      for (const [key, value] of a.details) {
        const entry = late(BasicEObject, "EStringToStringMapEntry");
        contain(annotation, F.EANNOTATION__DETAILS, "EAnnotation", "details", entry);
        set(entry, F.ESTRING_TO_STRING_MAP_ENTRY__KEY, key);
        set(entry, F.ESTRING_TO_STRING_MAP_ENTRY__VALUE, value);
      }
    }
  };
  const setTyped = (object: BasicEObject, t: TypedSpec): void => {
    set(object, F.ENAMED_ELEMENT__NAME, t.name);
    if (t.type !== undefined) {
      // Every typed element holds its type as a generic type too, as on Java EMF.
      set(object, F.ETYPED_ELEMENT__ETYPE, classifier(t.type));
      contain(object, F.ETYPED_ELEMENT__EGENERIC_TYPE, "ETypedElement", "eGenericType", genericType({ classifier: t.type }));
    }
    if (t.genericType !== undefined) {
      // The generic type's classifier is also the element's eType (its erasure).
      if (t.genericType.classifier !== undefined) {
        set(object, F.ETYPED_ELEMENT__ETYPE, classifier(t.genericType.classifier));
      }
      contain(object, F.ETYPED_ELEMENT__EGENERIC_TYPE, "ETypedElement", "eGenericType", genericType(t.genericType));
    }
    set(object, F.ETYPED_ELEMENT__ORDERED, t.ordered);
    set(object, F.ETYPED_ELEMENT__UNIQUE, t.unique);
    set(object, F.ETYPED_ELEMENT__LOWER_BOUND, t.lowerBound);
    set(object, F.ETYPED_ELEMENT__UPPER_BOUND, t.upperBound);
  };

  // 3. Fill in the package.
  set(pkg, F.ENAMED_ELEMENT__NAME, spec.name);
  set(pkg, F.EPACKAGE__NS_URI, spec.nsURI);
  set(pkg, F.EPACKAGE__NS_PREFIX, spec.nsPrefix);
  for (const c of spec.classifiers) {
    const object = classifier(c.name);
    push(pkg, F.EPACKAGE__ECLASSIFIERS, feature("EPackage", "eClassifiers"), object, true);
    set(object, F.ENAMED_ELEMENT__NAME, c.name);
    set(object, F.ECLASSIFIER__INSTANCE_CLASS_NAME, c.instanceClassName);
    annotate(object, c.annotations);
    if (c.kind === "datatype") {
      for (const name of c.typeParameters ?? []) {
        const parameter = late(ETypeParameter, "ETypeParameter");
        contain(object, F.ECLASSIFIER__ETYPE_PARAMETERS, "EClassifier", "eTypeParameters", parameter);
        set(parameter, F.ENAMED_ELEMENT__NAME, name);
      }
      set(object, F.EDATA_TYPE__SERIALIZABLE, c.serializable);
      continue;
    }
    set(object, F.ECLASS__ABSTRACT, c.abstract);
    set(object, F.ECLASS__INTERFACE, c.interface);
    for (const superType of c.superTypes ?? []) {
      // A super type is held twice, as a class and as a generic type, like every type.
      push(object, F.ECLASS__ESUPER_TYPES, feature("EClass", "eSuperTypes"), classifier(superType), false);
      contain(object, F.ECLASS__EGENERIC_SUPER_TYPES, "EClass", "eGenericSuperTypes", genericType({ classifier: superType }));
    }
    for (const f of c.features) {
      const object2 = feature(c.name, f.name);
      push(object, F.ECLASS__ESTRUCTURAL_FEATURES, feature("EClass", "eStructuralFeatures"), object2, true);
      setFeature(object2, f);
    }
    for (const o of c.operations ?? []) {
      const operation = make(EOperation, "EOperation");
      internalSetEClass(operation, classifier("EOperation") as EClass);
      push(object, F.ECLASS__EOPERATIONS, feature("EClass", "eOperations"), operation, true);
      setTyped(operation, o);
      for (const p of o.parameters ?? []) {
        const parameter = make(EParameter, "EParameter");
        internalSetEClass(parameter, classifier("EParameter") as EClass);
        push(operation, F.EOPERATION__EPARAMETERS, feature("EOperation", "eParameters"), parameter, true);
        setTyped(parameter, p);
      }
      for (const e of o.exceptions ?? []) {
        push(operation, F.EOPERATION__EEXCEPTIONS, feature("EOperation", "eExceptions"), classifier(e), false);
        contain(operation, F.EOPERATION__EGENERIC_EXCEPTIONS, "EOperation", "eGenericExceptions", genericType({ classifier: e }));
      }
    }
  }

  function setFeature(object: EStructuralFeature, f: FeatureSpec): void {
    setTyped(object, f);
    set(object, F.ESTRUCTURAL_FEATURE__CHANGEABLE, f.changeable);
    set(object, F.ESTRUCTURAL_FEATURE__VOLATILE, f.volatile);
    set(object, F.ESTRUCTURAL_FEATURE__TRANSIENT, f.transient);
    set(object, F.ESTRUCTURAL_FEATURE__DEFAULT_VALUE_LITERAL, f.defaultValueLiteral);
    set(object, F.ESTRUCTURAL_FEATURE__UNSETTABLE, f.unsettable);
    set(object, F.ESTRUCTURAL_FEATURE__DERIVED, f.derived);
    if (f.kind === "attribute") {
      set(object, F.EATTRIBUTE__ID, f.iD);
      return;
    }
    set(object, F.EREFERENCE__CONTAINMENT, f.containment);
    set(object, F.EREFERENCE__RESOLVE_PROXIES, f.resolveProxies);
    if (f.opposite !== undefined) {
      if (f.type === undefined) {
        throw new Error(`bootstrap: ${f.name} has an opposite but no type`);
      }
      set(object, F.EREFERENCE__EOPPOSITE, feature(f.type, f.opposite));
    }
  }

  return pkg;
}

/** Feature names of a class in feature ID order, computed from the spec alone. */
function allFeatureNames(className: string, specs: ReadonlyMap<string, ClassSpec>): string[] {
  const superTypes: string[] = [];
  const visit = (name: string): void => {
    for (const superType of specs.get(name)?.superTypes ?? []) {
      visit(superType);
      if (!superTypes.includes(superType)) {
        superTypes.push(superType);
      }
    }
  };
  visit(className);
  return [...superTypes, className].flatMap((name) => (specs.get(name)?.features ?? []).map((f) => f.name));
}
