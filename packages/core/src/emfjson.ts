import { namedSegment, positionalSegment } from "./ecore/fragments.js";
import { createFromString, isSinglePrecision, singleLiteral, storedValue, valueKind } from "./ecore/data-types.js";
import { Decimal } from "./decimal.js";
import { type Zone, zoneOf } from "./time-zone.js";
import {
  EClass,
  EEnumLiteral,
  type EAttribute,
  type EDataType,
  type EEnum,
  type EReference,
  type EStructuralFeature,
} from "./ecore/metaobjects.js";
import { EListImpl, type EList } from "./elist.js";
import {
  BasicEObject,
  checkReferenceValue,
  internalDirectResourceOf,
  internalListOf,
  internalSetContainer,
  internalSlotsOf,
  sameValue,
  type EObject,
} from "./eobject.js";
import { illegalArgument, unsupported } from "./errors.js";
import { create, createProxy } from "./factory.js";
import { globalRegistry, type PackageRegistry } from "./registry.js";
import { internalBeginLoad, internalBeginSave, internalEndLoad, internalSaved, type Resource } from "./resource.js";
import { defaultResourceFormats, type ResourceFormat } from "./storage.js";
import { relativizeURI, resolveURI, splitFragment, type URI } from "./uri.js";

/**
 * emfjson: the JSON format written by emfjson-jackson. The conformance suite's `emfjson`
 * scenarios record what that library writes and reads; this module is implemented to those
 * recordings. See docs/decisions/0006.
 */

/**
 * A value in an emfjson document: a JSON value as `JSON.parse` returns it, a `bigint` or a
 * `Decimal`. emfjson writes `ELong` and `EBigInteger` values as JSON numbers of any size, which a
 * JavaScript number cannot hold, so the writer produces a `bigint` for them. It writes an
 * `EBigDecimal` with every digit, and an `EFloat` as the shortest number that reads back as the
 * same float, so the writer produces a `Decimal` for those: a JSON number with exactly its
 * digits. `JSON.stringify` refuses both; use {@link stringifyEmfJson} to write the document as text.
 */
export type JsonValue = null | boolean | number | bigint | Decimal | string | JsonValue[] | { [key: string]: JsonValue };

type JsonObject = { [key: string]: JsonValue };

export interface EmfJsonSaveOptions {
  /**
   * Write `eClass` on root objects and on contained objects whose class differs from the type
   * of the reference that holds them. Default true. References always carry `eClass`.
   */
  serializeTypes?: boolean;
  /** Also write attributes that are not set but have a default value. Default false. */
  serializeDefaultValues?: boolean;
  /**
   * Write each object's ID in the resource as `@id`, or `null` when it has none. Default false.
   * References use IDs as fragments either way.
   */
  useIds?: boolean;
  /**
   * The time zone dates are written in, as local times without an offset: `UTC` (the default), an
   * offset such as `+01:00`, or an IANA name such as `Europe/Berlin`. emfjson-jackson writes the
   * Java machine's zone (ADR 0028).
   */
  timeZone?: string;
}

/** Options for {@link loadEmfJson}, named after emfjson-jackson's. */
export interface EmfJsonLoadOptions {
  /** Read `@id` as the object's ID in the resource. Default false: `@id` is an unknown property. */
  useIds?: boolean;
  /** The time zone dates are read in; UTC by default. See {@link EmfJsonSaveOptions.timeZone}. */
  timeZone?: string;
}

const CLASS_KEY = "eClass";
const ID_KEY = "@id";
const REF_KEY = "$ref";

/**
 * Writes a resource's contents as an emfjson document: `[]` for no roots, one object for one
 * root, an array of objects otherwise. Never resolves proxies; a proxy is written as a reference
 * to its URI.
 */
export function saveEmfJson(resource: Resource, options: EmfJsonSaveOptions = {}): JsonValue {
  internalBeginSave(resource);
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
export function loadEmfJson(resource: Resource, document: JsonValue, options: EmfJsonLoadOptions = {}): void {
  if (resource.isLoaded) {
    return;
  }
  internalBeginLoad(resource);
  try {
    new Reader(resource, options).document(document);
  } finally {
    internalEndLoad(resource);
  }
}

/** Writes a document as JSON text, with `bigint` and `Decimal` values as plain JSON numbers. */
export function stringifyEmfJson(document: JsonValue): string {
  if (typeof document === "bigint" || document instanceof Decimal) {
    return document.toString();
  }
  if (Array.isArray(document)) {
    return `[${document.map(stringifyEmfJson).join(",")}]`;
  }
  if (typeof document === "object" && document !== null) {
    const members = Object.entries(document).map(([key, value]) => `${JSON.stringify(key)}:${stringifyEmfJson(value)}`);
    return `{${members.join(",")}}`;
  }
  return JSON.stringify(document);
}

/**
 * Reads JSON text as a document. An integer too large for a JavaScript number to hold exactly
 * becomes a `bigint`, so `ELong` and `EBigInteger` values survive. Any other number whose text
 * a JavaScript number does not give back, such as `1.10`, `1E+400` or `1.0E10`, becomes a
 * `Decimal`, so an `EBigDecimal` keeps every digit; everything else is as `JSON.parse` returns it. Throws `IllegalArgument` for text that is not JSON.
 */
export function parseEmfJson(text: string): JsonValue {
  if (exactAsNumbers(text)) {
    try {
      return JSON.parse(text) as JsonValue;
    } catch {
      // Not JSON: the parser below says where.
    }
  }
  return new Parser(text).document();
}

/**
 * Whether every number in the text is one `JSON.parse` reads exactly, so its result is the
 * parser's: a safe integer, or a number whose text a JavaScript number gives back. Strings are
 * skipped whole; text that is not JSON is left to `JSON.parse` to refuse.
 */
function exactAsNumbers(text: string): boolean {
  const length = text.length;
  let i = 0;
  while (i < length) {
    const c = text.charCodeAt(i);
    if (c === 0x22) {
      // A string: jump to the quote that ends it, past escaped ones.
      let end = text.indexOf('"', i + 1);
      while (end > 0 && escaped(text, end)) {
        end = text.indexOf('"', end + 1);
      }
      if (end < 0) {
        return true;
      }
      i = end + 1;
    } else if (c === 0x2d || (c >= 0x30 && c <= 0x39)) {
      // Most numbers are plain: at most 15 significant digits, no exponent, no trailing zero after
      // a point, and not below 1e-6. Those read back as written; only others are converted.
      let j = i;
      let significant = 0;
      let zerosAfterPoint = 0;
      let point = false;
      let plain = true;
      let last = 0;
      for (; j < length; j++) {
        const d = text.charCodeAt(j);
        if (d >= 0x30 && d <= 0x39) {
          if (significant > 0 || d !== 0x30) {
            significant++;
          } else if (point) {
            zerosAfterPoint++;
          }
          last = d;
        } else if (d === 0x2e) {
          point = true;
        } else if (d === 0x65 || d === 0x45 || d === 0x2b) {
          plain = false;
        } else if (d !== 0x2d || j !== i) {
          if (d === 0x2d) {
            plain = false;
            continue;
          }
          break;
        }
      }
      if (!plain || significant > 15 || (point && last === 0x30) || zerosAfterPoint > 5) {
        const token = text.slice(i, j);
        const value = Number(token);
        if (point || !plain ? String(value) !== token : !Number.isSafeInteger(value)) {
          return false;
        }
      }
      i = j;
    } else {
      i++;
    }
  }
  return true;
}

/** Whether the quote at `at` is escaped: an odd number of backslashes before it. */
function escaped(text: string, at: number): boolean {
  let count = 0;
  for (let k = at - 1; k >= 0 && text.charCodeAt(k) === 0x5c; k--) {
    count++;
  }
  return count % 2 === 1;
}

/** Options for {@link createEmfJsonFormat}: those of saving and loading that make sense for both. */
export interface EmfJsonFormatOptions {
  /** The time zone dates are written and read in; UTC by default. */
  timeZone?: string;
}

/**
 * emfjson as a resource format with options, for example
 * `createEmfJsonFormat({ timeZone: "Europe/Berlin" })`.
 */
export function createEmfJsonFormat(options: EmfJsonFormatOptions = {}): ResourceFormat {
  zoneOf(options.timeZone);
  const zone = options.timeZone === undefined ? {} : { timeZone: options.timeZone };
  return {
    contentType: "application/json",
    read(resource, contents) {
      let document: JsonValue;
      try {
        document = parseEmfJson(new TextDecoder("utf-8", { fatal: true }).decode(contents));
      } catch (e) {
        // Text that cannot be read is a failed load like any other: the resource counts as loaded.
        internalBeginLoad(resource);
        internalEndLoad(resource);
        throw e instanceof TypeError ? illegalArgument("the document is not UTF-8 text") : e;
      }
      loadEmfJson(resource, document, zone);
    },
    write(resource) {
      return new TextEncoder().encode(stringifyEmfJson(saveEmfJson(resource, zone)));
    },
    rootNsURI(contents) {
      return emfJsonRootNsURI(contents);
    },
  };
}

/**
 * emfjson as a resource format: UTF-8 JSON text, dates in UTC. Registered for the
 * `application/json` content type and the `json` extension.
 */
export const emfJsonFormat: ResourceFormat = createEmfJsonFormat();

/**
 * The namespace URI of an emfjson document's first root: the package part of the first `eClass`
 * in the text, which is the first root's. Null when there is none, as in a document written
 * without types.
 */
export function emfJsonRootNsURI(contents: Uint8Array): string | null {
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(contents);
  } catch {
    return null;
  }
  // An unescaped "eClass" followed by a colon is a key: inside a JSON string, quotes are escaped.
  const match = /"eClass"\s*:\s*"((?:[^"\\]|\\.)*)"/.exec(text);
  if (match === null) {
    return null;
  }
  let uri: string;
  try {
    uri = JSON.parse(`"${match[1] ?? ""}"`) as string;
  } catch {
    return null;
  }
  const hash = uri.indexOf("#");
  return hash < 0 ? null : uri.slice(0, hash);
}

defaultResourceFormats.registerContentType("application/json", emfJsonFormat);
defaultResourceFormats.register("json", emfJsonFormat);

/** A strict JSON parser (RFC 8259) that keeps large integers exact. */
class Parser {
  readonly #text: string;
  #at = 0;

  constructor(text: string) {
    this.#text = text;
  }

  document(): JsonValue {
    const value = this.#value();
    this.#space();
    if (this.#at < this.#text.length) {
      this.#fail();
    }
    return value;
  }

  #fail(): never {
    throw illegalArgument(`the document is not JSON: unexpected input at position ${this.#at}`);
  }

  #space(): void {
    while (" \t\n\r".includes(this.#text.charAt(this.#at)) && this.#at < this.#text.length) {
      this.#at++;
    }
  }

  #take(expected: string): void {
    if (!this.#text.startsWith(expected, this.#at)) {
      this.#fail();
    }
    this.#at += expected.length;
  }

  #value(): JsonValue {
    this.#space();
    const c = this.#text.charAt(this.#at);
    switch (c) {
      case "{":
        return this.#object();
      case "[":
        return this.#array();
      case '"':
        return this.#string();
      case "t":
        this.#take("true");
        return true;
      case "f":
        this.#take("false");
        return false;
      case "n":
        this.#take("null");
        return null;
      default:
        return this.#number();
    }
  }

  #object(): JsonValue {
    const out: JsonObject = {};
    this.#take("{");
    this.#space();
    if (this.#text.charAt(this.#at) === "}") {
      this.#at++;
      return out;
    }
    for (;;) {
      this.#space();
      const key = this.#string();
      this.#space();
      this.#take(":");
      // Defined as an own property, so a key such as __proto__ is data like any other.
      Object.defineProperty(out, key, { value: this.#value(), enumerable: true, writable: true, configurable: true });
      this.#space();
      if (this.#text.charAt(this.#at) === "}") {
        this.#at++;
        return out;
      }
      this.#take(",");
    }
  }

  #array(): JsonValue {
    const out: JsonValue[] = [];
    this.#take("[");
    this.#space();
    if (this.#text.charAt(this.#at) === "]") {
      this.#at++;
      return out;
    }
    for (;;) {
      out.push(this.#value());
      this.#space();
      if (this.#text.charAt(this.#at) === "]") {
        this.#at++;
        return out;
      }
      this.#take(",");
    }
  }

  #string(): string {
    const match = /"(?:[^"\\\u0000-\u001f]|\\(?:["\\/bfnrt]|u[0-9a-fA-F]{4}))*"/y;
    match.lastIndex = this.#at;
    const found = match.exec(this.#text);
    if (found === null) {
      this.#fail();
    }
    this.#at = match.lastIndex;
    return JSON.parse(found[0]) as string;
  }

  #number(): number | bigint | Decimal {
    const match = /-?(?:0|[1-9][0-9]*)(\.[0-9]+)?([eE][+-]?[0-9]+)?/y;
    match.lastIndex = this.#at;
    const found = match.exec(this.#text);
    if (found === null) {
      this.#fail();
    }
    this.#at = match.lastIndex;
    const value = Number(found[0]);
    const integer = found[1] === undefined && found[2] === undefined;
    if (integer) {
      return Number.isSafeInteger(value) ? value : BigInt(found[0]);
    }
    return String(value) === found[0] ? value : Decimal.parse(found[0]);
  }
}

class Writer {
  readonly #resource: Resource;
  readonly #types: boolean;
  readonly #defaults: boolean;
  readonly #ids: boolean;
  readonly #zone: Zone;

  constructor(resource: Resource, options: EmfJsonSaveOptions) {
    this.#resource = resource;
    this.#zone = zoneOf(options.timeZone);
    this.#ids = options.useIds ?? false;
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
    if (this.#ids) {
      out[ID_KEY] = this.#resource.getID(object);
    }
    for (const feature of eClass.eAllStructuralFeatures) {
      if (!persisted(feature) || feature.name === null) {
        continue;
      }
      if (feature.isReference) {
        const reference = feature as EReference;
        if (!reference.container && object.eIsSet(feature)) {
          const map = mapFeatures(reference);
          out[feature.name] = map === null ? this.#references(object, reference) : this.#map(object, reference, map);
        }
      } else if (object.eIsSet(feature)) {
        if (feature.isFeatureMap) {
          // emfjson-jackson fails here too; the format has no form for a feature map.
          throw unsupported(`emfjson cannot hold the feature map '${feature.name}'`);
        }
        const value = object.eGet(feature);
        const single = isSingle(feature);
        out[feature.name] = feature.many
          ? (value as EList<unknown>).toArray().map((each) => toJson(each, single, this.#zone))
          : toJson(value, single, this.#zone);
      } else if (this.#defaults && !feature.many && feature.defaultValue != null) {
        out[feature.name] = toJson(feature.defaultValue, isSingle(feature), this.#zone);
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

  /** A map: one JSON object with a member for each entry, in the order of the entries. */
  #map(object: EObject, reference: EReference, map: MapFeatures): JsonObject {
    const out: JsonObject = {};
    for (const entry of object.eGet(reference) as EList<EObject>) {
      out[String(toJson(entry.eGet(map.key), false, this.#zone))] = toJson(entry.eGet(map.value), false, this.#zone);
    }
    return out;
  }

  #reference(target: EObject): JsonObject {
    return { [CLASS_KEY]: classURI(target.eClass()), [REF_KEY]: this.#uriOf(target) };
  }

  /** The target's URI as seen from the resource being written. */
  #uriOf(target: EObject): string {
    let uri: string;
    if (target.eIsProxy()) {
      uri = (target.eProxyURI() as URI).toString();
    } else {
      const resource = target.eResource();
      // An object in no resource is addressed by its path from its root, with no resource part.
      uri = resource === null ? `#/${detachedPath(target)}` : `${resource.uri}#${resource.getURIFragment(target) as string}`;
    }
    const [resourceURI, fragment] = splitFragment(uri);
    if (resourceURI === this.#resource.uri.toString()) {
      return fragment;
    }
    return `${relativizeURI(resourceURI, this.#resource.uri.toString())}#${fragment}`;
  }
}

class Reader {
  readonly #resource: Resource;
  readonly #registry: PackageRegistry;
  /** References to set once the roots are in the resource, in document order. */
  readonly #pending: { holder: EObject; reference: EReference; entries: JsonValue[] }[] = [];

  readonly #ids: boolean;
  readonly #zone: Zone;

  constructor(resource: Resource, options: EmfJsonLoadOptions) {
    this.#resource = resource;
    this.#zone = zoneOf(options.timeZone);
    this.#ids = options.useIds ?? false;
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
    // A new plain object that nothing observes yet: its values can go straight into its slots.
    const plan = directLoading && object.constructor === BasicEObject ? planOf(eClass) : null;
    for (const key in value) {
      const property = value[key] as JsonValue;
      const step = plan === null || key === CLASS_KEY || key === ID_KEY ? undefined : plan.get(key);
      if (step === undefined) {
        this.#property(object, eClass, key, property);
      } else if (property !== null) {
        this.#fill(object as BasicEObject, step, property);
      }
    }
    return object;
  }

  /** Reads one property of an object the way any object's is read: through its features. */
  #property(object: EObject, eClass: EClass, key: string, property: JsonValue): void {
    if (key === CLASS_KEY) {
      return;
    }
    if (key === ID_KEY && this.#ids) {
      if (typeof property === "string") {
        this.#resource.setID(object, property);
      } else if (property !== null) {
        throw illegalArgument("'@id' is a string");
      }
      return;
    }
    const feature = eClass.getEStructuralFeature(key);
    if (feature === null || !persisted(feature) || feature.isFeatureMap) {
      this.#resource.errors.push({ message: `unknown feature '${key}' for class '${eClass.name}'` });
      return;
    }
    if (property === null) {
      return;
    }
    const map = feature.isReference ? mapFeatures(feature as EReference) : null;
    if (map !== null) {
      if (!isObject(property)) {
        throw illegalArgument(`feature '${feature.name}' is a map and needs a JSON object`);
      }
      for (const [name, held] of Object.entries(property)) {
        const entry = create(map.entry);
        entry.eSet(map.key, this.#value(map.key.eAttributeType as EDataType, name, map.key));
        if (held !== null) {
          entry.eSet(map.value, this.#value(map.value.eAttributeType as EDataType, held, map.value));
        }
        put(object, feature, entry);
      }
      return;
    }
    const entries = this.#entries(feature, property);
    if (!feature.isReference) {
      const type = (feature as EAttribute).eAttributeType;
      for (const entry of entries) {
        put(object, feature, type === null ? entry : this.#value(type, entry, feature));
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

  /**
   * Puts a feature's values straight into a new object's slots, as `put` would leave them but
   * without its checks and notifications: nothing observes the object yet, no containment child
   * read here has a container, and the object's class computes none of its features.
   */
  #fill(object: BasicEObject, step: Step, property: JsonValue): void {
    const { feature, id } = step;
    if (feature.many && !Array.isArray(property)) {
      throw illegalArgument(`feature '${feature.name}' is a list and needs a JSON array`);
    }
    if (step.kind === "reference") {
      this.#pending.push({ holder: object, reference: feature as EReference, entries: this.#entries(feature, property) });
      return;
    }
    if (step.kind === "attribute") {
      if (!feature.many) {
        internalSlotsOf(object)[id] = this.#attribute(step, property);
        return;
      }
      const values: unknown[] = [];
      for (const entry of property as JsonValue[]) {
        const value = this.#attribute(step, entry);
        if (!feature.unique || !values.some((kept) => sameValue(kept, value))) {
          values.push(value);
        }
      }
      (internalListOf(object, id, feature) as EListImpl<unknown>).internalFill(values);
      return;
    }
    const reference = feature as EReference;
    if (!feature.many) {
      const child = this.#child(property, reference);
      internalSetContainer(child, object, reference);
      internalSlotsOf(object)[id] = child;
      return;
    }
    const children: BasicEObject[] = [];
    for (const entry of property as JsonValue[]) {
      const child = this.#child(entry, reference);
      internalSetContainer(child, object, reference);
      children.push(child);
    }
    (internalListOf(object, id, feature) as EListImpl<unknown>).internalFill(children);
  }

  #child(entry: JsonValue, reference: EReference): BasicEObject {
    const child = isObject(entry) && REF_KEY in entry ? this.#proxy(entry, reference) : this.#object(entry, reference.eReferenceType);
    checkReferenceValue(reference, child);
    return child;
  }

  /** An attribute value as it is stored, read without the general decoder where its type allows. */
  #attribute(step: Step, entry: JsonValue): unknown {
    switch (step.value) {
      case "plain":
        return entry;
      case "integer":
        if (typeof entry === "number" && Number.isInteger(entry)) {
          return entry;
        }
        break;
      case "double":
        if (typeof entry === "number") {
          return entry;
        }
        break;
      case "boolean":
        if (typeof entry === "boolean") {
          return entry;
        }
        break;
    }
    const type = (step.feature as EAttribute).eAttributeType;
    return storedValue(step.feature, type === null ? entry : this.#value(type, entry, step.feature));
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
    return createProxy(eClass, `${resolveURI(resourceURI, this.#resource.uri.toString())}#${fragment}`);
  }

  /** An attribute value from its JSON form, in the forms the conformance suite records being read. */
  #value(type: EDataType, entry: JsonValue, feature: EStructuralFeature): unknown {
    const refuse = (): never => {
      throw illegalArgument(`'${stringifyEmfJson(entry)}' is not a value for attribute '${feature.name}'`);
    };
    const numeric = (): number | bigint =>
      typeof entry === "number" || typeof entry === "bigint"
        ? entry
        : entry instanceof Decimal
          ? Number(entry.toString())
          : typeof entry === "string" && entry.trim() !== ""
            ? Number(entry)
            : refuse();
    switch (valueKind(type)) {
      case "enum": {
        // An enum is written by its literal. emfjson-jackson writes the elements of an enum
        // list as references to the literals, which is accepted here too.
        const literals = (type as EEnum).eLiterals.toArray();
        const ref = isObject(entry) ? entry[REF_KEY] : undefined;
        const found =
          typeof ref === "string" ? this.#registry.getEObject(ref) : literals.find((l) => l.literal === entry);
        return found instanceof EEnumLiteral && literals.includes(found) ? found : refuse();
      }
      case "integer": {
        const value = Number(numeric());
        return Number.isInteger(value) ? value : refuse();
      }
      case "float": {
        const value = Number(numeric());
        return Number.isNaN(value) && entry !== "NaN" ? refuse() : value;
      }
      case "bigint":
        try {
          return typeof entry === "string" ? BigInt(entry) : BigInt(numeric());
        } catch {
          return refuse();
        }
      case "decimal":
        // Every digit as written, the scale included, as Java EMF reads a BigDecimal
        // (`emfjson/load-decimals`). A number JSON.parse gave is read from its shortest text.
        if (entry instanceof Decimal) {
          return entry;
        }
        try {
          return typeof entry === "number" && Number.isFinite(entry)
            ? Decimal.parse(String(entry))
            : typeof entry === "bigint"
              ? Decimal.parse(entry.toString())
              : typeof entry === "string"
                ? createFromString(type, entry)
                : refuse();
        } catch {
          return refuse();
        }
      case "boolean":
        return typeof entry === "boolean" ? entry : refuse();
      case "char":
        return typeof entry === "string" && [...entry].length === 1 ? entry : refuse();
      case "date":
        return dateFrom(entry, this.#zone) ?? refuse();
      case "bytes":
        return bytesFrom(entry) ?? refuse();
      default:
        return entry;
    }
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

interface MapFeatures {
  readonly entry: EClass;
  readonly key: EAttribute;
  readonly value: EAttribute;
}

/**
 * The entry class and its `key` and `value` attributes when a reference holds a map, as
 * `EAnnotation.details` does: a many-valued containment of a class that stands for
 * `java.util.Map$Entry`. emfjson writes such a feature as one JSON object. Null for any other
 * reference. A map whose keys or values are objects is not supported.
 */
function mapFeatures(reference: EReference): MapFeatures | null {
  const entry = reference.eReferenceType;
  if (!reference.containment || !reference.many || entry?.instanceClassName !== "java.util.Map$Entry") {
    return null;
  }
  const key = entry.getEStructuralFeature("key");
  const value = entry.getEStructuralFeature("value");
  if (key === null || value === null || key.isReference || value.isReference) {
    throw unsupported(`map '${reference.name}' needs a 'key' and a 'value' attribute; maps of objects are not supported`);
  }
  return { entry, key: key as EAttribute, value: value as EAttribute };
}

/** How loading puts one feature's values straight into a new object. */
interface Step {
  readonly feature: EStructuralFeature;
  readonly id: number;
  readonly kind: "attribute" | "containment" | "reference";
  /** For an attribute: how a JSON value becomes the stored one without the general decoder. */
  readonly value: "plain" | "integer" | "double" | "boolean" | "decoded";
}

const PLANS = new WeakMap<EClass, Map<string, Step> | null>();
let directLoading = true;

/**
 * Turns direct loading off, or back on, so tests can compare its result with loading through the
 * features' own `eSet` and `add`.
 * @internal
 */
export function internalSetDirectLoading(on: boolean): void {
  directLoading = on;
}

/**
 * The steps that fill a class's objects directly, by property name, or null when the class has a
 * feature map, whose members live in the map. A feature loading reads otherwise (one not held in
 * documents, not changeable, or a map) has no step.
 */
function planOf(eClass: EClass): Map<string, Step> | null {
  let plan = PLANS.get(eClass);
  if (plan !== undefined) {
    return plan;
  }
  const features = eClass.eAllStructuralFeatures;
  if (features.some((f) => f.isFeatureMap)) {
    plan = null;
  } else {
    plan = new Map();
    for (const feature of features) {
      if (feature.name === null || !persisted(feature) || !feature.changeable || plan.has(feature.name)) {
        continue;
      }
      if (feature.isReference) {
        const reference = feature as EReference;
        if (mapFeatures(reference) !== null) {
          continue;
        }
        const kind = reference.containment ? "containment" : "reference";
        plan.set(feature.name, { feature, id: eClass.getFeatureID(feature), kind, value: "decoded" });
      } else {
        const type = (feature as EAttribute).eAttributeType;
        plan.set(feature.name, { feature, id: eClass.getFeatureID(feature), kind: "attribute", value: plainValue(type) });
      }
    }
  }
  PLANS.set(eClass, plan);
  return plan;
}

/** How a value of this type is read when JSON gives it in its plain form. */
function plainValue(type: EDataType | null): Step["value"] {
  if (type === null) {
    return "plain";
  }
  // As the general decoder reads them: an integer or a double as JSON gives it, a boolean, and a
  // string or a value of another type as it stands.
  switch (valueKind(type)) {
    case "integer":
      return "integer";
    case "float":
      return isSinglePrecision(type) ? "decoded" : "double";
    case "boolean":
      return "boolean";
    case "string":
    case "other":
      return "plain";
    default:
      return "decoded";
  }
}

/**
 * Features a document can hold: not transient, not a derived attribute, and not a container
 * reference. A derived reference is held, as recorded; whether a feature is volatile plays no part.
 */
function persisted(feature: EStructuralFeature): boolean {
  if (feature.transient) {
    return false;
  }
  return feature.isReference ? !(feature as EReference).container : !feature.derived;
}

/** Whether a feature's values are single-precision numbers. */
function isSingle(feature: EStructuralFeature): boolean {
  const type = feature.isReference ? null : (feature as EAttribute).eAttributeType;
  return type !== null && isSinglePrecision(type);
}

/**
 * An attribute value in its JSON form, as the conformance suite records emfjson-jackson writing
 * it. A single-precision number is written as the shortest number that reads back as the same
 * float, as Java writes a float (`emfjson/save-decimals`).
 */
function toJson(value: unknown, single: boolean, zone: Zone): JsonValue {
  if (value instanceof EEnumLiteral) {
    return value.literal;
  }
  if (value instanceof Date) {
    // Seconds precision with no offset, in the zone of the save (docs/decisions/0006 and 0028).
    return new Date(value.getTime() + zone.offsetAt(value.getTime())).toISOString().slice(0, 19);
  }
  if (value instanceof Uint8Array) {
    return [...value].map((byte) => byte.toString(16).padStart(2, "0").toUpperCase()).join("");
  }
  if (typeof value === "number" && !Number.isFinite(value)) {
    return String(value);
  }
  if (typeof value === "number" && single) {
    const literal = singleLiteral(value);
    // A float the double's shortest text already gives, such as 0.5, stays a plain number.
    return Number(literal) === value ? value : Decimal.parse(literal);
  }
  return value as JsonValue;
}

/** A date from epoch milliseconds or `yyyy-MM-ddTHH:mm:ss`, read in a zone; a fraction is ignored. */
function dateFrom(entry: JsonValue, zone: Zone): Date | null {
  if (typeof entry === "number") {
    return new Date(entry);
  }
  const match = typeof entry === "string" ? /^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d):(\d\d)(\.\d+)?Z?$/.exec(entry) : null;
  if (match === null) {
    return null;
  }
  const [, year, month, day, hour, minute, second] = match.map(Number) as number[];
  return new Date(zone.instantOf(Date.UTC(year as number, (month as number) - 1, day, hour, minute, second)));
}

function bytesFrom(entry: JsonValue): Uint8Array | null {
  if (typeof entry !== "string" || !/^([0-9a-fA-F]{2})*$/.test(entry)) {
    return null;
  }
  return Uint8Array.from(entry.match(/../g) ?? [], (pair) => Number.parseInt(pair, 16));
}

function put(object: EObject, feature: EStructuralFeature, value: unknown): void {
  if (feature.many) {
    (object.eGet(feature) as EList<unknown>).add(value);
  } else {
    object.eSet(feature, value);
  }
}

function isObject(value: JsonValue | undefined): value is JsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value) && !(value instanceof Decimal);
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
