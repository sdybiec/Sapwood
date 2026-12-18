import { describe, expect, it } from "vitest";
import {
  create,
  EcorePackage,
  ResourceSet,
  SapwoodError,
  type EClass,
  type EList,
  type EObject,
  type EPackage,
} from "@emf-sapwood/core";
import {
  AddCommand,
  CommandStack,
  CompoundCommand,
  DeleteCommand,
  EditingDomain,
  RecordingCommand,
  SetCommand,
  UNSET_VALUE,
} from "../src/index.js";

/** A package with one class: a node with a name, labels and child nodes. */
function metamodel(): EClass {
  const ecore = EcorePackage;
  const make = (name: string): EObject => create(ecore.getEClassifier(name) as EClass);
  const pkg = make("EPackage") as EPackage;
  pkg.eSet("name", "t");
  pkg.eSet("nsURI", "http://sapwood.example/edit-test");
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
  feature("EAttribute", "fixed", ecore.getEClassifier("EString") as EObject, false, { changeable: false });
  feature("EReference", "children", node, true, { containment: true });
  feature("EReference", "friend", node, false);
  (pkg.eGet("eClassifiers") as EList<EObject>).add(node);
  return node;
}

const Node = metamodel();
const children = (node: EObject): EList<EObject> => node.eGet("children") as EList<EObject>;

function model(): { domain: EditingDomain; root: EObject; a: EObject; b: EObject } {
  const resourceSet = new ResourceSet();
  const resource = resourceSet.createResource("mem:/m.xmi");
  const root = create(Node);
  const a = create(Node);
  const b = create(Node);
  resource.contents.add(root);
  children(root).addAll([a, b]);
  return { domain: new EditingDomain(resourceSet), root, a, b };
}

/** A command of an application's own, which only says what it does. */
class RenameAll extends RecordingCommand {
  constructor(
    domain: EditingDomain,
    readonly root: EObject,
    readonly prefix: string,
  ) {
    super(domain, "Rename all");
  }

  protected prepare(): boolean {
    return true;
  }

  protected doExecute(): void {
    for (const node of [this.root, ...this.root.eAllContents()]) {
      node.eSet("name", `${this.prefix}${String(node.eGet("name"))}`);
    }
    children(this.root).add(create(Node));
  }
}

describe("recording commands", () => {
  it("undo and redo a custom command without undo code of its own", () => {
    const { domain, root, a } = model();
    a.eSet("name", "a");
    domain.execute(new RenameAll(domain, root, "x-"));
    expect(a.eGet("name")).toBe("x-a");
    expect(children(root).size).toBe(3);
    domain.commandStack.undo();
    expect(a.eGet("name")).toBe("a");
    expect(root.eIsSet("name")).toBe(false);
    expect(children(root).size).toBe(2);
    domain.commandStack.redo();
    expect(a.eGet("name")).toBe("x-a");
    expect(children(root).size).toBe(3);
  });

  it("record changes to objects outside the resource set", () => {
    const { domain } = model();
    const loose = create(Node);
    domain.execute(new SetCommand(domain, loose, Node.getEStructuralFeature("name")!, "loose"));
    domain.commandStack.undo();
    expect(loose.eIsSet("name")).toBe(false);
  });

  it("execute once only", () => {
    const { domain, a } = model();
    const command = new SetCommand(domain, a, Node.getEStructuralFeature("name")!, "n");
    command.execute();
    expect(() => command.execute()).toThrow(SapwoodError);
  });

  it("chain into a compound", () => {
    const { domain, a, b } = model();
    const name = Node.getEStructuralFeature("name")!;
    const chained = new SetCommand(domain, a, name, "1").chain(new SetCommand(domain, b, name, "2"));
    expect(chained).toBeInstanceOf(CompoundCommand);
    domain.execute(chained);
    domain.commandStack.undo();
    expect([a.eIsSet("name"), b.eIsSet("name")]).toEqual([false, false]);
  });
});

describe("can execute", () => {
  it("not when the feature cannot change or is not the owner's", () => {
    const { domain, a } = model();
    expect(new SetCommand(domain, a, Node.getEStructuralFeature("fixed")!, "x").canExecute()).toBe(false);
    const other = EcorePackage.getEClassifier("EClass") as EClass;
    expect(new SetCommand(domain, a, other.getEStructuralFeature("name")!, "x").canExecute()).toBe(false);
  });

  it("not for a value of the wrong type, or a cycle in containment", () => {
    const { domain, root, a } = model();
    expect(new SetCommand(domain, a, Node.getEStructuralFeature("name")!, 3).canExecute()).toBe(false);
    expect(new AddCommand(domain, a, Node.getEStructuralFeature("children")!, [root]).canExecute()).toBe(false);
  });

  it("not on a resource loaded read-only, unless the domain says otherwise", () => {
    const { domain, root, a } = model();
    const resource = root.eResource()!;
    const name = Node.getEStructuralFeature("name")!;
    domain.setReadOnly(resource, true);
    expect(new SetCommand(domain, a, name, "x").canExecute()).toBe(false);
    expect(new DeleteCommand(domain, [a]).canExecute()).toBe(false);
    domain.setReadOnly(resource, false);
    expect(new SetCommand(domain, a, name, "x").canExecute()).toBe(true);
  });

  it("not for an empty compound", () => {
    expect(new CompoundCommand().canExecute()).toBe(false);
  });

  it("unset as well as set", () => {
    const { domain, a } = model();
    a.eSet("name", "a");
    domain.execute(new SetCommand(domain, a, Node.getEStructuralFeature("name")!, UNSET_VALUE));
    expect(a.eIsSet("name")).toBe(false);
    domain.commandStack.undo();
    expect(a.eGet("name")).toBe("a");
  });
});

describe("delete", () => {
  it("takes a root out of its resource and clears references to it", () => {
    const { domain, root, a } = model();
    const resource = root.eResource()!;
    const other = create(Node);
    resource.contents.add(other);
    other.eSet("friend", a);
    domain.execute(new DeleteCommand(domain, [root]));
    expect(resource.contents.toArray()).toEqual([other]);
    expect(other.eGet("friend")).toBeNull();
    domain.commandStack.undo();
    expect(resource.contents.toArray()).toEqual([root, other]);
    expect(other.eGet("friend")).toBe(a);
  });
});

describe("command stack", () => {
  it("tells its listeners, and not for a command that cannot execute", () => {
    const stack = new CommandStack();
    const { domain, a } = model();
    let told = 0;
    const listener = (): void => {
      told++;
    };
    stack.addCommandStackListener(listener);
    stack.execute(new SetCommand(domain, a, Node.getEStructuralFeature("fixed")!, "x"));
    expect(told).toBe(0);
    stack.execute(new SetCommand(domain, a, Node.getEStructuralFeature("name")!, "x"));
    stack.undo();
    stack.redo();
    expect(told).toBe(3);
    stack.removeCommandStackListener(listener);
    stack.flush();
    expect(told).toBe(3);
  });

  it("needs a save again once the saved state can no longer be reached", () => {
    const stack = new CommandStack();
    const { domain, a } = model();
    const name = Node.getEStructuralFeature("name")!;
    stack.execute(new SetCommand(domain, a, name, "1"));
    stack.saveIsDone();
    stack.undo();
    stack.execute(new SetCommand(domain, a, name, "2"));
    stack.undo();
    expect(stack.isSaveNeeded).toBe(true);
  });
});
