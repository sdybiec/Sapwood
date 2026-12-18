import { describe, expect, it } from "vitest";
import { create, ResourceSet, type EList, type EObject } from "@emf-sapwood/core";
import { Transactions } from "@emf-sapwood/change";
import { featureSignal, ModelObserver } from "../src/index.js";
import { nodeClass } from "./node.js";

const setup = () => {
  const Node = nodeClass();
  const set = new ResourceSet();
  const resource = set.createResource("mem:/signals.json");
  const root = create(Node);
  resource.contents.add(root);
  const child = (name: string): EObject => {
    const node = create(Node);
    node.eSet("name", name);
    return node;
  };
  return { Node, set, resource, root, child, children: root.eGet("children") as EList<EObject> };
};

describe("ModelObserver", () => {
  it("tells a feature's listeners of its changes, and no one else", () => {
    const { root } = setup();
    const observer = new ModelObserver();
    const heard: string[] = [];
    observer.subscribe(root, "name", () => heard.push("name"));
    observer.subscribe(root, "labels", () => heard.push("labels"));
    observer.subscribe(root, null, () => heard.push("any"));
    root.eSet("name", "a");
    (root.eGet("labels") as EList<string>).add("x");
    expect(heard).toEqual(["name", "any", "labels", "any"]);
    expect(observer.version(root, "name")).toBe(1);
    expect(observer.version(root, null)).toBe(2);
  });

  it("ignores touches, which change nothing", () => {
    const { root } = setup();
    const observer = new ModelObserver();
    root.eSet("name", "a");
    let heard = 0;
    observer.subscribe(root, "name", () => heard++);
    root.eSet("name", "a");
    expect(heard).toBe(0);
    expect(observer.version(root, "name")).toBe(0);
  });

  it("takes features by name or as features, and refuses one the class lacks", () => {
    const { Node, root } = setup();
    const observer = new ModelObserver();
    const name = Node.getEStructuralFeature("name");
    if (name === null) throw new Error("no name");
    let heard = 0;
    observer.subscribe(root, name, () => heard++);
    root.eSet("name", "a");
    expect(heard).toBe(1);
    expect(() => observer.subscribe(root, "colour", () => undefined)).toThrow(/no feature colour/);
  });

  it("keeps a list's value while its elements stay the same", () => {
    const { root, child, children } = setup();
    const observer = new ModelObserver();
    const before = observer.value(root, "children");
    expect(before).toEqual([]);
    expect(observer.value(root, "children")).toBe(before);
    const a = child("a");
    children.add(a);
    const after = observer.value(root, "children") as readonly EObject[];
    expect(after).not.toBe(before);
    expect(after).toEqual([a]);
    expect(Object.isFrozen(after)).toBe(true);
    a.eSet("name", "b");
    expect(observer.value(root, "children")).toBe(after);
    expect(observer.value(root, "name")).toBe(null);
  });

  it("follows a resource's contents", () => {
    const { resource, child } = setup();
    const observer = new ModelObserver();
    let heard = 0;
    observer.subscribe(resource, "contents", () => heard++);
    resource.contents.add(child("second"));
    expect(heard).toBe(1);
    expect((observer.value(resource, "contents") as readonly EObject[]).map((each) => each.eGet("name"))).toEqual([null, "second"]);
    expect(() => observer.subscribe(resource, "uri", () => undefined)).toThrow(/use "contents"/);
  });

  it("delivers a batch's changes once each, at its end, with versions moving at once", () => {
    const { root, child, children } = setup();
    const observer = new ModelObserver();
    const heard: string[] = [];
    observer.subscribe(root, "name", () => heard.push(`name ${String(root.eGet("name"))}`));
    observer.subscribe(root, "children", () => heard.push(`children ${children.size}`));
    const result = observer.batch(() => {
      root.eSet("name", "a");
      observer.batch(() => root.eSet("name", "b"));
      children.add(child("x"));
      children.add(child("y"));
      expect(heard).toEqual([]);
      expect(observer.version(root, "name")).toBe(2);
      return 7;
    });
    expect(result).toBe(7);
    expect(heard).toEqual(["name b", "children 2"]);
    expect(() => observer.endBatch()).toThrow(/no batch/);
  });

  it("batches transactions, delivering at commit and at rollback", () => {
    const { set, root } = setup();
    const observer = new ModelObserver();
    const transactions = new Transactions([set]);
    const stop = observer.batchTransactions(transactions);
    const heard: unknown[] = [];
    observer.subscribe(root, "name", () => heard.push(root.eGet("name")));
    transactions.run(() => {
      root.eSet("name", "a");
      root.eSet("name", "b");
      expect(heard).toEqual([]);
    });
    expect(heard).toEqual(["b"]);
    transactions.beginTransaction();
    root.eSet("name", "c");
    transactions.rollback();
    expect(heard).toEqual(["b", "b"]);
    stop();
    transactions.run(() => {
      root.eSet("name", "d");
      expect(heard).toEqual(["b", "b", "d"]);
    });
  });

  it("removes its adapter with the last listener, and every adapter when disposed", () => {
    const { root, child, children } = setup();
    const observer = new ModelObserver();
    const before = root.eAdapters().size;
    const first = observer.subscribe(root, "name", () => undefined);
    const second = observer.subscribe(root, "name", () => undefined);
    expect(root.eAdapters().size).toBe(before + 1);
    first();
    expect(root.eAdapters().size).toBe(before + 1);
    second();
    expect(root.eAdapters().size).toBe(before);
    const a = child("a");
    children.add(a);
    observer.subscribe(root, null, () => undefined);
    observer.subscribe(a, null, () => undefined);
    observer.dispose();
    expect(root.eAdapters().size).toBe(before);
    expect(a.eAdapters().size).toBe(0);
    expect(() => observer.version(root, null)).toThrow(/disposed/);
  });

  it("calls a function subscribed twice once per subscription", () => {
    const { root } = setup();
    const observer = new ModelObserver();
    let heard = 0;
    const listener = (): void => {
      heard++;
    };
    const stop = observer.subscribe(root, "name", listener);
    observer.subscribe(root, "name", listener);
    root.eSet("name", "a");
    expect(heard).toBe(2);
    stop();
    root.eSet("name", "b");
    expect(heard).toBe(3);
  });
});

describe("featureSignal", () => {
  it("drives a signal of any library through a factory", () => {
    const { root, child, children } = setup();
    const observer = new ModelObserver();
    const factory = { create: (value: unknown) => ({ value }), set: (signal: { value: unknown }, value: unknown) => (signal.value = value) };
    const name = featureSignal(observer, root, "name", factory);
    const list = featureSignal(observer, root, "children", factory);
    expect(name.signal.value).toBe(null);
    root.eSet("name", "a");
    expect(name.signal.value).toBe("a");
    const a = child("a");
    observer.batch(() => {
      children.add(a);
      children.add(child("b"));
    });
    expect((list.signal.value as readonly EObject[]).length).toBe(2);
    name.dispose();
    root.eSet("name", "z");
    expect(name.signal.value).toBe("a");
  });
});
