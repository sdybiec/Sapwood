import { EListImpl, type EList } from "./elist.js";
import { MemberList } from "./feature-map.js";
import { internalDirectResourceOf, type BasicEObject, type EObject } from "./eobject.js";
import { illegalArgument } from "./errors.js";
import {
  internalBeginLoad,
  internalBeginSave,
  internalEndLoad,
  internalReportError,
  internalSaved,
  type Resource,
  type ResourceDiagnostic,
} from "./resource.js";

/**
 * What a format package, such as `@emf-sapwood/xmi`, needs from a resource beyond its public contract:
 * the bookkeeping Java EMF does around a load or a save. Application code has no use for it.
 */
export const formatSupport = {
  /** Starts a load: diagnostics are cleared, and adding roots does not yet mark the resource loaded. */
  beginLoad(resource: Resource): void {
    internalBeginLoad(resource);
  },
  /** Ends a load, whether it succeeded or not: the resource is loaded and counts as not modified. */
  endLoad(resource: Resource): void {
    internalEndLoad(resource);
  },
  /** Starts a save: the resource's errors and warnings are cleared. */
  beginSave(resource: Resource): void {
    internalBeginSave(resource);
  },
  /** Ends a save that succeeded: the resource counts as not modified. */
  endSave(resource: Resource): void {
    internalSaved(resource);
  },
  /** Adds an error to the resource and notifies its adapters. */
  reportError(resource: Resource, diagnostic: ResourceDiagnostic): void {
    internalReportError(resource, diagnostic);
  },
  /**
   * Inserts a value in a feature's list without the uniqueness check, as Java EMF does while it
   * reads a document; everything else is as `addAt`. A list the class computes, such as Ecore's
   * `eSuperTypes`, keeps its own checks.
   */
  insertUnchecked<T>(list: EList<T>, index: number, value: T): void {
    if (list instanceof EListImpl) {
      list.uncheckedAddAt(index, value);
    } else if (list instanceof MemberList && index === list.size) {
      // The values of a feature that belongs to a feature map: a new one goes to the map's end.
      list.loadAppend(value);
    } else {
      list.addAt(index, value);
    }
  },
  /** The resource an object is a root of, or null; an object can be a root and contained at once. */
  directResourceOf(object: EObject): Resource | null {
    return internalDirectResourceOf(object as BasicEObject);
  },
} as const;
