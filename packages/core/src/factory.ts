import { ECORE_CONSTRUCTORS } from "./ecore/bootstrap.js";
import { ECORE_NS_URI, factoryHooks, type EClass } from "./ecore/metaobjects.js";
import { BasicEObject, internalSetProxyURI, type EObject } from "./eobject.js";
import { illegalArgument } from "./errors.js";
import type { URI } from "./uri.js";

/** A class whose instances stand for objects of an `EClass`, as generated code provides. */
export type InstanceConstructor = new (eClass: EClass) => BasicEObject;

const constructors = new WeakMap<EClass, InstanceConstructor>();

/**
 * Makes `create` build objects of `eClass` with the given constructor, or with the default again
 * when given null. Generated packages call this on import, so that objects a reader or a factory
 * creates are instances of the generated classes. The constructor gets the `EClass` and must pass
 * it on to `BasicEObject`.
 */
export function setInstanceConstructor(eClass: EClass, ctor: InstanceConstructor | null): void {
  if (ctor === null) {
    constructors.delete(eClass);
  } else {
    constructors.set(eClass, ctor);
  }
}

/**
 * Creates an instance of a class. Ecore's own classes get their metaobject implementation; a
 * class given a constructor with {@link setInstanceConstructor} gets an instance of it; every
 * other class gets a dynamic object.
 */
export function create(eClass: EClass): EObject {
  if (eClass.abstract || eClass.interface) {
    throw illegalArgument(`class '${eClass.name}' is abstract`);
  }
  const generated = constructors.get(eClass);
  if (generated !== undefined) {
    return new generated(eClass);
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
