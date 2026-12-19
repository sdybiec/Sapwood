import { bootstrapEcore } from "./ecore/bootstrap.js";
import { namedChild, positionalChild } from "./ecore/fragments.js";
import { ECORE_NS_URI, EPackage } from "./ecore/metaobjects.js";
import { internalSetFrozen, type BasicEObject, type EObject } from "./eobject.js";
import { illegalArgument } from "./errors.js";
import { compareVersions, versionOf } from "./versions.js";

/** Freezes every object in a package's containment tree. Frozen objects reject changes. */
export function freezePackage(pkg: EPackage): void {
  const visit = (object: EObject): void => {
    internalSetFrozen(object as BasicEObject);
    // Every contained object, including generic types that eContents leaves out.
    for (const child of (object as BasicEObject).eAllContained()) {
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
  /** The namespace URI of the version required, per family. */
  readonly #required = new Map<string, string>();
  /** The namespace URI of the newest version allowed, per family. */
  readonly #allowed = new Map<string, string>();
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
   * The namespace URIs registered here or in a parent for the family of `nsURI` (the URI
   * without its version), oldest first. Several versions of a package can be registered at
   * once; a namespace URI without a version gives just itself, if registered.
   */
  versions(nsURI: string): string[] {
    const family = versionOf(nsURI)?.family ?? null;
    const all = new Set<string>(this.#parent?.versions(nsURI) ?? []);
    for (const key of this.#packages.keys()) {
      if (family === null ? key === nsURI : versionOf(key)?.family === family) {
        all.add(key);
      }
    }
    const order = (key: string) => versionOf(key)?.version ?? { major: 0, minor: 0, patch: 0 };
    return [...all].sort((a, b) => compareVersions(order(a), order(b)));
  }

  /**
   * Declares that documents of a package's family must be at least at the version of `nsURI`.
   * `Resource.load` then refuses an older document with a `VersionMismatch`. A registry's own
   * requirement wins over its parent's.
   */
  require(nsURI: string): void {
    const versioned = versionOf(nsURI);
    if (versioned === null) {
      throw illegalArgument(`'${nsURI}' names no version`);
    }
    this.#required.set(versioned.family, nsURI);
  }

  /** The namespace URI of the version required for the family of `nsURI`, if any. */
  requiredVersion(nsURI: string): string | null {
    const family = versionOf(nsURI)?.family ?? null;
    if (family === null) {
      return null;
    }
    return this.#required.get(family) ?? this.#parent?.requiredVersion(nsURI) ?? null;
  }

  /**
   * Declares that the application works with documents of a package's family up to the version
   * of `nsURI`, as an application built on generated classes works only with the version it was
   * generated from. `Resource.load` then refuses a newer document with a `VersionMismatch`, even
   * when the newer version is registered, unless it is loaded with `readOnlyNewerVersions`. A
   * registry's own limit wins over its parent's.
   */
  allowUpTo(nsURI: string): void {
    const versioned = versionOf(nsURI);
    if (versioned === null) {
      throw illegalArgument(`'${nsURI}' names no version`);
    }
    this.#allowed.set(versioned.family, nsURI);
  }

  /** The namespace URI of the newest version allowed for the family of `nsURI`, if any. */
  newestAllowed(nsURI: string): string | null {
    const family = versionOf(nsURI)?.family ?? null;
    if (family === null) {
      return null;
    }
    return this.#allowed.get(family) ?? this.#parent?.newestAllowed(nsURI) ?? null;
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
 * an annotation by its source; `@feature` or `@feature.index` selects a child, such as a generic
 * type, by position. Escaping follows `ecore/fragments.ts`.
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
  return segment.startsWith("@") ? positionalChild(parent, segment) : namedChild(parent, segment);
}

/** The Ecore package, built from itself at module load and frozen. */
export const EcorePackage: EPackage = bootstrapEcore();

/** The global package registry. Holds Ecore from the start. */
export const globalRegistry = new PackageRegistry();
globalRegistry.register(EcorePackage);

if (EcorePackage.nsURI !== ECORE_NS_URI) {
  throw new Error("Ecore bootstrap produced the wrong namespace URI");
}
