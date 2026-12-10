import { ECORE_CONSTRUCTORS } from "./ecore/bootstrap.js";
import { ECORE_NS_URI, factoryHooks, type EClass } from "./ecore/metaobjects.js";
import { BasicEObject, internalSetProxyURI, type EObject } from "./eobject.js";
import { illegalArgument } from "./errors.js";
import type { URI } from "./uri.js";

/**
 * Creates an instance of a class. Ecore's own classes get their metaobject implementation;
 * every other class gets a dynamic object.
 */
export function create(eClass: EClass): EObject {
  if (eClass.abstract || eClass.interface) {
    throw illegalArgument(`class '${eClass.name}' is abstract`);
  }
  if (eClass.ePackage?.nsURI === ECORE_NS_URI) {
    const ctor = ECORE_CONSTRUCTORS[eClass.name ?? ""];
    if (ctor !== undefined) {
      return new ctor(eClass);
    }
  }
  return new BasicEObject(eClass);
}

/**
 * Creates a proxy: an object of the given class that stands in for the object at `uri`
 * (`resource#fragment`), given as a URI or its text, until it is resolved.
 */
export function createProxy(eClass: EClass, uri: URI | string): EObject {
  const proxy = create(eClass);
  internalSetProxyURI(proxy as BasicEObject, uri);
  return proxy;
}

factoryHooks.create = create;
