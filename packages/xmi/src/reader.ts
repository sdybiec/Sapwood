import {
  create,
  createProxy,
  EClass,
  formatSupport,
  generateUUID,
  globalRegistry,
  SapwoodError,
  URI,
  type ConversionOptions,
  type EAttribute,
  type EFactory,
  type EList,
  type EObject,
  type EReference,
  type EStructuralFeature,
  type Resource,
} from "@emf-sapwood/core";
import { keepDocumentState, XMI_2_1_NS_URI, XMI_NS_URI } from "./document-state.js";
import { type ExtensionAttribute, type ExtensionElement, forgetExtensions, xmiExtensions } from "./extensions.js";
import { readXmlDeclaration, XmlError, xmlEvents } from "./xml.js";

/** What {@link loadXmi} can be told. */
export interface XmiLoadOptions {
  /**
   * The time zone a date literal without an offset is read in: `UTC` (the default), an offset such
   * as `+01:00`, or an IANA name. Java EMF reads such literals in the zone of the machine it runs
   * on (ADR 0028).
   */
  readonly timeZone?: string;
}

/**
 * Reads an XMI document into a resource, as Java EMF's XMI resource reads it. The document is its
 * text, or its bytes in the encoding its XML declaration names (UTF-8, ASCII, ISO-8859-1 or
 * UTF-16). Does nothing for a resource that is already loaded.
 *
 * What the document says that the metamodel does not allow, or that is not well-formed XML, is
 * reported in `resource.errors`, each with a `kind` such as `FeatureNotFound`, `ClassNotFound`,
 * `PackageNotFound`, `IllegalValue`, `UnresolvedReference` or `XMI`. The rest of the document is
 * still read, up to the first thing that is not well formed; the resource is then loaded and the
 * call fails with `IllegalArgument`.
 *
 * References into other documents become proxies; nothing is resolved. Classes are found through
 * the package registry of the resource's resource set. A document type declaration is refused.
 */
export function loadXmi(resource: Resource, document: string | Uint8Array, options: XmiLoadOptions = {}): void {
  if (resource.isLoaded) {
    return;
  }
  const reported = { first: null as string | null };
  const report = (kind: string, message: string): void => {
    reported.first ??= message;
    formatSupport.reportError(resource, { kind, message });
  };
  formatSupport.beginLoad(resource);
  forgetExtensions(resource);
  try {
    try {
      const text = typeof document === "string" ? document : decode(document);
      const { declaration } = readXmlDeclaration(text);
      const state = {
        encoding: (declaration.encoding ?? "UTF-8").toUpperCase(),
        xmlVersion: declaration.version ?? "1.0",
        xmiVersion: "2.0" as "2.0" | "2.1",
      };
      const reader = new Reader(resource, report, options.timeZone === undefined ? {} : { timeZone: options.timeZone });
      try {
        reader.read(text);
      } finally {
        keepDocumentState(resource, { ...state, xmiVersion: reader.xmiVersion });
      }
    } catch (e) {
      if (!(e instanceof XmlError)) {
        throw e;
      }
      report("XMI", e.message);
    }
  } finally {
    // Java EMF's reader asks for the list of errors, which a later save then clears and notifies about.
    void resource.errors;
    if (resource.useUUIDs) {
      // Unlike an emfjson load, an XMI load gives every object without an `xmi:id` a generated one
      // (`xmi/load-twice`).
      const pending: EObject[] = [...resource.contents];
      for (let object = pending.pop(); object !== undefined; object = pending.pop()) {
        if (resource.getID(object) === null) {
          resource.setID(object, generateUUID());
        }
        pending.push(...object.eContents());
      }
    }
    formatSupport.endLoad(resource);
  }
  if (reported.first !== null) {
    throw new SapwoodError("IllegalArgument", `the document was read with errors, listed in the resource's errors; the first: ${reported.first}`);
  }
}

/**
 * The namespace URI of a document's first root, read from as little of the document as it takes:
 * the document element, or under an `xmi:XMI` element its first child. Null when the document
 * cannot be read that far or the root has no namespace; a full load reports why.
 */
export function rootNsURI(contents: Uint8Array): string | null {
  try {
    const namespaces = new Map<string, string>();
    let wrapper = false;
    for (const event of xmlEvents(decode(contents))) {
      if (event.kind === "end") {
        return null;
      }
      if (event.kind !== "start") {
        continue;
      }
      for (const [name, value] of event.attributes) {
        if (name === "xmlns") {
          namespaces.set("", value);
        } else if (name.startsWith("xmlns:")) {
          namespaces.set(name.slice(6), value);
        }
      }
      const colon = event.name.indexOf(":");
      const namespace = namespaces.get(colon < 0 ? "" : event.name.slice(0, colon)) ?? null;
      if (!wrapper && (namespace === XMI_NS_URI || namespace === XMI_2_1_NS_URI) && event.name.slice(colon + 1) === "XMI") {
        wrapper = true;
        continue;
      }
      return namespace;
    }
    return null;
  } catch {
    return null;
  }
}

/** The text of a document given as bytes, by its byte order mark or the encoding it declares. */
function decode(bytes: Uint8Array): string {
  if (bytes[0] === 0xfe && bytes[1] === 0xff) {
    return utf16(bytes, 2, false);
  }
  if (bytes[0] === 0xff && bytes[1] === 0xfe) {
    return utf16(bytes, 2, true);
  }
  let encoding = "UTF-8";
  if (!(bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf)) {
    // The declaration is in characters every supported encoding shares with ASCII.
    let head = "";
    for (let i = 0; i < Math.min(bytes.length, 200); i++) {
      head += String.fromCharCode(bytes[i] as number);
    }
    const declared = /^<\?xml[ \t\r\n][^>]*?encoding[ \t\r\n]*=[ \t\r\n]*["']([^"']*)["']/.exec(head);
    encoding = (declared?.[1] ?? "UTF-8").toUpperCase();
  }
  switch (encoding) {
    case "UTF-8":
      try {
        return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
      } catch {
        throw new XmlError("the document is not UTF-8");
      }
    case "ASCII":
    case "US-ASCII":
    case "ISO-8859-1": {
      let text = "";
      for (let i = 0; i < bytes.length; i += 0x2000) {
        const chunk = bytes.subarray(i, i + 0x2000);
        if (encoding !== "ISO-8859-1" && chunk.some((byte) => byte > 0x7f)) {
          throw new XmlError("the document is declared as ASCII and holds other characters");
        }
        text += String.fromCharCode(...chunk);
      }
      return text;
    }
    case "UTF-16":
      throw new XmlError("a UTF-16 document needs a byte order mark");
    default:
      throw new XmlError(`the encoding '${encoding}' is not supported`);
  }
}

function utf16(bytes: Uint8Array, start: number, littleEndian: boolean): string {
  if ((bytes.length - start) % 2 !== 0) {
    throw new XmlError("the document is not UTF-16");
  }
  let text = "";
  const units: number[] = [];
  for (let i = start; i < bytes.length; i += 2) {
    const a = bytes[i] as number;
    const b = bytes[i + 1] as number;
    units.push(littleEndian ? (b << 8) | a : (a << 8) | b);
    if (units.length === 0x2000) {
      text += String.fromCharCode(...units);
      units.length = 0;
    }
  }
  return text + String.fromCharCode(...units);
}

const PRIMITIVES = new Set(["int", "short", "byte", "long", "float", "double", "boolean", "char"]);

/** What an open element is being read as. */
type Frame =
  | { readonly kind: "document" }
  | { readonly kind: "object"; readonly object: EObject; attach(): void }
  | { readonly kind: "value"; readonly owner: EObject; readonly feature: EAttribute; readonly nil: boolean; text: string }
  /** An `xmi:Extension` element or an element inside one, kept as it was read. */
  | { readonly kind: "extension"; readonly element: ExtensionElement }
  | { readonly kind: "skip" };

/** A reference whose target was not there yet when it was read; settled at the end. */
interface Forward {
  readonly object: EObject;
  readonly feature: EReference;
  readonly fragment: string;
  /** Where in a many-valued feature the target belongs. */
  readonly position: number;
}

class Reader {
  readonly #resource: Resource;
  readonly #report: (kind: string, message: string) => void;
  readonly #base: URI;
  /** Namespace declarations in scope, innermost last. */
  readonly #namespaces: Array<Map<string, string>> = [];
  readonly #stack: Frame[] = [];
  readonly #forward: Forward[] = [];
  /** Proxies for objects of this document, held by references with an opposite. */
  readonly #sameDocument: { owner: EObject; feature: EReference; proxy: EObject; fragment: string }[] = [];
  /** Objects by `xmi:id`, the last one for an ID read twice. */
  readonly #byXmiId = new Map<string, EObject>();
  /** Objects by the value of their ID attribute, the first one for a value read twice. */
  readonly #byIdAttribute = new Map<string, EObject>();
  xmiVersion: "2.0" | "2.1" = "2.0";

  readonly #conversion: ConversionOptions;

  constructor(resource: Resource, report: (kind: string, message: string) => void, conversion: ConversionOptions) {
    this.#resource = resource;
    this.#report = report;
    this.#conversion = conversion;
    this.#base = resource.uri;
  }

  read(text: string): void {
    try {
      for (const event of xmlEvents(text)) {
        const top = this.#stack[this.#stack.length - 1];
        if (event.kind === "start") {
          this.#start(event.name, event.attributes);
        } else if (event.kind === "end") {
          this.#end();
        } else if (event.kind === "text") {
          if (top?.kind === "value") {
            top.text += event.text;
          } else if (top?.kind === "extension") {
            const children = top.element.children;
            const last = children[children.length - 1];
            if (last?.kind === "text") {
              last.text += event.text;
            } else {
              children.push({ kind: "text", text: event.text });
            }
          }
        } else if (top?.kind === "extension") {
          top.element.children.push({ kind: "instruction", target: event.target, data: event.data });
        }
      }
    } finally {
      // What was read before a mistake in the XML still gets its references.
      this.#settle();
      this.#settleSameDocument();
    }
  }

  // ---------------------------------------------------------------------------------------------
  // Elements

  #start(name: string, attributes: ReadonlyArray<readonly [string, string]>): void {
    const declared = new Map<string, string>();
    for (const [attribute, value] of attributes) {
      if (attribute === "xmlns") {
        declared.set("", value);
      } else if (attribute.startsWith("xmlns:")) {
        declared.set(attribute.slice(6), value);
      }
    }
    this.#namespaces.push(declared);
    const parent = this.#stack[this.#stack.length - 1];
    if (parent === undefined) {
      // Java EMF goes by the prefix `xmi`, whatever namespace it is bound to, and writes XMI 2.1
      // again for a document in that version's namespace.
      if (declared.get("xmi") === XMI_2_1_NS_URI) {
        this.xmiVersion = "2.1";
      }
      this.#stack.push(name === "xmi:XMI" ? { kind: "document" } : this.#root(name, attributes));
    } else if (parent.kind === "document") {
      this.#stack.push(this.#root(name, attributes));
    } else if (parent.kind === "object" && name === "xmi:Extension") {
      const element = this.#extensionElement(name, attributes);
      const map = xmiExtensions(this.#resource);
      map.set(parent.object, [...(map.get(parent.object) ?? []), element]);
      this.#stack.push({ kind: "extension", element });
    } else if (parent.kind === "object") {
      this.#stack.push(this.#child(parent.object, name, attributes));
    } else if (parent.kind === "extension") {
      const element = this.#extensionElement(name, attributes);
      parent.element.children.push(element);
      this.#stack.push({ kind: "extension", element });
    } else {
      // Inside an attribute's value or something that was not understood.
      this.#stack.push({ kind: "skip" });
    }
  }

  #end(): void {
    const frame = this.#stack.pop() as Frame;
    this.#namespaces.pop();
    if (frame.kind === "value") {
      this.#value(frame);
    }
  }

  #root(name: string, attributes: ReadonlyArray<readonly [string, string]>): Frame {
    const eClass = this.#classNamed(name);
    if (eClass === null) {
      return { kind: "skip" };
    }
    const object = create(eClass);
    this.#attributes(object, attributes);
    this.#resource.contents.add(object);
    return { kind: "object", object, attach() {} };
  }

  /** An element inside an object: the value of one of its features. */
  #child(owner: EObject, name: string, attributes: ReadonlyArray<readonly [string, string]>): Frame {
    const feature = owner.eClass().getEStructuralFeature(localName(name));
    if (feature === null) {
      this.#report("FeatureNotFound", `'${owner.eClass().name ?? ""}' has no feature '${localName(name)}'`);
      return { kind: "skip" };
    }
    const given = new Map(attributes);
    if (!feature.isReference) {
      return { kind: "value", owner, feature: feature as EAttribute, nil: given.get("xsi:nil") === "true", text: "" };
    }
    const reference = feature as EReference;
    const typeName = given.get("xsi:type") ?? given.get("xmi:type");
    let eClass: EClass | null;
    if (typeName !== undefined) {
      eClass = this.#classNamed(typeName);
    } else {
      eClass = instantiable(reference.eReferenceType);
      if (eClass === null) {
        this.#report("ClassNotFound", `'${reference.eReferenceType?.name ?? ""}' is abstract; the element '${name}' has to say its class`);
      }
    }
    if (eClass === null) {
      return { kind: "skip" };
    }
    const href = given.get("href");
    const object = href === undefined ? create(eClass) : createProxy(eClass, this.#resolve(href));
    if (href !== undefined && reference.eOpposite !== null && !reference.containment) {
      const uri = this.#resolve(href);
      if (uri.fragment !== null && uri.trimFragment().toString() === this.#base.toString()) {
        this.#sameDocument.push({ owner, feature: reference, proxy: object, fragment: uri.fragment });
      }
    }
    this.#attributes(object, attributes);
    try {
      if (reference.many) {
        (owner.eGet(reference) as EList<EObject>).add(object);
      } else {
        owner.eSet(reference, object);
      }
    } catch (e) {
      this.#report("IllegalValue", `'${name}' cannot hold a '${eClass.name ?? ""}': ${messageOf(e)}`);
    }
    return { kind: "object", object, attach() {} };
  }

  /**
   * An element of an extension, with its names resolved to namespace URIs. Java EMF keeps none of
   * the prefixes, and writes `xmi:id` before the other attributes.
   */
  #extensionElement(name: string, attributes: ReadonlyArray<readonly [string, string]>): ExtensionElement {
    const [namespace, local] = this.#expanded(name, true);
    const kept: ExtensionAttribute[] = [];
    for (const [attribute, value] of attributes) {
      if (attribute === "xmlns" || attribute.startsWith("xmlns:")) {
        continue;
      }
      const [attributeNamespace, attributeName] = this.#expanded(attribute, false);
      const entry = { namespace: attributeNamespace, name: attributeName, value };
      if (attribute === "xmi:id") {
        kept.unshift(entry);
      } else {
        kept.push(entry);
      }
    }
    return { kind: "element", namespace, name: local, attributes: kept, children: [] };
  }

  /**
   * A name's namespace URI and local name. An element without a prefix is in the default namespace;
   * an attribute without one is in none. A prefix that is not declared leaves the name in none.
   */
  #expanded(name: string, element: boolean): [string | null, string] {
    const colon = name.indexOf(":");
    if (colon < 0) {
      const namespace = element ? this.#namespace("") : null;
      return [namespace === "" ? null : namespace, name];
    }
    return [this.#namespace(name.slice(0, colon)), name.slice(colon + 1)];
  }

  /** The end of an element that holds an attribute's value as text. */
  #value(frame: Extract<Frame, { kind: "value" }>): void {
    const { owner, feature } = frame;
    if (frame.nil) {
      // Null is a value only for an unsettable feature of a type that has null.
      if (feature.unsettable && !PRIMITIVES.has(feature.eAttributeType?.instanceClassName ?? "")) {
        this.#set(owner, feature, () => null);
      }
      return;
    }
    this.#set(owner, feature, () => this.#convert(feature, frame.text));
  }

  // ---------------------------------------------------------------------------------------------
  // XML attributes

  #attributes(object: EObject, attributes: ReadonlyArray<readonly [string, string]>): void {
    for (const [name, value] of attributes) {
      if (name === "xmlns" || name.startsWith("xmlns:") || name === "href") {
        continue;
      }
      if (name.startsWith("xmi:")) {
        if (name === "xmi:id") {
          this.#resource.setID(object, value);
          this.#byXmiId.set(value, object);
        } else if (name !== "xmi:version" && name !== "xmi:type") {
          this.#report("FeatureNotFound", `'${name}' is not an XMI attribute this reader knows`);
        }
        continue;
      }
      if (name.startsWith("xsi:")) {
        if (name === "xsi:noNamespaceSchemaLocation") {
          // Java EMF looks for a package there; this reader never loads a metamodel.
          this.#report("PackageNotFound", `no package is loaded from '${value}'`);
        } else if (name !== "xsi:type" && name !== "xsi:nil" && name !== "xsi:schemaLocation") {
          this.#report("FeatureNotFound", `'${name}' is not an XSI attribute this reader knows`);
        }
        continue;
      }
      const feature = object.eClass().getEStructuralFeature(localName(name));
      if (feature === null) {
        this.#report("FeatureNotFound", `'${object.eClass().name ?? ""}' has no feature '${localName(name)}'`);
      } else if (feature.isReference) {
        this.#references(object, feature as EReference, value);
      } else if (feature.many) {
        for (const literal of tokens(value)) {
          this.#set(object, feature, () => this.#convert(feature as EAttribute, literal));
        }
      } else {
        this.#set(object, feature, () => this.#convert(feature as EAttribute, value));
      }
    }
  }

  #convert(feature: EAttribute, literal: string): unknown {
    const type = feature.eAttributeType;
    const factory = (type?.ePackage?.eGet("eFactoryInstance") ?? null) as EFactory | null;
    if (type === null || factory === null) {
      throw new SapwoodError("IllegalArgument", `the type of '${feature.name ?? ""}' has no factory`);
    }
    return factory.createFromString(type, literal, this.#conversion);
  }

  /** Sets an attribute to a value, or adds the value if the attribute is many-valued. */
  #set(object: EObject, feature: EStructuralFeature, value: () => unknown): void {
    try {
      const converted = value();
      if (feature.many) {
        const list = object.eGet(feature) as EList<unknown>;
        formatSupport.insertUnchecked(list, list.size, converted);
      } else {
        object.eSet(feature, converted);
        if ((feature as EAttribute).iD && converted !== null) {
          // References name the object by the ID's text, whatever the attribute's type.
          const type = (feature as EAttribute).eAttributeType;
          const factory = (type?.ePackage?.eGet("eFactoryInstance") ?? null) as EFactory | null;
          const id = typeof converted === "string" || type === null || factory === null ? String(converted) : factory.convertToString(type, converted, this.#conversion);
          if (id !== null && !this.#byIdAttribute.has(id)) {
            this.#byIdAttribute.set(id, object);
          }
        }
      }
    } catch (e) {
      this.#report("IllegalValue", `'${feature.name ?? ""}' cannot be read: ${messageOf(e)}`);
    }
  }

  // ---------------------------------------------------------------------------------------------
  // References written as an XML attribute

  /**
   * The references of one feature, as Java EMF takes them. A target that is already there is
   * taken at once; one that is not waits for the end of the document. For a reference with an
   * opposite one end does the work: the many-valued end of a pair with a single-valued end, and
   * otherwise the end that is read second. An opposite that is transient is never written, so then
   * this end does the work, waiting for a target that comes later (`xmi/load-transient-opposites`).
   * That holds within the document only: a reference to an object in another document is kept as a
   * proxy on either end (`validation/unpaired-opposites`).
   */
  #references(object: EObject, feature: EReference, value: string): void {
    const opposite = feature.eOpposite;
    const otherEndDoesTheWork = !feature.many && opposite !== null && opposite.many && !opposite.transient;
    let position = 0;
    let type: EClass | null = null;
    for (const token of tokens(value)) {
      const hash = token.indexOf("#");
      if (hash < 0 && token.includes(":")) {
        // The class of the object the next URI refers to.
        type = this.#classNamed(token, true);
        continue;
      }
      const here = position++;
      if (hash > 0) {
        const eClass = type ?? instantiable(feature.eReferenceType);
        type = null;
        if (eClass === null) {
          this.#report("ClassNotFound", `'${feature.eReferenceType?.name ?? ""}' is abstract; '${token}' has to say its class`);
          continue;
        }
        this.#take(object, feature, createProxy(eClass, this.#resolve(token)), token);
        continue;
      }
      type = null;
      if (otherEndDoesTheWork) {
        continue;
      }
      const fragment = hash === 0 ? token.slice(1) : token;
      const target = this.#find(fragment);
      if (target !== null) {
        this.#take(object, feature, target, token);
      } else if (feature.many || opposite === null || opposite.transient) {
        this.#forward.push({ object, feature, fragment, position: here });
      }
    }
  }

  /** Gives a reference a target that is there while the reference is read. */
  #take(object: EObject, feature: EReference, target: EObject, token: string): void {
    if (!this.#fits(feature, target, token)) {
      return;
    }
    try {
      if (!feature.many) {
        object.eSet(feature, target);
        return;
      }
      const list = object.eGet(feature) as EList<EObject>;
      if (feature.eOpposite === null) {
        formatSupport.insertUnchecked(list, list.size, target);
      } else {
        list.add(target);
      }
    } catch (e) {
      this.#report("IllegalValue", `'${feature.name ?? ""}' cannot refer to '${token}': ${messageOf(e)}`);
    }
  }

  /** Gives the references that waited their targets, in the order they were read. */
  #settle(): void {
    for (const { object, feature, fragment, position } of this.#forward) {
      const target = this.#find(fragment);
      if (target === null) {
        this.#report("UnresolvedReference", `'${fragment}' in '${feature.name ?? ""}' refers to nothing in the document`);
        continue;
      }
      if (!this.#fits(feature, target, fragment)) {
        continue;
      }
      try {
        if (!feature.many) {
          object.eSet(feature, target);
          continue;
        }
        const list = object.eGet(feature) as EList<EObject>;
        const opposite = feature.eOpposite;
        if (opposite === null) {
          formatSupport.insertUnchecked(list, position, target);
        } else if (list.contains(target)) {
          // The other end put it there; this end says where.
          list.move(position, list.indexOf(target));
        } else if (opposite.many && !opposite.transient) {
          this.#report("IllegalValue", `'${fragment}' in '${feature.name ?? ""}' is not referred back to by '${opposite.name ?? ""}'`);
        } else {
          list.addAt(position, target);
        }
      } catch (e) {
        this.#report("IllegalValue", `'${feature.name ?? ""}' cannot refer to '${fragment}': ${messageOf(e)}`);
      }
    }
    this.#forward.length = 0;
  }

  /**
   * Replaces the proxies that references with an opposite hold for objects of this document. As
   * recorded (`xmi/linked-groups`), Java EMF resolves those at the end of the document, both ends
   * included; a reference without an opposite keeps its proxy (`xmi/load-groups`).
   */
  #settleSameDocument(): void {
    for (const { owner, feature, proxy, fragment } of this.#sameDocument) {
      const target = this.#find(fragment);
      if (target === null || !this.#fits(feature, target, fragment)) {
        continue;
      }
      try {
        if (feature.many) {
          const list = owner.eGet(feature) as EList<EObject>;
          const index = list.indexOf(proxy);
          if (index >= 0 && !list.contains(target)) {
            list.set(index, target);
          }
        } else if (owner.eGet(feature) === proxy) {
          owner.eSet(feature, target);
        }
      } catch (e) {
        this.#report("IllegalValue", `'${feature.name ?? ""}' cannot refer to '${fragment}': ${messageOf(e)}`);
      }
    }
    this.#sameDocument.length = 0;
  }

  #fits(feature: EReference, target: EObject, token: string): boolean {
    const type = feature.eReferenceType;
    if (type !== null && !type.isInstance(target)) {
      this.#report("IllegalValue", `'${token}' is a '${target.eClass().name ?? ""}', which '${feature.name ?? ""}' cannot refer to`);
      return false;
    }
    return true;
  }

  /** The object a fragment names among what has been read so far, or null. */
  #find(fragment: string): EObject | null {
    if (!fragment.startsWith("/")) {
      return this.#byXmiId.get(fragment) ?? this.#byIdAttribute.get(fragment) ?? null;
    }
    try {
      return this.#resource.getEObject(fragment);
    } catch (e) {
      if (e instanceof SapwoodError) {
        return null;
      }
      throw e;
    }
  }

  // ---------------------------------------------------------------------------------------------
  // Names

  /**
   * The class a qualified name such as `library:Book` stands for, or null after reporting why
   * there is none (or silently). An abstract class is not one an element can be.
   */
  #classNamed(name: string, silently = false): EClass | null {
    const report = silently ? () => {} : this.#report;
    const colon = name.indexOf(":");
    const prefix = colon < 0 ? "" : name.slice(0, colon);
    const local = name.slice(colon + 1);
    const namespace = this.#namespace(prefix);
    if (namespace === null) {
      report("ClassNotFound", `the prefix of '${name}' is not declared`);
      return null;
    }
    const registry = this.#resource.resourceSet?.packageRegistry ?? globalRegistry;
    const pkg = registry.getEPackage(namespace);
    if (pkg === null) {
      report("PackageNotFound", `no package is registered for '${namespace}'`);
      report("ClassNotFound", `'${name}' is in a package that was not found`);
      return null;
    }
    const classifier = pkg.getEClassifier(local);
    const eClass = classifier instanceof EClass ? instantiable(classifier) : null;
    if (eClass === null) {
      report("ClassNotFound", `'${name}' is not a class an object can have`);
    }
    return eClass;
  }

  #namespace(prefix: string): string | null {
    for (let i = this.#namespaces.length - 1; i >= 0; i--) {
      const uri = (this.#namespaces[i] as Map<string, string>).get(prefix);
      if (uri !== undefined) {
        return uri;
      }
    }
    return null;
  }

  /** A URI in the document, made absolute against the resource's own when that is absolute. */
  #resolve(reference: string): URI {
    const uri = URI.createURI(reference);
    const base = this.#base;
    if (base.isRelative() || !base.isHierarchical() || !uri.isRelative()) {
      return uri;
    }
    return uri.resolve(base);
  }
}

function instantiable(eClass: EClass | null): EClass | null {
  return eClass === null || eClass.abstract || eClass.interface ? null : eClass;
}

function localName(name: string): string {
  return name.slice(name.indexOf(":") + 1);
}

function tokens(value: string): string[] {
  return value.split(" ").filter((token) => token !== "");
}

function messageOf(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}
