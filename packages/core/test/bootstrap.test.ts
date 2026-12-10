import { describe, expect, it } from "vitest";
import { EClass, EcorePackage, ECORE_NS_URI, globalRegistry, SapwoodError } from "../src/index.js";
import * as F from "../src/ecore/feature-ids.js";

const ecoreClass = (name: string): EClass => EcorePackage.getEClassifier(name) as EClass;

describe("Ecore bootstrap", () => {
  it("is an instance of itself", () => {
    const eClass = ecoreClass("EClass");
    expect(eClass.eClass()).toBe(eClass);
    expect(EcorePackage.eClass()).toBe(ecoreClass("EPackage"));
    expect(eClass.eContainer()).toBe(EcorePackage);
  });

  it("is registered under its namespace URI", () => {
    expect(globalRegistry.getEPackage(ECORE_NS_URI)).toBe(EcorePackage);
    expect(globalRegistry.getEObject(`${ECORE_NS_URI}#//EClass/eSuperTypes`)).toBe(
      ecoreClass("EClass").getEStructuralFeature("eSuperTypes"),
    );
  });

  it("reads its own structure reflectively", () => {
    const eClass = ecoreClass("EClass");
    expect(eClass.eGet("name")).toBe("EClass");
    expect(ecoreClass("EReference").eAllSuperTypes.map((c) => c.name)).toEqual([
      "EModelElement",
      "ENamedElement",
      "ETypedElement",
      "EStructuralFeature",
    ]);
    const upperBound = ecoreClass("ETypedElement").getEStructuralFeature("upperBound");
    expect(upperBound?.defaultValue).toBe(1);
  });

  it("matches the generated feature ID constants", () => {
    const check = (className: string, featureName: string, id: number): void => {
      const eClass = ecoreClass(className);
      expect(eClass.getFeatureID(eClass.getEStructuralFeature(featureName)!)).toBe(id);
    };
    check("EClass", "eStructuralFeatures", F.ECLASS__ESTRUCTURAL_FEATURES);
    check("EReference", "eOpposite", F.EREFERENCE__EOPPOSITE);
    check("EAttribute", "iD", F.EATTRIBUTE__ID);
    expect(ecoreClass("EClass").featureCount).toBe(F.ECLASS_FEATURE_COUNT);
  });

  it("carries generic types, type parameters and annotations", () => {
    const at = (fragment: string) => globalRegistry.getEObject(`${ECORE_NS_URI}#${fragment}`);
    const instanceClass = ecoreClass("EClassifier").getEStructuralFeature("instanceClass")!;
    const generic = at("//EClassifier/instanceClass/@eGenericType");
    expect(generic).toBe(instanceClass.eGenericType);
    expect(generic?.eGet("eClassifier")).toBe(EcorePackage.getEClassifier("EJavaClass"));
    expect(instanceClass.eType).toBe(EcorePackage.getEClassifier("EJavaClass"));
    expect(instanceClass.eIsSet("eType")).toBe(false);
    expect(at("//EClassifier/instanceClass/@eGenericType/@eTypeArguments.0")?.eIsSet("eClassifier")).toBe(false);
    expect(at("//EEList/E")?.eClass().name).toBe("ETypeParameter");
    const annotation = at("//EAttribute/%http:%2F%2Fwww.eclipse.org%2Femf%2F2002%2FEcore%");
    expect(annotation?.eGet("source")).toBe(ECORE_NS_URI);
    expect(at("//EAttribute/%http:%2F%2Fwww.eclipse.org%2Femf%2F2002%2FEcore%/@details.0")?.eGet("value")).toBe("ConsistentTransient");
    expect(ecoreClass("EAttribute").getEStructuralFeature("iD")!.eIsSet("eType")).toBe(true);
  });

  it("is frozen", () => {
    expect(() => ecoreClass("EClass").eSet("name", "Other")).toThrow(SapwoodError);
  });
});
