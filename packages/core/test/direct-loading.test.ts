import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import {
  create,
  EcorePackage,
  EReference,
  type EClass,
  type EList,
  type EPackage,
  ResourceSet,
  loadEmfJson,
  parseEmfJson,
  saveEmfJson,
  type EObject,
  type EStructuralFeature,
  type JsonValue,
  type Resource,
} from "../src/index.js";
import { internalSetDirectLoading } from "../src/emfjson.js";
import { loadedMetamodels, metamodel, nestedPackages, scenarioFiles } from "./conformance/harness.js";

// Loading fills new objects straight into their slots (ADR 0063). Every emfjson document the
// conformance scenarios load is loaded both ways here, and the two models must be the same: the
// same objects, values, set states, containers and errors, saved to the same text.

interface Step {
  readonly op: string;
  readonly json?: JsonValue;
  readonly options?: Record<string, unknown>;
}

interface Scenario {
  readonly id: string;
  readonly metamodel?: string;
  readonly steps: Step[];
}

const documents: { name: string; metamodel: string; json: JsonValue; options: Record<string, unknown> }[] = [];
for (const file of scenarioFiles()) {
  const scenario = JSON.parse(readFileSync(file, "utf8")) as Scenario;
  if (scenario.metamodel === undefined || !scenario.metamodel.endsWith(".ecore")) {
    continue;
  }
  scenario.steps.forEach((step, index) => {
    if (step.op === "load" && step.json !== undefined) {
      documents.push({ name: `${scenario.id} step ${index}`, metamodel: scenario.metamodel as string, json: step.json, options: step.options ?? {} });
    }
  });
}

function load(path: string, json: JsonValue, options: Record<string, unknown>, direct: boolean): { resource: Resource; error: string | null } {
  metamodel(path);
  const set = new ResourceSet();
  for (const pkg of loadedMetamodels()) {
    for (const each of [pkg, ...nestedPackages(pkg)]) {
      set.packageRegistry.register(each);
    }
  }
  const resource = set.createResource("mem:/a.json");
  internalSetDirectLoading(direct);
  try {
    // The scenarios' own documents are JSON values as read: parse them again as emfjson would.
    loadEmfJson(resource, json, options);
    return { resource, error: null };
  } catch (error) {
    return { resource, error: (error as { kind?: string }).kind ?? String(error) };
  } finally {
    internalSetDirectLoading(true);
  }
}

/** Everything about an object a load decides: its class, and each feature's set state and value. */
function dump(object: EObject, resource: Resource, seen = new Set<EObject>()): unknown {
  seen.add(object);
  const features: Record<string, unknown> = {};
  for (const feature of object.eClass().eAllStructuralFeatures as readonly EStructuralFeature[]) {
    if (feature.derived) {
      continue;
    }
    const value = object.eGet(feature);
    const show = (each: unknown): unknown => {
      if (!(feature instanceof EReference)) {
        return each instanceof Object && "literal" in (each as object) ? `literal:${(each as { literal: string }).literal}` : each;
      }
      const target = each as EObject | null;
      if (target === null) {
        return null;
      }
      if (target.eIsProxy()) {
        return `proxy:${String(target.eProxyURI())}`;
      }
      if (feature.containment) {
        expect(target.eContainer()).toBe(object);
        expect(target.eContainingFeature()).toBe(feature);
        return dump(target, resource, seen);
      }
      return feature.container ? "container" : `ref:${resource.getURIFragment(target)}`;
    };
    features[feature.name as string] = {
      set: object.eIsSet(feature),
      value: feature.many ? [...(value as Iterable<unknown>)].map(show) : show(value),
    };
  }
  return { eClass: object.eClass().name, features };
}

afterEach(() => internalSetDirectLoading(true));

describe("direct loading", () => {
  it("finds documents to compare", () => {
    expect(documents.length).toBeGreaterThan(20);
  });

  for (const document of documents) {
    it(`leaves the same model as loading through features: ${document.name}`, () => {
      const direct = load(document.metamodel, document.json, document.options, true);
      const through = load(document.metamodel, document.json, document.options, false);
      expect(direct.error).toBe(through.error);
      expect(direct.resource.errors).toEqual(through.resource.errors);
      const roots = (resource: Resource): unknown[] => resource.contents.toArray().map((root) => dump(root, resource));
      expect(roots(direct.resource)).toEqual(roots(through.resource));
      if (direct.error === null) {
        expect(saveEmfJson(direct.resource)).toEqual(saveEmfJson(through.resource));
      }
    });
  }
});

describe("direct loading of each kind of value", () => {
  const make = (name: string): EObject => create(EcorePackage.getEClassifier(name) as EClass);
  const pkg = make("EPackage") as EPackage;
  pkg.eSet("name", "k");
  pkg.eSet("nsURI", "http://sapwood.example/direct/1");
  pkg.eSet("nsPrefix", "k");
  const color = make("EEnum");
  color.eSet("name", "Color");
  for (const [name, value] of [["RED", 0], ["BLUE", 1]] as const) {
    const literal = make("EEnumLiteral");
    literal.eSet("name", name);
    literal.eSet("value", value);
    (color.eGet("eLiterals") as EList<EObject>).add(literal);
  }
  const thingClass = make("EClass");
  thingClass.eSet("name", "Thing");
  (pkg.eGet("eClassifiers") as EList<EObject>).add(color);
  (pkg.eGet("eClassifiers") as EList<EObject>).add(thingClass);
  const feature = (kind: string, name: string, type: EObject, more: Record<string, unknown> = {}): void => {
    const f = make(kind);
    f.eSet("name", name);
    f.eSet("eType", type);
    for (const [key, value] of Object.entries(more)) {
      f.eSet(key, value);
    }
    (thingClass.eGet("eStructuralFeatures") as EList<EObject>).add(f);
  };
  const t = (name: string): EObject => EcorePackage.getEClassifier(name) as EObject;
  feature("EAttribute", "count", t("EInt"));
  feature("EAttribute", "small", t("EShort"));
  feature("EAttribute", "ratio", t("EFloat"));
  feature("EAttribute", "big", t("ELong"));
  feature("EAttribute", "flag", t("EBoolean"));
  feature("EAttribute", "letter", t("EChar"));
  feature("EAttribute", "color", color);
  feature("EAttribute", "when", t("EDate"));
  feature("EAttribute", "tags", t("EString"), { upperBound: -1 });
  feature("EAttribute", "notes", t("EString"), { upperBound: -1, unique: false });
  feature("EAttribute", "weights", t("EFloat"), { upperBound: -1 });
  feature("EAttribute", "fixed", t("EString"), { changeable: false });
  feature("EAttribute", "maybe", t("EInt"), { unsettable: true });
  feature("EReference", "child", thingClass, { containment: true });
  feature("EReference", "children", thingClass, { containment: true, upperBound: -1 });
  feature("EReference", "peer", thingClass);

  function compare(json: JsonValue): void {
    const loadBoth = (direct: boolean): { resource: Resource; error: string | null } => {
      const set = new ResourceSet();
      set.packageRegistry.register(pkg);
      const resource = set.createResource("mem:/a.json");
      internalSetDirectLoading(direct);
      try {
        loadEmfJson(resource, json);
        return { resource, error: null };
      } catch (error) {
        return { resource, error: (error as { kind?: string }).kind ?? String(error) };
      } finally {
        internalSetDirectLoading(true);
      }
    };
    const direct = loadBoth(true);
    const through = loadBoth(false);
    expect(direct.error).toBe(through.error);
    const roots = (resource: Resource): unknown[] => resource.contents.toArray().map((root) => dump(root, resource));
    expect(roots(direct.resource)).toEqual(roots(through.resource));
    if (direct.error === null) {
      expect(saveEmfJson(direct.resource)).toEqual(saveEmfJson(through.resource));
    }
  }

  const thing = "http://sapwood.example/direct/1#//Thing";

  it("reads values of every kind the same way", () => {
    compare({
      eClass: thing,
      count: 0,
      small: 70000,
      ratio: 0.1,
      big: 12,
      flag: false,
      letter: "x",
      color: "BLUE",
      when: "2026-12-18T10:00:00.000+0000",
      tags: ["a", "b", "a"],
      notes: ["a", "a"],
      weights: [0.1, 0.1, 0.2],
      fixed: "f",
      maybe: 0,
      child: { count: 1 },
      children: [{ count: 2 }, { count: 3, children: [{}] }],
      peer: { $ref: "//@children.0" },
    });
  });

  it("refuses the same values", () => {
    compare({ eClass: thing, count: 1.5 });
    compare({ eClass: thing, count: "7" });
    compare({ eClass: thing, flag: "true" });
    compare({ eClass: thing, tags: "a" });
    compare({ eClass: thing, child: [{}] });
    compare({ eClass: thing, color: "GREEN" });
    compare({ eClass: thing, children: [{ eClass: "http://www.eclipse.org/emf/2002/Ecore#//EClass" }] });
  });
});

describe("the number scan", () => {
  it("lets JSON.parse read a number only when the exact parser would give the same number", () => {
    // The rule the scan must keep: a safe integer, or a number whose text a JavaScript number gives back.
    const exact = (token: string): boolean => {
      const value = Number(token);
      return /[.eE]/.test(token) ? String(value) === token : Number.isSafeInteger(value);
    };
    let seed = 12345;
    const random = (): number => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed / 2147483648;
    };
    const digits = (n: number): string => Array.from({ length: n }, () => String(Math.floor(random() * 10))).join("");
    for (let k = 0; k < 20000; k++) {
      const r = random();
      let token = (random() < 0.3 ? "-" : "") + (random() < 0.3 ? "0" : String(1 + Math.floor(random() * 9)) + digits(Math.floor(random() * 20)));
      if (r < 0.6) {
        token += `.${digits(1 + Math.floor(random() * 20))}`;
      }
      if (r > 0.85) {
        token += `${random() < 0.5 ? "e" : "E"}${random() < 0.3 ? "-" : random() < 0.5 ? "+" : ""}${digits(1 + Math.floor(random() * 3))}`;
      }
      const read = (parseEmfJson(`{"a":[1,${token}]}`) as { a: JsonValue[] }).a[1];
      if (typeof read === "number") {
        expect(exact(token), token).toBe(true);
        expect(Object.is(read, Number(token)), token).toBe(true);
      } else {
        expect(exact(token), token).toBe(false);
      }
    }
  });
});
