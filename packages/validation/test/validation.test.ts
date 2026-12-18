import { describe, expect, it } from "vitest";
import { create, createProxy, EcorePackage, ResourceSet, type EClass, type EList, type EObject, type EPackage } from "@emf-sapwood/core";
import {
  Diagnostician,
  ECORE_DIAGNOSTIC_SOURCE,
  EObjectDiagnosticCode,
  ValidatorRegistry,
  type Diagnostic,
} from "../src/index.js";

// Java EMF's built-in checks are checked against its traces (conformance/scenarios/validation);
// these tests cover what Sapwood adds: constraints written in TypeScript, and messages.

/** A package with a named element, a node that extends it, and a node's children and friend. */
function metamodel(): { element: EClass; node: EClass } {
  const ecore = EcorePackage;
  const make = (name: string): EObject => create(ecore.getEClassifier(name) as EClass);
  const pkg = make("EPackage") as EPackage;
  pkg.eSet("name", "v");
  pkg.eSet("nsURI", "http://sapwood.example/validation-test");
  const element = make("EClass") as EClass;
  element.eSet("name", "Element");
  const node = make("EClass") as EClass;
  node.eSet("name", "Node");
  (node.eGet("eSuperTypes") as EList<EObject>).add(element);
  const feature = (owner: EClass, kind: string, name: string, type: EObject, more: Record<string, unknown> = {}): void => {
    const f = make(kind);
    f.eSet("name", name);
    f.eSet("eType", type);
    Object.entries(more).forEach(([key, value]) => f.eSet(key, value));
    (owner.eGet("eStructuralFeatures") as EList<EObject>).add(f);
  };
  feature(element, "EAttribute", "name", ecore.getEClassifier("EString") as EObject, { lowerBound: 1 });
  feature(node, "EReference", "children", node, { containment: true, upperBound: -1 });
  feature(node, "EReference", "friend", node);
  (pkg.eGet("eClassifiers") as EList<EObject>).add(element);
  (pkg.eGet("eClassifiers") as EList<EObject>).add(node);
  return { element, node };
}

function named(node: EClass, name: string): EObject {
  const object = create(node);
  object.eSet("name", name);
  return object;
}

const summary = (d: Diagnostic): unknown[] => d.children.map((c) => [c.severity, c.source, c.code, c.data]);

describe("validation", () => {
  it("is ok for a valid tree", async () => {
    const { node } = metamodel();
    const root = named(node, "root");
    (root.eGet("children") as EList<EObject>).add(named(node, "child"));
    const result = await new Diagnostician(new ValidatorRegistry()).validate(root);
    expect(result.severity).toBe("ok");
    expect(result.children).toEqual([]);
    expect(result.source).toBe(ECORE_DIAGNOSTIC_SOURCE);
    expect(result.data).toEqual([root]);
  });

  it("runs constraints after the built-in checks, supertypes' first", async () => {
    const { element, node } = metamodel();
    const registry = new ValidatorRegistry();
    registry.addConstraint(node, (object, context) => {
      if (object.eGet("friend") === null) {
        context.warning("A node should have a friend", object.eClass().getEStructuralFeature("friend"));
      }
    }, { source: "test", code: 7 });
    registry.addConstraint(element, (object, context) => {
      if (object.eGet("name") === "bad") {
        context.error("The name must not be 'bad'");
      }
    });
    const root = create(node);
    const child = named(node, "bad");
    (root.eGet("children") as EList<EObject>).add(child);

    const result = await new Diagnostician(registry).validate(root);
    expect(result.severity).toBe("error");
    expect(summary(result)).toEqual([
      ["error", ECORE_DIAGNOSTIC_SOURCE, EObjectDiagnosticCode.MULTIPLICITY, [root, element.getEStructuralFeature("name")]],
      ["warning", "test", 7, [root, node.getEStructuralFeature("friend")]],
      ["error", "sapwood", 0, [child]],
      ["warning", "test", 7, [child, node.getEStructuralFeature("friend")]],
    ]);
    expect(result.children[2]?.message).toBe("The name must not be 'bad'");
  });

  it("takes the severity of the most serious problem", async () => {
    const { node } = metamodel();
    const registry = new ValidatorRegistry();
    const note = (object: EObject, context: { info(message: string): void }) => context.info(`seen ${String(object.eGet("name"))}`);
    registry.addConstraint(node, note);
    expect((await new Diagnostician(registry).validate(named(node, "a"))).severity).toBe("info");
    expect(registry.removeConstraint(node, note)).toBe(true);
    expect(registry.removeConstraint(node, note)).toBe(false);
    expect((await new Diagnostician(registry).validate(named(node, "a"))).severity).toBe("ok");
  });

  it("names objects in messages by class and place", async () => {
    const { node } = metamodel();
    const set = new ResourceSet();
    const resource = set.createResource("mem:/m.xmi");
    const root = named(node, "root");
    const stray = named(node, "stray");
    root.eSet("friend", stray);
    resource.contents.add(root);
    const result = await new Diagnostician(new ValidatorRegistry()).validate(root);
    expect(result.message).toBe("Diagnosis of 'Node mem:/m.xmi#/'");
    expect(result.children.map((c) => c.message)).toEqual([
      "The feature 'friend' of 'Node mem:/m.xmi#/' refers to 'Node', which is in no resource",
    ]);
  });

  it("reports, without resolving, the proxies of an object outside a resource set", async () => {
    const { node } = metamodel();
    const root = named(node, "root");
    const proxy = createProxy(node, "mem:/elsewhere.xmi#/");
    root.eSet("friend", proxy);
    const result = await new Diagnostician(new ValidatorRegistry()).validate(root);
    expect(summary(result)).toEqual([
      ["error", ECORE_DIAGNOSTIC_SOURCE, EObjectDiagnosticCode.PROXY_UNRESOLVED, [root, node.getEStructuralFeature("friend"), proxy]],
    ]);
    expect(root.eGet("friend")).toBe(proxy);
  });
});
