import { create, EcorePackage, type EClass, type EList, type EObject, type EPackage } from "@emf-sapwood/core";

/** A package with one class: a node with a name, a list of labels, child nodes and a friend. */
export function nodeClass(): EClass {
  const ecore = EcorePackage;
  const make = (name: string): EObject => create(ecore.getEClassifier(name) as EClass);
  const pkg = make("EPackage") as EPackage;
  pkg.eSet("name", "t");
  pkg.eSet("nsURI", "http://sapwood.example/signals-test");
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
  feature("EReference", "friend", node, false);
  (pkg.eGet("eClassifiers") as EList<EObject>).add(node);
  return node;
}
