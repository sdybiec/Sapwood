import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { create, createProxy, EcorePackage, globalRegistry, ResourceSet, type EClass, type EList, type EObject, type EPackage } from "@emf-sapwood/core";
import { SapwoodError } from "@emf-sapwood/core";
import { ChangeRecorder, loadChangeDescription, saveChangeDescription, Transactions, type ChangeDescription } from "../src/index.js";
import { equalize, listEdits, type ListEdit } from "../src/list-diff.js";
import { loadTree, type TreeNode } from "../../core/test/conformance/tree.js";

/** A package with one class: a node with a name, a list of labels and child nodes. */
function metamodel(): EClass {
  const ecore = EcorePackage;
  const make = (name: string): EObject => create(ecore.getEClassifier(name) as EClass);
  const pkg = make("EPackage") as EPackage;
  pkg.eSet("name", "t");
  pkg.eSet("nsURI", "http://sapwood.example/change-test");
  const node = make("EClass") as EClass;
  node.eSet("name", "Node");
  const feature = (kind: string, name: string, type: EObject, many: boolean, more: Record<string, unknown> = {}): void => {
    const f = make(kind);
    f.eSet("name", name);
    f.eSet("eType", type);
    f.eSet("upperBound", many ? -1 : 1);
    Object.entries(more).forEach(([key, value]) => f.eSet(key, value));
    (node.eGet("eStructuralFeatures") as EList<EObject>).add(f);
  };
  feature("EAttribute", "name", ecore.getEClassifier("EString") as EObject, false);
  feature("EAttribute", "labels", ecore.getEClassifier("EString") as EObject, true, { unique: false });
  feature("EReference", "children", node, true, { containment: true });
  (pkg.eGet("eClassifiers") as EList<EObject>).add(node);
  return node;
}

function play<T>(from: readonly T[], edits: readonly ListEdit<T>[]): T[] {
  const list = [...from];
  for (const edit of edits) {
    if (edit.kind === "ADD") {
      list.splice(edit.index, 0, ...edit.values);
    } else if (edit.kind === "REMOVE") {
      list.splice(edit.index, 1);
    } else {
      list.splice(edit.moveToIndex, 0, ...list.splice(edit.index, 1));
    }
  }
  return list;
}

describe("list edits", () => {
  it("lead from one list to the other, also where the recordings do not reach", () => {
    // The two pairs left out of `change/list-changes-duplicates`: Java EMF orders their moves
    // differently, but the edits must still arrive at the target.
    for (const [from, to] of [
      ["cbacba", "abcabc"],
      ["abcabc", "aabbcc"],
      ["", "aab"],
      ["aab", ""],
    ] as const) {
      expect(play([...from], listEdits([...from], [...to])).join("")).toBe(to);
    }
  });

  it("equalize makes a list hold the target", () => {
    const items = [..."pvuts"];
    const list = {
      get size() {
        return items.length;
      },
      get: (i: number) => items[i] as string,
      indexOf: (v: string) => items.indexOf(v),
      addAt: (i: number, v: string) => void items.splice(i, 0, v),
      remove: (v: string) => items.splice(items.indexOf(v), 1).length > 0,
      move: (to: number, from: number) => {
        const [v] = items.splice(from, 1) as [string];
        items.splice(to, 0, v);
        return v;
      },
    };
    equalize(list, [..."uvtsx"]);
    expect(items.join("")).toBe("uvtsx");
  });
});

describe("ChangeRecorder", () => {
  it("undoes and redoes changes to an object tree", () => {
    const Node = metamodel();
    const root = create(Node);
    const child = create(Node);
    root.eSet("name", "root");
    (root.eGet("labels") as EList<string>).addAll(["a", "a", "b"]);
    const resource = new ResourceSet().createResource("mem:/t.xmi");
    resource.contents.add(root);

    const recorder = new ChangeRecorder();
    recorder.beginRecording([resource]);
    root.eSet("name", "changed");
    (root.eGet("labels") as EList<string>).move(0, 2);
    (root.eGet("children") as EList<EObject>).add(child);
    child.eSet("name", "child");
    const change = recorder.endRecording();
    expect(recorder.isRecording).toBe(false);
    expect(change?.objectsToDetach).toEqual([child]);

    change?.applyAndReverse();
    expect(root.eGet("name")).toBe("root");
    expect((root.eGet("labels") as EList<string>).toArray()).toEqual(["a", "a", "b"]);
    expect(child.eContainer()).toBeNull();
    expect(change?.objectsToAttach).toEqual([child]);

    change?.applyAndReverse();
    expect(root.eGet("name")).toBe("changed");
    expect((root.eGet("labels") as EList<string>).toArray()).toEqual(["b", "a", "a"]);
    expect(child.eContainer()).toBe(root);
    expect(child.eGet("name")).toBe("child");

    change?.apply();
    expect(root.eGet("name")).toBe("root");
    expect(change?.objectChanges.size).toBe(0);
  });

  it("returns null when it is not recording", () => {
    expect(new ChangeRecorder().endRecording()).toBeNull();
  });
});

describe("change descriptions as emfjson", () => {
  it("come back and undo the same changes", () => {
    const Node = metamodel();
    const root = create(Node);
    root.eSet("name", "root");
    const set = new ResourceSet();
    set.packageRegistry.register(Node.ePackage as EPackage);
    set.createResource("mem:/m/t.json").contents.add(root);

    const recorder = new ChangeRecorder();
    recorder.beginRecording([set]);
    root.eSet("name", "changed");
    (root.eGet("labels") as EList<string>).addAll(["a", "b"]);
    const change = recorder.endRecording() as ChangeDescription;

    const document = saveChangeDescription(change, "mem:/m/change.json");
    expect(JSON.stringify(document)).toContain('"$ref":"t.json#/"');
    loadChangeDescription(document, "mem:/m/change.json", set).apply();
    expect(root.eGet("name")).toBe("root");
    expect((root.eGet("labels") as EList<string>).size).toBe(0);
  });
});

describe("changes to a feature map", () => {
  const setup = (size: number) => {
    const tree = JSON.parse(readFileSync(new URL("../../../conformance/metamodels/groups.json", import.meta.url), "utf8")) as TreeNode;
    const pkg = loadTree(tree, globalRegistry);
    const make = (name: string): EObject => create(pkg.getEClassifier(name) as EClass);
    const kit = make("Kit");
    const parts = kit.eGet("parts") as EList<EObject>;
    parts.addAll(Array.from({ length: size }, () => make("Part")));
    const set = new ResourceSet();
    set.createResource("mem:/kit.xmi").contents.add(kit);
    return { set, kit, parts };
  };

  it("are taken back quickly for a large map", () => {
    const { set, parts } = setup(5_000);
    const before = parts.toArray();
    const recorder = new ChangeRecorder();
    recorder.beginRecording([set]);
    parts.clear();
    const change = recorder.endRecording() as ChangeDescription;
    const start = performance.now();
    change.applyAndReverse();
    expect(performance.now() - start).toBeLessThan(5_000);
    expect(parts.toArray()).toEqual(before);
    change.applyAndReverse();
    expect(parts.size).toBe(0);
  });

  it("can't be written as emfjson, which has no form for a map", () => {
    const { set, parts } = setup(2);
    const recorder = new ChangeRecorder();
    recorder.beginRecording([set]);
    parts.removeAt(0);
    const change = recorder.endRecording() as ChangeDescription;
    expect(() => saveChangeDescription(change, "mem:/change.json")).toThrow("emfjson cannot hold a change to the feature map 'contents'");
  });
});

describe("change descriptions of a metamodel with proxy types", () => {
  /**
   * A package held in a resource set whose attribute types are proxies, as a metamodel read from an
   * .ecore file refers to Ecore's data types, and an object of its one class in the same set.
   */
  const setup = (typeURI: string) => {
    const make = (name: string): EObject => create(EcorePackage.getEClassifier(name) as EClass);
    const pkg = make("EPackage") as EPackage;
    pkg.eSet("name", "p");
    pkg.eSet("nsURI", "http://sapwood.example/proxy-types");
    const item = make("EClass") as EClass;
    item.eSet("name", "Item");
    const count = make("EAttribute");
    count.eSet("name", "count");
    count.eSet("eType", createProxy(EcorePackage.getEClassifier("EDataType") as EClass, typeURI));
    (item.eGet("eStructuralFeatures") as EList<EObject>).add(count);
    (pkg.eGet("eClassifiers") as EList<EObject>).add(item);
    const set = new ResourceSet();
    set.createResource("mem:/p.ecore").contents.add(pkg);
    const object = create(item);
    set.createResource("mem:/d.json").contents.add(object);
    return { set, count, object };
  };

  it("write values of a type found without loading", () => {
    // Before the type was looked for when needed, the value was written as missing.
    const { set, count, object } = setup("http://www.eclipse.org/emf/2002/Ecore#//EInt");
    const recorder = new ChangeRecorder();
    recorder.beginRecording([set]);
    object.eSet("count", 3);
    const change = recorder.endRecording() as ChangeDescription;
    expect(JSON.stringify(saveChangeDescription(change, "mem:/change.json"))).toContain('"dataValue":"0"');
    expect(count.eGet("eType")).toBe(EcorePackage.getEClassifier("EInt"));
  });

  it("fail on a type that cannot be found, rather than drop the value", () => {
    const { set, object } = setup("http://sapwood.example/nowhere#//Missing");
    object.eSet("count", 3);
    const recorder = new ChangeRecorder();
    recorder.beginRecording([set]);
    object.eSet("count", 4);
    const change = recorder.endRecording() as ChangeDescription;
    expect(() => saveChangeDescription(change, "mem:/change.json")).toThrow(/unresolved proxy/);
  });
});

describe("transactions", () => {
  const setup = () => {
    const nodeClass = metamodel();
    const set = new ResourceSet();
    const resource = set.createResource("mem:/t.json");
    const root = create(nodeClass);
    resource.contents.add(root);
    return { nodeClass, set, root, transactions: new Transactions([set]) };
  };

  it("commits everything since beginTransaction as one description", () => {
    const { nodeClass, root, transactions } = setup();
    transactions.beginTransaction();
    expect(transactions.inTransaction).toBe(true);
    root.eSet("name", "a");
    const child = create(nodeClass);
    (root.eGet("children") as EList<EObject>).add(child);
    child.eSet("name", "b");
    const change = transactions.commit();
    expect(transactions.inTransaction).toBe(false);
    expect(change.isEmpty).toBe(false);
    change.applyAndReverse();
    expect(root.eGet("name")).toBeNull();
    expect((root.eGet("children") as EList<EObject>).size).toBe(0);
    change.applyAndReverse();
    expect(root.eGet("name")).toBe("a");
    expect((root.eGet("children") as EList<EObject>).toArray()).toEqual([child]);
  });

  it("records nothing outside a transaction and gives an empty description for no change", () => {
    const { root, transactions } = setup();
    root.eSet("name", "before");
    const change = transactions.run(() => {
      root.eSet("name", "x");
      root.eSet("name", "before");
    });
    expect(change.isEmpty).toBe(true);
  });

  it("rolls back, also when the body of run throws", () => {
    const { root, transactions } = setup();
    transactions.beginTransaction();
    root.eSet("name", "a");
    transactions.rollback();
    expect(root.eGet("name")).toBeNull();
    expect(() =>
      transactions.run(() => {
        root.eSet("name", "b");
        throw new Error("stop");
      }),
    ).toThrow("stop");
    expect(root.eGet("name")).toBeNull();
    expect(transactions.inTransaction).toBe(false);
  });

  it("tells its listeners when each transaction begins and ends, after a rollback's changes are taken back", () => {
    const { root, transactions } = setup();
    const heard: string[] = [];
    const stop = transactions.observe({
      begin: () => heard.push("begin"),
      end: (committed) => heard.push(`end ${committed ? "commit" : "rollback"} ${String(root.eGet("name"))}`),
    });
    transactions.run(() => root.eSet("name", "a"));
    transactions.beginTransaction();
    root.eSet("name", "b");
    transactions.rollback();
    expect(() => transactions.run(() => {
      root.eSet("name", "c");
      throw new Error("stop");
    })).toThrow("stop");
    expect(heard).toEqual(["begin", "end commit a", "begin", "end rollback a", "begin", "end rollback a"]);
    stop();
    transactions.run(() => root.eSet("name", "d"));
    expect(heard).toHaveLength(6);
  });

  it("refuses to nest, and to commit or roll back with none open", () => {
    const { transactions } = setup();
    expect(() => transactions.commit()).toThrow(SapwoodError);
    expect(() => transactions.rollback()).toThrow(SapwoodError);
    transactions.beginTransaction();
    expect(() => transactions.beginTransaction()).toThrow(SapwoodError);
    transactions.commit();
  });

  it("follows resources that are in the set when each transaction begins", () => {
    const { nodeClass, set, transactions } = setup();
    const later = set.createResource("mem:/later.json");
    const other = create(nodeClass);
    later.contents.add(other);
    const change = transactions.run(() => other.eSet("name", "seen"));
    expect(change.objectChanges.has(other)).toBe(true);
  });
});
