import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  create,
  createFeatureMapEntry,
  globalRegistry,
  isFeatureMapEntry,
  loadEmfJson,
  PackageRegistry,
  ResourceSet,
  SapwoodError,
  saveEmfJson,
  type EClass,
  type EList,
  type EObject,
  type EStructuralFeature,
  type FeatureMap,
} from "../src/index.js";
import { loadTree, type TreeNode } from "./conformance/tree.js";

// What Java EMF does with a group feature map is recorded in `featuremaps/*`. These tests cover
// what is Sapwood's own: the typed access to a map, and the cases it refuses where Java EMF's
// behavior is not recorded or not worth reproducing (docs/decisions/0018).

const path = fileURLToPath(new URL("../../../conformance/metamodels/groups.json", import.meta.url));
const groups = loadTree(JSON.parse(readFileSync(path, "utf8")) as TreeNode, new PackageRegistry(globalRegistry));
const eClass = (name: string): EClass => groups.getEClassifier(name) as EClass;
const kitClass = eClass("Kit");
const feature = (name: string): EStructuralFeature => kitClass.getEStructuralFeature(name) as EStructuralFeature;

function kit(): { kit: EObject; map: FeatureMap } {
  const object = create(kitClass);
  return { kit: object, map: object.eGet("contents") as FeatureMap };
}

function kindOf(action: () => unknown): string | null {
  try {
    action();
    return null;
  } catch (e) {
    return e instanceof SapwoodError ? e.kind : String(e);
  }
}

describe("feature maps", () => {
  it("knows which features belong to a map", () => {
    expect(feature("contents").isFeatureMap).toBe(true);
    expect(feature("parts").isFeatureMap).toBe(false);
    expect(kitClass.eGroupOf(feature("parts"))).toBe(feature("contents"));
    expect(kitClass.eGroupOf(feature("note"))).toBe(feature("contents"));
    expect(kitClass.eGroupOf(feature("extra"))).toBeNull();
    expect(kitClass.eGroupOf(feature("contents"))).toBeNull();
  });

  it("shows the same values through the map and through the feature", () => {
    const { kit: k, map } = kit();
    const part = create(eClass("Part"));
    map.add(createFeatureMapEntry(feature("labels"), "a"));
    (k.eGet("parts") as EList<EObject>).add(part);
    k.eSet("note", "n");
    expect(map.toArray().map((entry) => entry.eStructuralFeature.name)).toEqual(["labels", "parts", "note"]);
    expect(map.list<string>(feature("labels")).toArray()).toEqual(["a"]);
    expect(map.list<EObject>(feature("parts"))).toBe(k.eGet("parts"));
    expect(map.get(1).value).toBe(part);
    expect(part.eContainer()).toBe(k);
    expect(isFeatureMapEntry(map.get(0))).toBe(true);
    expect(isFeatureMapEntry({ value: 1 })).toBe(false);
    expect(map.contains({ eStructuralFeature: feature("labels"), value: "a" })).toBe(true);
    expect(Object.isFrozen(map.get(0))).toBe(true);
  });

  it("refuses an entry of a feature that does not belong to the map", () => {
    const { map } = kit();
    // Java EMF throws a RuntimeException here.
    expect(kindOf(() => map.add(createFeatureMapEntry(feature("title"), "t")))).toBe("IllegalArgument");
    expect(kindOf(() => map.add(createFeatureMapEntry(feature("extra"), create(eClass("Part")))))).toBe("IllegalArgument");
    expect(kindOf(() => map.add("a" as never))).toBe("WrongType");
    expect(kindOf(() => map.add(createFeatureMapEntry(feature("parts"), "text")))).toBe("WrongType");
    expect(kindOf(() => map.list(feature("extra")))).toBe("IllegalArgument");
    expect(kindOf(() => map.list(feature("spare")))).toBe("IllegalArgument");
    expect(map.size).toBe(0);
  });

  it("refuses the changes through the map that are not recorded", () => {
    const { kit: k, map } = kit();
    map.add(createFeatureMapEntry(feature("labels"), "a"));
    map.add(createFeatureMapEntry(feature("labels"), "b"));
    k.eSet("note", "n");
    // Java EMF reports a change of 'labels' to a part, which no listener can make sense of.
    expect(kindOf(() => map.set(0, createFeatureMapEntry(feature("parts"), create(eClass("Part")))))).toBe("Unsupported");
    expect(kindOf(() => map.addAllAt(0, [createFeatureMapEntry(feature("labels"), "c"), createFeatureMapEntry(feature("labels"), "d")]))).toBe("Unsupported");
    expect(kindOf(() => map.addAll([createFeatureMapEntry(feature("labels"), "c"), createFeatureMapEntry(feature("note"), "m")]))).toBe("Unsupported");
    expect(kindOf(() => map.addAt(0, createFeatureMapEntry(feature("note"), "m")))).toBe("IllegalArgument");
    expect(map.toArray().map((entry) => entry.value)).toEqual(["a", "b", "n"]);
    // Replacing an entry by one of the same feature is a change of that feature.
    expect(map.set(0, createFeatureMapEntry(feature("labels"), "z")).value).toBe("a");
    expect((k.eGet("labels") as EList<string>).toArray()).toEqual(["z", "b"]);
  });

  it("returns the replaced value from a member's list (deviation D9)", () => {
    const { kit: k } = kit();
    const labels = k.eGet("labels") as EList<string>;
    labels.addAll(["a", "b"]);
    expect(labels.set(1, "c")).toBe("b");
    expect(kindOf(() => labels.set(1, "a"))).toBe("IllegalArgument");
    expect(kindOf(() => labels.addAt(0, "a"))).toBe("IllegalArgument");
    expect(kindOf(() => labels.get(2))).toBe("IndexOutOfBounds");
  });

  it("has no emfjson form", () => {
    const set = new ResourceSet();
    set.packageRegistry.register(groups);
    const resource = set.createResource("mem:/kit.json");
    const { kit: k } = kit();
    k.eSet("title", "t");
    (k.eGet("labels") as EList<string>).add("a");
    resource.contents.add(k);
    expect(kindOf(() => saveEmfJson(resource))).toBe("Unsupported");
    // As emfjson-jackson does: the map and the features that belong to it are unknown properties.
    const other = set.createResource("mem:/other.json");
    loadEmfJson(other, { eClass: "http://sapwood.example/conformance/groups/1.0.0#//Kit", title: "t", contents: [], labels: ["a"], note: "n" });
    expect(other.errors.length).toBe(3);
    expect(other.contents.get(0).eGet("title")).toBe("t");
    expect(other.contents.get(0).eIsSet("contents")).toBe(false);
    expect(saveEmfJson(other)).toEqual({ eClass: "http://sapwood.example/conformance/groups/1.0.0#//Kit", title: "t" });
  });

  it("keeps each member's values in step with the map through every kind of change", () => {
    // Each member's values are cached between changes; reading them after each change shows a
    // cache that was not dropped or extended as it should be.
    const { kit: k, map } = kit();
    const parts = k.eGet("parts") as EList<EObject>;
    const uses = k.eGet("uses") as EList<EObject>;
    const labels = k.eGet("labels") as EList<string>;
    const pool = Array.from({ length: 6 }, () => create(eClass("Part")));
    let seed = 7;
    const next = (n: number): number => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed % n;
    };
    const check = (): void => {
      const entries = map.toArray();
      for (const [name, list] of [["parts", parts], ["uses", uses], ["labels", labels]] as const) {
        const wanted = entries.filter((e) => e.eStructuralFeature === feature(name)).map((e) => e.value);
        expect(list.toArray()).toEqual(wanted);
        expect(list.size).toBe(wanted.length);
        wanted.forEach((value, i) => {
          expect(list.get(i)).toBe(value);
          expect((list as EList<unknown>).indexOf(value)).toBe(wanted.indexOf(value));
        });
        for (const value of pool) {
          expect((list as EList<unknown>).indexOf(value)).toBe(wanted.indexOf(value));
        }
      }
    };
    for (let step = 0; step < 300; step++) {
      const part = pool[next(pool.length)] as EObject;
      const label = `l${next(8)}`;
      switch (next(9)) {
        case 0:
          if (!uses.contains(part)) uses.add(part);
          break;
        case 1:
          if (!uses.contains(part)) uses.addAt(next(uses.size + 1), part);
          break;
        case 2:
          if (!labels.contains(label)) labels.add(label);
          break;
        case 3:
          if (!labels.contains(label)) labels.addAt(next(labels.size + 1), label);
          break;
        case 4:
          if (map.size > 1) map.move(next(map.size), next(map.size));
          break;
        case 5:
          if (map.size > 0) map.remove(map.get(next(map.size)));
          break;
        case 6:
          if (uses.size > 1) uses.move(next(uses.size), next(uses.size));
          break;
        case 7:
          parts.add(create(eClass("Part")));
          break;
        case 8:
          if (labels.size > 0 && !labels.contains(label)) labels.set(next(labels.size), label);
          break;
      }
      check();
    }
  });
});
