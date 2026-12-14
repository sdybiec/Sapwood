// The conformance suite's canonical tree format (conformance/README.md): loading metamodels
// written by the Java harness, and dumping packages for the bootstrap comparison. Test
// infrastructure only; emfjson replaces it in phase 1.

import {
  create,
  type EClass,
  type EList,
  type EObject,
  type EPackage,
  type EReference,
  type PackageRegistry,
} from "../../src/index.js";

export interface TreeNode {
  readonly $id: string;
  readonly eClass: string;
  readonly [feature: string]: unknown;
}

interface Ref {
  readonly $ref: string;
}

/** Builds a package from its canonical tree, creating Ecore objects reflectively. */
export function loadTree(root: TreeNode, registry: PackageRegistry): EPackage {
  const byId = new Map<string, EObject>();
  const deferred: (() => void)[] = [];
  const resolve = (ref: Ref): EObject => {
    const found = byId.get(ref.$ref) ?? registry.getEObject(ref.$ref);
    if (found === null) {
      throw new Error(`unresolved reference ${ref.$ref}`);
    }
    return found;
  };
  const build = (node: TreeNode): EObject => {
    const eClass = registry.getEObject(node.eClass) as EClass | null;
    if (eClass === null) {
      throw new Error(`unknown class ${node.eClass}`);
    }
    const object = create(eClass);
    byId.set(node.$id, object);
    for (const [key, value] of Object.entries(node)) {
      if (key === "$id" || key === "eClass") {
        continue;
      }
      const feature = eClass.getEStructuralFeature(key);
      if (feature === null) {
        throw new Error(`class ${eClass.name} has no feature ${key}`);
      }
      if (!feature.isReference) {
        object.eSet(feature, value);
      } else if ((feature as EReference).containment) {
        object.eSet(feature, feature.many ? (value as TreeNode[]).map(build) : build(value as TreeNode));
      } else {
        deferred.push(() => object.eSet(feature, feature.many ? (value as Ref[]).map(resolve) : resolve(value as Ref)));
      }
    }
    return object;
  };
  const pkg = build(root) as EPackage;
  for (const set of deferred) {
    set();
  }
  return pkg;
}

/**
 * EMF's name-based fragment of an object in a package. A name shared with earlier siblings gets
 * a `.n` suffix, n being how many come before it (recorded in `bootstrap/ecore-package`).
 */
export function fragmentOf(object: EObject): string {
  const segments: string[] = [];
  for (let current: EObject | null = object; current?.eContainer() != null; current = current.eContainer()) {
    segments.unshift(segmentOf(current, current.eContainer() as EObject));
  }
  return segments.length === 0 ? "/" : `//${segments.join("/")}`;
}

/**
 * One segment of EMF's fragment for a metamodel object, as recorded in `bootstrap/ecore-package`:
 * a named object uses its name, with `.n` when n earlier siblings share it; an annotation uses
 * its source between percent signs, with `/` written as `%2F`; anything else uses its position,
 * `@feature` or `@feature.index`.
 */
function segmentOf(object: EObject, container: EObject): string {
  const named = (o: EObject): boolean => o.eClass().getEStructuralFeature("name") !== null;
  if (named(object)) {
    const name = String(object.eGet("name"));
    const siblings = container.eContents();
    const earlier = siblings.slice(0, siblings.indexOf(object)).filter((s) => named(s) && s.eGet("name") === name).length;
    return earlier === 0 ? name : `${name}.${earlier}`;
  }
  if (object.eClass().name === "EAnnotation") {
    // A missing source is a lone percent sign (`xmi/annotations`).
    const source = object.eGet("source") as string | null;
    return `%${source === null ? "%" : source.replaceAll("/", "%2F")}%`;
  }
  const feature = object.eContainmentFeature() as EReference;
  return feature.many ? `@${feature.name}.${(container.eGet(feature) as EList<EObject>).indexOf(object)}` : `@${feature.name}`;
}

export function rootOf(object: EObject): EObject {
  let current = object;
  while (current.eContainer() !== null) {
    current = current.eContainer() as EObject;
  }
  return current;
}

/** Writes a containment tree in canonical form, leaving out features named in `exclude`. */
export function dumpTree(root: EObject, exclude: readonly string[] = []): TreeNode {
  const dump = (object: EObject): TreeNode => {
    const node: Record<string, unknown> = { $id: fragmentOf(object), eClass: uriOf(object.eClass()) };
    for (const feature of object.eClass().eAllStructuralFeatures) {
      if (feature.derived || feature.transient || exclude.includes(feature.name ?? "") || !object.eIsSet(feature)) {
        continue;
      }
      const single = (value: unknown): unknown => {
        if (!feature.isReference) {
          return value;
        }
        const target = value as EObject;
        if ((feature as EReference).containment) {
          return dump(target);
        }
        return { $ref: rootOf(target) === root ? fragmentOf(target) : uriOf(target) };
      };
      const value = object.eGet(feature);
      node[feature.name as string] = feature.many ? [...(value as EList<unknown>)].map(single) : single(value);
    }
    return node as TreeNode;
  };
  return dump(root);
}

function uriOf(object: EObject): string {
  const pkg = rootOf(object) as EPackage;
  return `${pkg.nsURI}#${fragmentOf(object)}`;
}

