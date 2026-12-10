import { internalListOf, internalSetContainer, internalSetEClass, internalSlotsOf, type BasicEObject } from "../eobject.js";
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
import type { ClassSpec, FeatureSpec, PackageSpec, TypedSpec } from "./spec.js";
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
    internalListOf(owner, id, listFeature).bootstrapPush(value);
    if (contain) {
      internalSetContainer(value, owner, listFeature as EReference);
    }
  };
  const setTyped = (object: BasicEObject, t: TypedSpec): void => {
    set(object, F.ENAMED_ELEMENT__NAME, t.name);
    if (t.type !== undefined) {
      set(object, F.ETYPED_ELEMENT__ETYPE, classifier(t.type));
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
    if (c.kind === "datatype") {
      set(object, F.EDATA_TYPE__SERIALIZABLE, c.serializable);
      continue;
    }
    set(object, F.ECLASS__ABSTRACT, c.abstract);
    set(object, F.ECLASS__INTERFACE, c.interface);
    for (const superType of c.superTypes ?? []) {
      push(object, F.ECLASS__ESUPER_TYPES, feature("EClass", "eSuperTypes"), classifier(superType), false);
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
