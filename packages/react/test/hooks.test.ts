import { afterEach, describe, expect, it } from "vitest";
import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { create, ResourceSet, type EList, type EObject } from "@emf-sapwood/core";
import { ModelObserver } from "@emf-sapwood/signals";
import { ModelObserverProvider, useEList, useEObject, useFeature, useModelObserver } from "../src/index.js";
import { nodeClass } from "./node.js";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let container: HTMLElement | null = null;

function render(node: ReactNode): HTMLElement {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => root?.render(node));
  return container;
}

afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
  root = null;
  container = null;
});

const setup = () => {
  const Node = nodeClass();
  const set = new ResourceSet();
  const resource = set.createResource("mem:/react.json");
  const top = create(Node);
  top.eSet("name", "top");
  resource.contents.add(top);
  const child = (name: string): EObject => {
    const node = create(Node);
    node.eSet("name", name);
    return node;
  };
  return { resource, top, child, children: top.eGet("children") as EList<EObject> };
};

describe("React bindings", () => {
  it("useFeature renders a feature and re-renders when it changes", () => {
    const { top } = setup();
    let renders = 0;
    function Name(props: { node: EObject }): ReactNode {
      renders++;
      return createElement("span", null, useFeature<string>(props.node, "name"));
    }
    const view = render(createElement(Name, { node: top }));
    expect(view.textContent).toBe("top");
    act(() => top.eSet("name", "renamed"));
    expect(view.textContent).toBe("renamed");
    const before = renders;
    act(() => (top.eGet("labels") as EList<string>).add("unrelated"));
    expect(renders).toBe(before);
  });

  it("useEList renders a list, re-rendering for the list and not for its elements' features", () => {
    const { top, child, children } = setup();
    children.add(child("a"));
    let renders = 0;
    function Item(props: { node: EObject }): ReactNode {
      return createElement("li", null, useFeature<string>(props.node, "name"));
    }
    function Children(props: { node: EObject }): ReactNode {
      renders++;
      const nodes = useEList(props.node, "children");
      return createElement(
        "ul",
        null,
        nodes.map((node, i) => createElement(Item, { key: i, node })),
      );
    }
    const view = render(createElement(Children, { node: top }));
    expect(view.textContent).toBe("a");
    act(() => children.add(child("b")));
    expect(view.textContent).toBe("ab");
    const before = renders;
    act(() => children.get(0).eSet("name", "z"));
    expect(view.textContent).toBe("zb");
    expect(renders).toBe(before);
  });

  it("useEList follows a resource's contents", () => {
    const { resource, child } = setup();
    function Roots(): ReactNode {
      const roots = useEList(resource);
      return createElement("p", null, roots.map((each) => String(each.eGet("name"))).join(","));
    }
    const view = render(createElement(Roots));
    expect(view.textContent).toBe("top");
    act(() => resource.contents.add(child("second")));
    expect(view.textContent).toBe("top,second");
  });

  it("useEObject re-renders for any feature of the object", () => {
    const { top } = setup();
    function Summary(props: { node: EObject }): ReactNode {
      const node = useEObject(props.node);
      return createElement("p", null, `${String(node.eGet("name"))}:${(node.eGet("labels") as EList<string>).size}`);
    }
    const view = render(createElement(Summary, { node: top }));
    expect(view.textContent).toBe("top:0");
    act(() => (top.eGet("labels") as EList<string>).add("x"));
    expect(view.textContent).toBe("top:1");
  });

  it("uses the provider's observer, and renders nothing for a missing object", () => {
    const { top } = setup();
    const observer = new ModelObserver();
    let seen: ModelObserver | null = null;
    function Probe(props: { node: EObject | null }): ReactNode {
      seen = useModelObserver();
      const name = useFeature<string>(props.node, "name");
      const list = useEList(props.node, "children");
      return createElement("p", null, `${name ?? "none"}/${list.length}`);
    }
    const view = render(createElement(ModelObserverProvider, { observer }, createElement(Probe, { node: null })));
    expect(seen).toBe(observer);
    expect(view.textContent).toBe("none/0");
    act(() => root?.render(createElement(ModelObserverProvider, { observer }, createElement(Probe, { node: top }))));
    expect(view.textContent).toBe("top/0");
  });

  it("takes its adapters off when the component unmounts", () => {
    const { top } = setup();
    const before = top.eAdapters().size;
    function Name(): ReactNode {
      return createElement("span", null, useFeature<string>(top, "name"));
    }
    render(createElement(Name));
    expect(top.eAdapters().size).toBe(before + 1);
    act(() => root?.unmount());
    root = null;
    expect(top.eAdapters().size).toBe(before);
  });
});
