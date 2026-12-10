import { namedSegment, positionalSegment } from "./ecore/fragments.js";
import { EClass, type EReference, type EStructuralFeature } from "./ecore/metaobjects.js";
import type { EList } from "./elist.js";
import { BasicEObject, internalDirectResourceOf, type EObject } from "./eobject.js";
import { illegalArgument } from "./errors.js";
import { create, createProxy } from "./factory.js";
import { globalRegistry, type PackageRegistry } from "./registry.js";
import { internalBeginLoad, internalEndLoad, internalSaved, type Resource } from "./resource.js";
import { relativizeURI, resolveURI, splitFragment } from "./uri.js";

/**
 * emfjson: the JSON format written by emfjson-jackson. The conformance suite's `emfjson`
 * scenarios record what that library writes and reads; this module is implemented to those
 * recordings. See docs/decisions/0006.
 */

/** A JSON value as `JSON.parse` returns it. */
export type JsonValue = null | boolean | number | string | JsonValue[] | { [key: string]: JsonValue };

type JsonObject = { [key: string]: JsonValue };

export interface EmfJsonSaveOptions {
  /**
   * Write `eClass` on root objects and on contained objects whose class differs from the type
   * of the reference that holds them. Default true. References always carry `eClass`.
   */
  serializeTypes?: boolean;
  /** Also write attributes that are not set but have a default value. Default false. */
  serializeDefaultValues?: boolean;
}

const CLASS_KEY = "eClass";
const REF_KEY = "$ref";

/**
 * Writes a resource's contents as an emfjson document: `[]` for no roots, one object for one
 * root, an array of objects otherwise. Never resolves proxies; a proxy is written as a reference
 * to its URI.
 */
export function saveEmfJson(resource: Resource, options: EmfJsonSaveOptions = {}): JsonValue {
  const writer = new Writer(resource, options);
  const roots = resource.contents.toArray();
  const document = roots.length === 1 ? writer.object(roots[0] as EObject, null) : roots.map((r) => writer.object(r, null));
  internalSaved(resource);
  return document;
}

/**
 * Reads an emfjson document into a resource that is not loaded yet; loading a loaded resource
 * does nothing. Classes are found through the resource set's package registry. A reference
 * that is a bare fragment becomes the object it names in this resource; any other reference
 * becomes a proxy with an absolute URI. A property the class has no persisted feature for is
 * skipped and reported in `resource.errors`. The resource counts as loaded afterwards even when
 * the document is rejected with an error.
 */
export function loadEmfJson(resource: Resource, document: JsonValue): void {
  if (resource.isLoaded) {
    return;
  }
  internalBeginLoad(resource);
  try {
    new Reader(resource).document(document);
  } finally {
    internalEndLoad(resource);
  }
}

class Writer {
  readonly #resource: Resource;
  readonly #types: boolean;
  readonly #defaults: boolean;

  constructor(resource: Resource, options: EmfJsonSaveOptions) {
    this.#resource = resource;
    this.#types = options.serializeTypes ?? true;
    this.#defaults = options.serializeDefaultValues ?? false;
  }

  /** An object with its features; `holder` is the containment reference it is written under. */
  object(object: EObject, holder: EReference | null): JsonObject {
    const out: JsonObject = {};
    const eClass = object.eClass();
    if (this.#types && (holder === null || holder.eReferenceType !== eClass)) {
      out[CLASS_KEY] = classURI(eClass);
    }
    for (const feature of eClass.eAllStructuralFeatures) {
      if (feature.transient || feature.derived || feature.name === null) {
        continue;
      }
      if (feature.isReference) {
        const reference = feature as EReference;
        if (!reference.container && object.eIsSet(feature)) {
          out[feature.name] = this.#references(object, reference);
        }
      } else if (object.eIsSet(feature)) {
        const value = object.eGet(feature);
        out[feature.name] = (feature.many ? (value as EList<unknown>).toArray() : value) as JsonValue;
      } else if (this.#defaults && !feature.many && feature.defaultValue != null) {
        out[feature.name] = feature.defaultValue as JsonValue;
      }
    }
    return out;
  }

  #references(object: EObject, reference: EReference): JsonValue {
    const one = (value: EObject): JsonObject =>
      reference.containment && !value.eIsProxy() && internalDirectResourceOf(value as BasicEObject) === null
        ? this.object(value, reference)
        : this.#reference(value);
    const value = object.eGet(reference);
    return reference.many ? (value as EList<EObject>).toArray().map(one) : one(value as EObject);
  }

  #reference(target: EObject): JsonObject {
    return { [CLASS_KEY]: classURI(target.eClass()), [REF_KEY]: this.#uriOf(target) };
  }

  /** The target's URI as seen from the resource being written. */
  #uriOf(target: EObject): string {
    let uri: string;
    if (target.eIsProxy()) {
      uri = target.eProxyURI() as string;
    } else {
      const resource = target.eResource();
      // An object in no resource is addressed by its path from its root, with no resource part.
      uri = resource === null ? `#/${detachedPath(target)}` : `${resource.uri}#${resource.getURIFragment(target) as string}`;
    }
    const [resourceURI, fragment] = splitFragment(uri);
    if (resourceURI === this.#resource.uri) {
      return fragment;
    }
    return `${relativizeURI(resourceURI, this.#resource.uri)}#${fragment}`;
  }
}

class Reader {
  readonly #resource: Resource;
  readonly #registry: PackageRegistry;
  /** References to set once the roots are in the resource, in document order. */
  readonly #pending: { holder: EObject; reference: EReference; entries: JsonValue[] }[] = [];

  constructor(resource: Resource) {
    this.#resource = resource;
    this.#registry = resource.resourceSet?.packageRegistry ?? globalRegistry;
  }

  document(document: JsonValue): void {
    if (!Array.isArray(document) && !isObject(document)) {
      throw illegalArgument("an emfjson document is an object or an array of objects");
    }
    const roots = (Array.isArray(document) ? document : [document]).map((root) => this.#object(root, null));
    for (const root of roots) {
      this.#resource.contents.add(root);
    }
    for (const { holder, reference, entries } of this.#pending) {
      for (const entry of entries) {
        put(holder, reference, this.#target(entry, reference));
      }
    }
  }

  #object(value: JsonValue, expected: EClass | null): EObject {
    if (!isObject(value)) {
      throw illegalArgument("an object is written as a JSON object");
    }
    const eClass = this.#classOf(value) ?? expected;
    if (eClass === null) {
      throw illegalArgument("a root object needs an 'eClass'");
    }
    const object = create(eClass);
    for (const [key, property] of Object.entries(value)) {
      if (key === CLASS_KEY) {
        continue;
      }
      const feature = eClass.getEStructuralFeature(key);
      if (feature === null || !persisted(feature)) {
        this.#resource.errors.push({ message: `unknown feature '${key}' for class '${eClass.name}'` });
        continue;
      }
      if (property === null) {
        continue;
      }
      const entries = this.#entries(feature, property);
      if (!feature.isReference) {
        for (const entry of entries) {
          put(object, feature, entry);
        }
      } else if ((feature as EReference).containment) {
        const reference = feature as EReference;
        for (const entry of entries) {
          const child = isObject(entry) && REF_KEY in entry ? this.#proxy(entry, reference) : this.#object(entry, reference.eReferenceType);
          put(object, reference, child);
        }
      } else {
        this.#pending.push({ holder: object, reference: feature as EReference, entries });
      }
    }
    return object;
  }

  /** The values a property holds: the elements of an array for a list, the value itself otherwise. */
  #entries(feature: EStructuralFeature, property: JsonValue): JsonValue[] {
    if (!feature.many) {
      return [property];
    }
    if (!Array.isArray(property)) {
      throw illegalArgument(`feature '${feature.name}' is a list and needs a JSON array`);
    }
    return property;
  }

  #target(entry: JsonValue, reference: EReference): EObject {
    if (!isObject(entry) || typeof entry[REF_KEY] !== "string") {
      throw illegalArgument(`reference '${reference.name}' needs objects with a '$ref'`);
    }
    const ref = entry[REF_KEY];
    if (!ref.includes("#")) {
      const found = this.#resource.getEObject(ref);
      if (found !== null) {
        return found;
      }
    }
    return this.#proxy(entry, reference);
  }

  #proxy(entry: JsonObject, reference: EReference): EObject {
    const ref = entry[REF_KEY];
    if (typeof ref !== "string") {
      throw illegalArgument(`reference '${reference.name}' needs a string '$ref'`);
    }
    const eClass = this.#classOf(entry) ?? reference.eReferenceType;
    if (eClass === null) {
      throw illegalArgument(`reference '${reference.name}' has no type`);
    }
    const [resourceURI, fragment] = ref.includes("#") ? splitFragment(ref) : ["", ref];
    return createProxy(eClass, `${resolveURI(resourceURI, this.#resource.uri)}#${fragment}`);
  }

  #classOf(value: JsonObject): EClass | null {
    const uri = value[CLASS_KEY];
    if (uri === undefined) {
      return null;
    }
    const found = typeof uri === "string" ? this.#registry.getEObject(uri) : null;
    if (!(found instanceof EClass)) {
      throw illegalArgument(`unknown class '${String(uri)}'`);
    }
    return found;
  }
}

/** Features a document can hold: not transient, not derived, and not a container reference. */
function persisted(feature: EStructuralFeature): boolean {
  return !feature.transient && !feature.derived && !(feature.isReference && (feature as EReference).container);
}

function put(object: EObject, feature: EStructuralFeature, value: unknown): void {
  if (feature.many) {
    (object.eGet(feature) as EList<unknown>).add(value);
  } else {
    object.eSet(feature, value);
  }
}

function isObject(value: JsonValue | undefined): value is JsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** A class's URI: its root package's namespace URI and its name-based path, such as `ns#//Book`. */
function classURI(eClass: EClass): string {
  const segments: string[] = [];
  let current: EObject = eClass;
  for (let container = current.eContainer(); container !== null; container = current.eContainer()) {
    segments.unshift(namedSegment(container, current) ?? (positionalSegment(container, current) as string));
    current = container;
  }
  const nsURI = (current as { nsURI?: string | null }).nsURI ?? "";
  return `${nsURI}#//${segments.join("/")}`;
}

/** The path of an object in no resource from its root: `/` for the root, `/@books.0` below it. */
function detachedPath(object: EObject): string {
  const segments: string[] = [];
  let current = object;
  for (let container = current.eContainer(); container !== null; container = current.eContainer()) {
    segments.unshift(positionalSegment(container, current) as string);
    current = container;
  }
  return `/${segments.join("/")}`;
}
