import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  BasicEObject,
  EcorePackage,
  globalRegistry,
  PackageRegistry,
  SapwoodError,
  type EClass,
  type EFactory,
  type EOperation,
} from "../src/index.js";
import { loadTree, type TreeNode } from "./conformance/tree.js";

// What Java EMF does is recorded in the operations scenarios. These tests cover Sapwood's own
// side (docs/decisions/0013): behavior on a subclass, and the cases where Java EMF throws a
// NullPointerException, and deviation D5: an operation of another class is refused.

const path = fileURLToPath(new URL("../../../conformance/metamodels/shapes.json", import.meta.url));
const shapes = loadTree(JSON.parse(readFileSync(path, "utf8")) as TreeNode, new PackageRegistry(globalRegistry));
const eClass = (name: string): EClass => shapes.getEClassifier(name) as EClass;
const operation = (owner: EClass, name: string): EOperation =>
  [...owner.eOperations].find((candidate) => candidate.name === name) as EOperation;
const ecoreClass = (name: string): EClass => EcorePackage.getEClassifier(name) as EClass;

function kindOf(action: () => unknown): string {
  try {
    action();
  } catch (e) {
    return e instanceof SapwoodError ? e.kind : String(e);
  }
  return "none";
}

/** A circle with behavior: what generated code will look like. */
class Circle extends BasicEObject {
  protected override eDerivedInvoke(id: number, op: EOperation, args: readonly unknown[]): unknown {
    switch (this.eClass().getEOperation(id)?.name) {
      case "area":
        return Math.PI * (this.eGet("size") as number) ** 2;
      case "grow":
        this.eSet("size", (this.eGet("size") as number) + (args[0] as number));
        return null;
      case "scale":
        throw new RangeError("cannot scale");
      default:
        return super.eDerivedInvoke(id, op, args);
    }
  }
}

describe("eInvoke", () => {
  const circle = eClass("Circle");
  const shape = eClass("Shape");

  it("runs the behavior a subclass gives an operation", () => {
    const object = new Circle(circle);
    object.eSet("size", 1);
    expect(object.eInvoke(operation(circle, "area"))).toBeCloseTo(Math.PI);
    expect(object.eInvoke(operation(circle, "grow"), [2])).toBeNull();
    expect(object.eGet("size")).toBe(3);
    // The inherited operation has its own ID; the subclass decides what runs for it.
    expect(object.eInvoke(operation(shape, "area"), null)).toBeCloseTo(Math.PI * 9);
  });

  it("leaves operations without behavior unsupported, and refuses those of other classes", () => {
    const object = new Circle(circle);
    expect(kindOf(() => object.eInvoke(operation(shape, "describe"), ["a", 1]))).toBe("Unsupported");
    expect(kindOf(() => object.eInvoke(operation(eClass("Square"), "label")))).toBe("IllegalArgument");
  });

  it("throws what the behavior throws, without wrapping it", () => {
    expect(() => new Circle(circle).eInvoke(operation(shape, "scale"), [2])).toThrow(RangeError);
  });

  it("refuses, on Ecore's objects, what Java EMF answers with a NullPointerException", () => {
    const isSuperTypeOf = operation(ecoreClass("EClass"), "isSuperTypeOf");
    expect(kindOf(() => circle.eInvoke(isSuperTypeOf, [null]))).toBe("IllegalArgument");
    expect(kindOf(() => circle.eInvoke(isSuperTypeOf, null))).toBe("IndexOutOfBounds");
    expect(kindOf(() => circle.eInvoke(operation(ecoreClass("EObject"), "eInvoke"), []))).toBe("IllegalArgument");
  });

  it("refuses, on Ecore's objects, an operation of another class (deviation D5)", () => {
    // Java EMF runs the operation of EClass that has the same number: getClassifierID for eResource.
    expect(kindOf(() => circle.eInvoke(operation(ecoreClass("EObject"), "eResource"), []))).toBe("IllegalArgument");
    expect(kindOf(() => circle.eInvoke(operation(ecoreClass("EEnum"), "getEEnumLiteral"), ["x"]))).toBe("IllegalArgument");
    // An inherited operation is one of the class's own.
    expect(circle.eInvoke(operation(ecoreClass("EModelElement"), "getEAnnotation"), ["none"])).toBeNull();
  });

  it("creates only classes of the factory's own package", () => {
    const ecoreFactory = EcorePackage.eGet("eFactoryInstance") as EFactory;
    expect(kindOf(() => ecoreFactory.create(circle))).toBe("IllegalArgument");
    expect(ecoreFactory.create(ecoreClass("EClass")).eClass()).toBe(ecoreClass("EClass"));
    const factory = shapes.eGet("eFactoryInstance") as EFactory;
    expect(factory.create(circle).eClass()).toBe(circle);
    expect(kindOf(() => factory.create(shape))).toBe("IllegalArgument");
  });
});
