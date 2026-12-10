import { bootstrapEcore } from "./ecore/bootstrap.js";
import { ECORE_NS_URI, EPackage } from "./ecore/metaobjects.js";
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
 * Resolves a name-based fragment (`/`, `//Name`, `//Name/feature`) within a package. A segment
 * `name.n` selects the (n+1)th child with that name, as EMF writes for repeated names.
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
