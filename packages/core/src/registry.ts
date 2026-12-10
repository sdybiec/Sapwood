import { bootstrapEcore } from "./ecore/bootstrap.js";
import { EAnnotation, ECORE_NS_URI, EPackage, type EReference } from "./ecore/metaobjects.js";
import type { EList } from "./elist.js";
import { internalSetFrozen, type BasicEObject, type EObject } from "./eobject.js";
import { illegalArgument } from "./errors.js";

/** Freezes every object in a package's containment tree. Frozen objects reject changes. */
export function freezePackage(pkg: EPackage): void {
  const visit = (object: EObject): void => {
    internalSetFrozen(object as BasicEObject);
    for (const child of object.eContents()) {
      visit(child);
    }
  };
  visit(pkg);
}

/**
 * Maps namespace URIs to packages. A registry can delegate to a parent, as a resource set's
 * registry falls back to the global one.
 */
export class PackageRegistry {
  readonly #packages = new Map<string, EPackage>();
  readonly #parent: PackageRegistry | null;

  constructor(parent: PackageRegistry | null = null) {
    this.#parent = parent;
  }

  /** Registers and freezes a package (and its subpackages, which share its tree). */
  register(pkg: EPackage): void {
    const nsURI = pkg.nsURI;
    if (nsURI === null) {
      throw illegalArgument("a package needs an nsURI to be registered");
    }
    freezePackage(pkg);
    this.#packages.set(nsURI, pkg);
  }

  getEPackage(nsURI: string): EPackage | null {
    return this.#packages.get(nsURI) ?? this.#parent?.getEPackage(nsURI) ?? null;
  }

  /**
   * Resolves a URI such as `http://www.eclipse.org/emf/2002/Ecore#//EClass/eSuperTypes` to a
   * metamodel object, using EMF's name-based fragments for packages.
   */
  getEObject(uri: string): EObject | null {
    const hash = uri.indexOf("#");
    if (hash < 0) {
      return null;
    }
    const pkg = this.getEPackage(uri.slice(0, hash));
    return pkg === null ? null : packageFragment(pkg, uri.slice(hash + 1));
  }
}

/**
 * Resolves a fragment (`/`, `//Name`, `//Name/feature`) within a package. A segment `name.n`
 * selects the (n+1)th child with that name, as EMF writes for repeated names; `%source%` selects
 * an annotation by its source, with `/` written as `%2F`; `@feature` or `@feature.index` selects
 * an unnamed child, such as a generic type, by position.
 */
export function packageFragment(pkg: EPackage, fragment: string): EObject | null {
  if (fragment === "/" || fragment === "") {
    return pkg;
  }
  if (!fragment.startsWith("//")) {
    return null;
  }
  let current: EObject = pkg;
  for (const segment of fragment.slice(2).split("/")) {
    const next = childNamed(current, segment);
    if (next === null) {
      return null;
    }
    current = next;
  }
  return current;
}

function childNamed(parent: EObject, segment: string): EObject | null {
  if (segment.startsWith("%") && segment.endsWith("%") && segment.length > 1) {
    const source = segment.slice(1, -1).replaceAll("%2F", "/");
    return parent.eContents().find((child) => child instanceof EAnnotation && child.source === source) ?? null;
  }
  if (segment.startsWith("@")) {
    const match = /^@([^.]+)(?:\.(\d+))?$/.exec(segment);
    const feature = match === null ? null : parent.eClass().getEStructuralFeature(match[1] as string);
    if (match === null || feature === null || !feature.isReference || !(feature as EReference).containment) {
      return null;
    }
    const value = parent.eGet(feature);
    if (feature.many) {
      return match[2] === undefined ? null : ((value as EList<EObject>).toArray()[Number(match[2])] ?? null);
    }
    return match[2] === undefined ? ((value as EObject | null) ?? null) : null;
  }
  const named = (name: string): EObject[] =>
    parent.eContents().filter((child) => child.eClass().getEStructuralFeature("name") !== null && child.eGet("name") === name);
  const exact = named(segment);
  if (exact.length > 0) {
    return exact[0] as EObject;
  }
  const match = /^(.*)\.(\d+)$/.exec(segment);
  if (match === null) {
    return null;
  }
  return named(match[1] as string)[Number(match[2])] ?? null;
}

/** The Ecore package, built from itself at module load and frozen. */
export const EcorePackage: EPackage = bootstrapEcore();

/** The global package registry. Holds Ecore from the start. */
export const globalRegistry = new PackageRegistry();
globalRegistry.register(EcorePackage);

if (EcorePackage.nsURI !== ECORE_NS_URI) {
  throw new Error("Ecore bootstrap produced the wrong namespace URI");
}
