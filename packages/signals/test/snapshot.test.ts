import { describe, expect, it } from "vitest";
import { create, ResourceSet, type EList, type EObject } from "@emf-sapwood/core";
import { ModelObserver, type EObjectSnapshot } from "../src/index.js";
import { nodeClass } from "./node.js";

/** top { a { a1 }, b } */
const setup = () => {
  const Node = nodeClass();
  const resource = new ResourceSet().createResource("mem:/snapshot.json");
  const node = (name: string, ...children: EObject[]): EObject => {
    const made = create(Node);
    made.eSet("name", name);
    (made.eGet("children") as EList<EObject>).addAll(children);
    return made;
  };
  const a1 = node("a1");
  const a = node("a", a1);
  const b = node("b");
  const top = node("top", a, b);
  resource.contents.add(top);
  return { node, top, a, a1, b };
};

const kids = (snapshot: EObjectSnapshot): readonly EObjectSnapshot[] => snapshot.values.children as readonly EObjectSnapshot[];

describe("snapshots", () => {
  it("are frozen views of a subtree: contents as snapshots, other references as live objects", () => {
    const { top, a, b } = setup();
    a.eSet("friend", b);
    (top.eGet("labels") as EList<string>).add("x");
    const observer = new ModelObserver();
    const snapshot = observer.snapshot(top);
    expect(snapshot.object).toBe(top);
    expect(snapshot.eClass).toBe(top.eClass());
    expect(snapshot.values.name).toBe("top");
    expect(snapshot.values.labels).toEqual(["x"]);
    expect(kids(snapshot).map((each) => each.values.name)).toEqual(["a", "b"]);
    expect(kids(kids(snapshot)[0] as EObjectSnapshot)[0]?.values.name).toBe("a1");
    expect((kids(snapshot)[0] as EObjectSnapshot).values.friend).toBe(b);
    expect(Object.isFrozen(snapshot)).toBe(true);
    expect(Object.isFrozen(snapshot.values)).toBe(true);
    expect(Object.isFrozen(snapshot.values.children)).toBe(true);
  });

  it("are the same snapshot while nothing changed", () => {
    const { top } = setup();
    const observer = new ModelObserver();
    expect(observer.snapshot(top)).toBe(observer.snapshot(top));
  });

  it("share every part in which nothing changed", () => {
    const { top, a1 } = setup();
    const observer = new ModelObserver();
    const before = observer.snapshot(top);
    a1.eSet("name", "renamed");
    const after = observer.snapshot(top);
    expect(after).not.toBe(before);
    const [beforeA, beforeB] = kids(before);
    const [afterA, afterB] = kids(after);
    expect(afterB).toBe(beforeB);
    expect(afterA).not.toBe(beforeA);
    expect(kids(afterA as EObjectSnapshot)[0]?.values.name).toBe("renamed");
    // The old snapshot is untouched.
    expect(kids(beforeA as EObjectSnapshot)[0]?.values.name).toBe("a1");
  });

  it("follow contents added later, and a child's snapshot within a root's", () => {
    const { node, top, b } = setup();
    const observer = new ModelObserver();
    observer.snapshot(top);
    const fresh = node("fresh");
    (b.eGet("children") as EList<EObject>).add(fresh);
    const bSnapshot = observer.snapshot(b);
    expect(kids(bSnapshot).map((each) => each.values.name)).toEqual(["fresh"]);
    fresh.eSet("name", "changed");
    expect(kids(observer.snapshot(top))[1]).not.toBe(bSnapshot);
    expect(kids(observer.snapshot(b))[0]?.values.name).toBe("changed");
  });

  it("see what changed in an object while it was out of the tree", () => {
    const { top, a, b } = setup();
    const observer = new ModelObserver();
    const before = kids(observer.snapshot(top))[1] as EObjectSnapshot;
    const children = top.eGet("children") as EList<EObject>;
    children.remove(b);
    b.eSet("name", "away");
    children.add(b);
    const after = kids(observer.snapshot(top));
    expect(after.map((each) => each.values.name)).toEqual(["a", "away"]);
    expect(after[1]).not.toBe(before);
    expect(a).toBe(after[0]?.object);
  });

  it("ignore touches, and stop following when the observer is disposed", () => {
    const { top, a } = setup();
    const observer = new ModelObserver();
    const before = observer.snapshot(top);
    a.eSet("name", "a");
    expect(observer.snapshot(top)).toBe(before);
    const adapters = top.eAdapters().size;
    observer.dispose();
    expect(top.eAdapters().size).toBe(adapters - 1);
    expect(a.eAdapters().size).toBe(0);
    expect(() => observer.snapshot(top)).toThrow(/disposed/);
  });
});
