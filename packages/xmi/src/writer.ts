import {
  formatSupport,
  globalRegistry,
  MixedContent,
  SapwoodError,
  type ConversionOptions,
  type EAttribute,
  type EClass,
  type EDataType,
  type EFactory,
  type FeatureMapEntry,
  type PackageRegistry,
  type EList,
  type EObject,
  type EPackage,
  type EReference,
  type EStructuralFeature,
  type Resource,
  type ResourceFormat,
  type URI,
} from "@emf-sapwood/core";

import { documentStateOf, XMI_2_1_NS_URI, XMI_NS_URI, XSI_NS_URI } from "./document-state.js";
import { derivedPrefix, type ExtensionElement, type ExtensionNode, extensionsOf } from "./extensions.js";
import { loadXmi, rootNsURI } from "./reader.js";

export { XMI_NS_URI, XSI_NS_URI };

const INDENT = "  ";
/** How far an attribute that starts a new line is indented past its element. */
const ATTRIBUTE_INDENT = "    ";

/** What `saveXmi` can be told. Each option does what Java EMF's option of the same name does. */
export interface XmiSaveOptions {
  /**
   * The encoding the header names, which decides the characters written as character references:
   * `ASCII` or `US-ASCII`, `ISO-8859-1`, `UTF-8` or `UTF-16`, in any case. The default is the
   * encoding of the document the resource was read from, and `ASCII` for a resource that was not
   * read.
   */
  readonly encoding?: string;
  /** Whether the document starts with an XML declaration. Default true. */
  readonly declareXml?: boolean;
  /**
   * The XML version declared. Version 1.1 writes control characters as references. The default is
   * the version of the document the resource was read from, and `1.0` otherwise.
   */
  readonly xmlVersion?: "1.0" | "1.1";
  /** Whether elements are indented, one to a line. Default true. */
  readonly formatted?: boolean;
  /**
   * What ends each line: `"\n"` (the default) or, for instance, `"\r\n"`, which is what Java EMF
   * writes on Windows, where its default is the platform's. A line break in text, an extension's
   * included, is written as this too; one in an attribute stays a character reference
   * (`xmi/save-line-delimiter`).
   */
  readonly lineDelimiter?: string;
  /**
   * The line length past which an element's next attribute starts a new line. Default: no limit.
   * Not available with `formatted: false`.
   */
  readonly lineWidth?: number;
  /** Whether a feature that is not set is written when it has a default value literal. Default false. */
  readonly keepDefaultContent?: boolean;
  /** Whether every contained and referred-to object states its class in `xsi:type`. Default false. */
  readonly saveTypeInformation?: boolean;
  /**
   * Whether references into other documents are attributes holding URIs, as in `.ecore` files,
   * in place of `href` elements. Default false.
   */
  readonly useEncodedAttributeStyle?: boolean;
  /**
   * What a reference to an object in no resource does: `throw` reports it in `resource.errors` and
   * fails the save (the default), `record` reports it and leaves the reference out, `discard`
   * leaves it out silently.
   */
  readonly processDanglingHref?: "throw" | "record" | "discard";
  /**
   * Whether `xsi:schemaLocation` names where each package is stored: for a package that is a root
   * of a resource whose URI is not the package's namespace URI. Default false.
   */
  readonly schemaLocation?: boolean;
  /**
   * The time zone dates are written in: `UTC` (the default), an offset such as `+01:00`, or an IANA
   * name such as `Europe/Berlin`. Java EMF writes the zone of the machine it runs on; with that zone
   * here, Sapwood writes the same text (`xmi/dates-time-zones`, ADR 0028). A format made with
   * {@link createXmiFormat} also reads dates without an offset in this zone.
   */
  readonly timeZone?: string;
}

/**
 * Writes a resource's contents as an XMI document, as Java EMF's XMI resource writes it. With no
 * options the document is ASCII, so every character outside ASCII is a character reference. Never
 * resolves proxies. A reference to an object that is in no resource is reported in
 * `resource.errors` and the save fails with `IllegalState`, unless `processDanglingHref` says
 * otherwise; a character XML cannot hold fails it with `IllegalArgument`.
 */
export function saveXmi(resource: Resource, options: XmiSaveOptions = {}): string {
  return write(resource, options).text;
}

function write(resource: Resource, options: XmiSaveOptions): { readonly text: string; readonly charset: Charset } {
  const settings = new Settings(options, resource);
  formatSupport.beginSave(resource);
  const text = new Writer(resource, settings).document();
  formatSupport.endSave(resource);
  return { text, charset: settings.charset };
}

/**
 * An XMI format for a resource set's format registry that reads with `loadXmi` and saves with
 * the given options, for example `createXmiFormat({ encoding: "UTF-8" })`.
 */
export function createXmiFormat(options: XmiSaveOptions = {}): ResourceFormat {
  if (new Settings(options, null).charset === "utf-16") {
    throw new SapwoodError("Unsupported", "an XMI format cannot store UTF-16; use saveXmi for the text");
  }
  return {
    contentType: "application/xmi+xml",
    read(resource, contents) {
      loadXmi(resource, contents, options.timeZone === undefined ? {} : { timeZone: options.timeZone });
    },
    rootNsURI,
    write(resource) {
      const { text, charset } = write(resource, options);
      if (charset === "utf-16") {
        // The encoding of the document the resource was read from.
        throw new SapwoodError("Unsupported", "an XMI format cannot store UTF-16; use saveXmi for the text");
      }
      if (charset === "utf-8") {
        return new TextEncoder().encode(text);
      }
      // ASCII and ISO-8859-1: every character left in the text is one byte.
      const bytes = new Uint8Array(text.length);
      for (let i = 0; i < text.length; i++) {
        bytes[i] = text.charCodeAt(i);
      }
      return bytes;
    },
  };
}

type Charset = "ascii" | "latin-1" | "utf-8" | "utf-16";

const CHARSETS: Readonly<Record<string, Charset>> = {
  "ASCII": "ascii",
  "US-ASCII": "ascii",
  "ISO-8859-1": "latin-1",
  "UTF-8": "utf-8",
  "UTF-16": "utf-16",
};

/** The options, checked and with their defaults. */
class Settings {
  readonly encoding: string;
  readonly charset: Charset;
  /** The highest character the encoding writes as it is. */
  readonly lastLiteral: number;
  readonly declareXml: boolean;
  readonly xmlVersion: "1.0" | "1.1";
  readonly xmiVersion: "2.0" | "2.1";
  readonly formatted: boolean;
  readonly lineDelimiter: string;
  readonly lineWidth: number;
  readonly keepDefaultContent: boolean;
  readonly saveTypeInformation: boolean;
  readonly useEncodedAttributeStyle: boolean;
  readonly processDanglingHref: "throw" | "record" | "discard";
  readonly schemaLocation: boolean;
  /** The options a data type's factory converts literals with. */
  readonly conversion: ConversionOptions;

  /** `resource` is the resource to save, whose document, if it was read, gives the defaults. */
  constructor(options: XmiSaveOptions, resource: Resource | null) {
    const read = resource === null ? null : documentStateOf(resource);
    this.xmiVersion = read?.xmiVersion ?? "2.0";
    this.encoding = options.encoding ?? read?.encoding ?? "ASCII";
    const charset = CHARSETS[this.encoding.toUpperCase()];
    if (charset === undefined) {
      throw new SapwoodError("IllegalArgument", `the encoding '${this.encoding}' is not supported`);
    }
    this.charset = charset;
    this.lastLiteral = charset === "ascii" ? 0x7f : charset === "latin-1" ? 0xff : 0x10ffff;
    this.declareXml = options.declareXml ?? true;
    this.xmlVersion = options.xmlVersion ?? read?.xmlVersion ?? "1.0";
    if (this.xmlVersion !== "1.0" && this.xmlVersion !== "1.1") {
      throw new SapwoodError("IllegalArgument", `the XML version '${String(this.xmlVersion)}' is not supported`);
    }
    this.formatted = options.formatted ?? true;
    this.lineDelimiter = options.lineDelimiter ?? "\n";
    if (typeof this.lineDelimiter !== "string" || this.lineDelimiter === "") {
      throw new SapwoodError("IllegalArgument", "the line delimiter has to be text");
    }
    this.lineWidth = options.lineWidth ?? Number.POSITIVE_INFINITY;
    if (Number.isNaN(this.lineWidth) || this.lineWidth < 0) {
      throw new SapwoodError("IllegalArgument", "the line width cannot be negative");
    }
    if (!this.formatted && options.lineWidth !== undefined) {
      throw new SapwoodError("Unsupported", "a line width needs formatted output");
    }
    this.keepDefaultContent = options.keepDefaultContent ?? false;
    this.saveTypeInformation = options.saveTypeInformation ?? false;
    this.useEncodedAttributeStyle = options.useEncodedAttributeStyle ?? false;
    this.schemaLocation = options.schemaLocation ?? false;
    this.processDanglingHref = options.processDanglingHref ?? "throw";
    this.conversion = options.timeZone === undefined ? {} : { timeZone: options.timeZone };
    if (!["throw", "record", "discard"].includes(this.processDanglingHref)) {
      throw new SapwoodError("IllegalArgument", `'${String(this.processDanglingHref)}' is not a way to process a dangling reference`);
    }
  }
}

/** The XMI format with the default options: an ASCII document. */
export const xmiFormat: ResourceFormat = createXmiFormat();

/**
 * The format Java EMF gives `.ecore` files: XMI in UTF-8, lines wrapped at 80 characters and
 * references written as URIs in attributes
 * (`xmi/round-trip-ecore`). Register it for the `ecore` extension.
 */
export const ecoreFormat: ResourceFormat = createXmiFormat({ encoding: "UTF-8", lineWidth: 80, useEncodedAttributeStyle: true });

interface Element {
  readonly name: string;
  readonly attributes: string[];
  readonly children: Element[];
  /** Text content, for a many-valued attribute's value; children are then empty. */
  readonly text?: string;
  /**
   * Not an element but text, a comment or a CDATA section of mixed content, as it is written.
   * It is written where it stands, with no indentation before it and no line break after it.
   */
  readonly raw?: string;
  /**
   * On the document element: how many of the attributes are the header's. They are laid out as one
   * run and the element's own attributes as another, as Java EMF does.
   */
  readonly headerLength?: number;
  /**
   * An `xmi:Extension` element, written on one line from where it starts. It is rendered once the
   * whole document has been seen, when the prefixes of its namespaces are known.
   */
  readonly extension?: () => string;
}

class Writer {
  readonly #resource: Resource;
  readonly #settings: Settings;
  readonly #base: URI;
  /** The namespace prefix of each package used; they are declared in the order of the prefixes. */
  readonly #prefixes = new Map<EPackage, string>();
  #usesXsi = false;
  #dangling = 0;
  /** Namespaces that extensions use, other than XMI's, in the order they are first used. */
  readonly #extensionNamespaces: string[] = [];
  readonly #extensionPrefixes = new Map<string, string>();

  constructor(resource: Resource, settings: Settings) {
    this.#resource = resource;
    this.#settings = settings;
    this.#base = resource.uri;
  }

  document(): string {
    const roots = this.#resource.contents.toArray();
    const elements = roots.map((root) => this.#object(root, this.#qualifiedName(root.eClass()), null));
    if (this.#dangling > 0 && this.#settings.processDanglingHref === "throw") {
      throw new SapwoodError("IllegalState", "the resource refers to objects that are in no resource");
    }
    const packages = [...this.#prefixes].sort(([, a], [, b]) => (a < b ? -1 : a > b ? 1 : 0));
    const locations: string[] = [];
    if (this.#settings.schemaLocation) {
      for (const [pkg] of packages) {
        const location = this.#locationOf(pkg);
        if (location !== null) {
          locations.push(`${pkg.nsURI ?? ""} ${location}`);
        }
      }
    }
    const xmi = this.#settings.xmiVersion;
    const header = [`xmi:version="${xmi}"`, `xmlns:xmi="${xmi === "2.1" ? XMI_2_1_NS_URI : XMI_NS_URI}"`];
    const usesXsi = this.#usesXsi || locations.length > 0;
    if (usesXsi) {
      header.push(`xmlns:xsi="${XSI_NS_URI}"`);
    }
    // An extension's namespace that the objects' packages do not declare gets a prefix no other
    // declaration has, in the order the namespaces are first used: a registered package's prefix,
    // or one made from the URI, numbered when it would clash (`xmi/load-extensions`).
    const declared = new Map(packages.map(([pkg, prefix]) => [pkg.nsURI ?? "", prefix]));
    const taken = new Set(["xmi", ...(usesXsi ? ["xsi"] : []), ...declared.values()]);
    const added: Array<[string, string]> = [];
    for (const namespace of this.#extensionNamespaces) {
      let prefix = declared.get(namespace);
      if (prefix === undefined) {
        const pkg = namespace === XSI_NS_URI ? null : this.#registry.getEPackage(namespace);
        const base = pkg !== null ? (pkg.nsPrefix ?? pkg.name ?? "") : derivedPrefix(namespace);
        prefix = base;
        for (let n = 1; taken.has(prefix); n++) {
          prefix = `${base}_${n}`;
        }
        taken.add(prefix);
        added.push([prefix, namespace]);
      }
      this.#extensionPrefixes.set(namespace, prefix);
    }
    const declarations: Array<[string, string]> = [
      ...packages.map(([pkg, prefix]): [string, string] => [prefix, pkg.nsURI ?? ""]),
      ...added,
    ].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    for (const [prefix, namespace] of declarations) {
      header.push(`xmlns:${prefix}="${this.#escapeAttribute(namespace)}"`);
    }
    if (locations.length > 0) {
      header.push(`xsi:schemaLocation="${this.#escapeAttribute(locations.join(" "))}"`);
    }
    const only = elements.length === 1 ? (elements[0] as Element) : null;
    const top: Element =
      only !== null
        ? { name: only.name, attributes: [...header, ...only.attributes], children: only.children, headerLength: header.length }
        : { name: "xmi:XMI", attributes: header, children: elements, headerLength: header.length };
    const settings = this.#settings;
    const declaration = settings.declareXml ? `<?xml version="${settings.xmlVersion}" encoding="${settings.encoding}"?>${settings.lineDelimiter}` : "";
    return `${declaration}${render(top, "", settings)}${settings.lineDelimiter}`;
  }

  /**
   * Where the package is stored, as seen from this resource, or null when it is stored nowhere, is
   * not a root of its resource, or is stored under its own namespace URI.
   */
  #locationOf(pkg: EPackage): string | null {
    const resource = formatSupport.directResourceOf(pkg);
    if (resource !== null) {
      return resource.uri.toString() === pkg.nsURI ? null : this.#relative(resource.uri).toString();
    }
    // A nested package is where its outermost package is stored, at its own fragment
    // (`xmi/save-nested`).
    if (pkg.eContainer() === null) {
      return null;
    }
    // A registered package that is in no resource counts as stored under its namespace, which is
    // where Java EMF has it.
    const stored = pkg.eResource();
    const root = rootOf(pkg).nsURI;
    if (stored === null) {
      const names: string[] = [];
      for (let each: EObject | null = pkg; each !== null && each.eContainer() !== null; each = each.eContainer()) {
        names.unshift((each as EPackage).name ?? "");
      }
      return root === null ? null : `${root}#//${names.join("/")}`;
    }
    const base = stored.uri.toString() === root ? stored.uri : this.#relative(stored.uri);
    return `${base.toString()}#${stored.getURIFragment(pkg) ?? ""}`;
  }

  #qualifiedName(eClass: EClass): string {
    const pkg = eClass.ePackage as EPackage;
    let prefix = this.#prefixes.get(pkg);
    if (prefix === undefined) {
      prefix = pkg.nsPrefix ?? pkg.name ?? "";
      this.#prefixes.set(pkg, prefix);
    }
    return `${prefix}:${eClass.name ?? ""}`;
  }

  /** An object as an element: its type and ID, then its features in the order its class lists them. */
  #object(object: EObject, name: string, type: string | null): Element {
    const attributes: string[] = [];
    const children: Element[] = [];
    if (type !== null) {
      attributes.push(this.#type(type));
    }
    const id = this.#resource.getID(object);
    if (id !== null) {
      attributes.push(`xmi:id="${this.#escapeAttribute(id)}"`);
    }
    for (const feature of object.eClass().eAllStructuralFeatures) {
      // Java EMF's save resolves the type of each feature of an object's class, set or not, when
      // that needs no loading (`proxies/registered-package-types`).
      feature.eResolvedType();
      if (feature.name === null || !persisted(feature)) {
        continue;
      }
      if (!object.eIsSet(feature)) {
        // Kept default content is a default the metamodel states, not one the data type implies.
        const kept = this.#settings.keepDefaultContent && !feature.isReference && feature.defaultValueLiteral !== null;
        if (!kept) {
          continue;
        }
      }
      if (feature.isFeatureMap) {
        this.#featureMap(object, feature, children);
      } else if (!feature.isReference) {
        this.#attribute(object, feature as EAttribute, attributes, children);
      } else if ((feature as EReference).containment) {
        this.#contained(object, feature as EReference, children);
      } else {
        this.#referenced(object, feature as EReference, attributes, children);
      }
    }
    this.#extensions(object, children);
    return { name, attributes, children };
  }

  /** The `xmi:Extension` elements the resource keeps for an object, after its features. */
  #extensions(object: EObject, children: Element[]): void {
    for (const extension of extensionsOf(this.#resource, object)) {
      this.#useNamespaces(extension);
      children.push({ name: "xmi:Extension", attributes: [], children: [], extension: () => this.#extensionText(extension) });
    }
  }

  /**
   * Notes the namespaces an extension uses. XMI's is `xmi`, and an attribute in the schema instance
   * namespace is `xsi`. The others get their prefixes when the whole document has been seen.
   */
  #useNamespaces(element: ExtensionElement): void {
    const use = (namespace: string | null, attribute: boolean): void => {
      if (namespace === null || namespace === XMI_NS_URI) {
        return;
      }
      if (attribute && namespace === XSI_NS_URI) {
        this.#usesXsi = true;
        return;
      }
      if (!this.#extensionNamespaces.includes(namespace)) {
        this.#extensionNamespaces.push(namespace);
      }
    };
    use(element.namespace, false);
    for (const attribute of element.attributes) {
      use(attribute.namespace, true);
    }
    for (const child of element.children) {
      if (child.kind === "element") {
        this.#useNamespaces(child);
      }
    }
  }

  get #registry(): PackageRegistry {
    return this.#resource.resourceSet?.packageRegistry ?? globalRegistry;
  }

  #extensionName(namespace: string | null, name: string, attribute: boolean): string {
    if (namespace === null) {
      return name;
    }
    if (namespace === XMI_NS_URI) {
      return `xmi:${name}`;
    }
    if (attribute && namespace === XSI_NS_URI) {
      return `xsi:${name}`;
    }
    return `${this.#extensionPrefixes.get(namespace) ?? ""}:${name}`;
  }

  /** An extension's element as Java EMF writes it: all on one line, its text as it was read. */
  #extensionText(node: ExtensionNode): string {
    if (node.kind === "text") {
      return this.#escapeText(node.text);
    }
    if (node.kind === "instruction") {
      return `<?${node.target}${node.data === "" ? "" : ` ${node.data}`}?>`;
    }
    const name = this.#extensionName(node.namespace, node.name, false);
    const attributes = node.attributes.map(
      (attribute) => ` ${this.#extensionName(attribute.namespace, attribute.name, true)}="${this.#escapeAttribute(attribute.value)}"`,
    );
    if (node.children.length === 0) {
      return `<${name}${attributes.join("")}/>`;
    }
    return `<${name}${attributes.join("")}>${node.children.map((child) => this.#extensionText(child)).join("")}</${name}>`;
  }

  #type(qualifiedName: string): string {
    this.#usesXsi = true;
    return `xsi:type="${qualifiedName}"`;
  }

  #attribute(object: EObject, feature: EAttribute, attributes: string[], children: Element[]): void {
    const name = feature.name as string;
    const [type, factory] = conversion(feature);
    const literal = (value: unknown): string | null => factory.convertToString(type, value, this.#settings.conversion);
    const nil = (): Element => {
      this.#usesXsi = true;
      return { name, attributes: [`xsi:nil="true"`], children: [] };
    };
    if (feature.many) {
      for (const value of object.eGet(feature) as EList<unknown>) {
        const text = literal(value);
        children.push(text === null ? nil() : { name, attributes: [], children: [], text: this.#escapeText(text) });
      }
      return;
    }
    const text = literal(object.eGet(feature));
    if (text === null) {
      children.push(nil());
    } else {
      attributes.push(`${name}="${this.#escapeAttribute(text)}"`);
    }
  }

  /**
   * A feature map: one element for each entry, in the map's order, named after the feature the
   * entry belongs to (`xmi/save-groups`). A reference to an object is always an `href`, also to
   * one of this resource. Text, comments and CDATA of mixed content are written between the
   * elements, which keep their own lines and indentation (`xmi/save-mixed`).
   */
  #featureMap(object: EObject, map: EStructuralFeature, children: Element[]): void {
    for (const entry of object.eGet(map) as EList<FeatureMapEntry>) {
      const feature = entry.eStructuralFeature;
      const name = feature.name as string;
      if (feature === MixedContent.text) {
        children.push({ name, attributes: [], children: [], raw: this.#escapeText(entry.value as string) });
        continue;
      }
      if (feature === MixedContent.comment) {
        // As recorded, a comment and a CDATA section are written as they are, unescaped.
        children.push({ name, attributes: [], children: [], raw: `<!--${this.#literal(entry.value as string, "a comment")}-->` });
        continue;
      }
      if (feature === MixedContent.cDATA) {
        children.push({ name, attributes: [], children: [], raw: `<![CDATA[${this.#literal(entry.value as string, "a CDATA section")}]]>` });
        continue;
      }
      if (!feature.isReference) {
        const [type, factory] = conversion(feature as EAttribute);
        const text = factory.convertToString(type, entry.value, this.#settings.conversion);
        if (text === null) {
          this.#usesXsi = true;
          children.push({ name, attributes: [`xsi:nil="true"`], children: [] });
        } else {
          children.push({ name, attributes: [], children: [], text: this.#escapeText(text) });
        }
        continue;
      }
      const reference = feature as EReference;
      const target = entry.value as EObject;
      if (reference.containment) {
        const type = this.#typeOf(target, reference);
        if (target.eIsProxy() || formatSupport.directResourceOf(target) !== null) {
          children.push(this.#href(name, target, type));
        } else {
          children.push(this.#object(target, name, type));
        }
      } else if (!this.#isDangling(target)) {
        const inThisDocument = !target.eIsProxy() && target.eResource() === this.#resource;
        children.push(this.#href(name, target, inThisDocument ? null : this.#referencedTypeOf(target, reference)));
      }
    }
  }

  /** The class to state for an object a reference holds, or null when the reference's type says it. */
  #typeOf(object: EObject, reference: EReference): string | null {
    const stated = this.#settings.saveTypeInformation || object.eClass() !== reference.eReferenceType;
    return stated ? this.#qualifiedName(object.eClass()) : null;
  }

  /**
   * The class to state for an object a cross-reference holds, or null. As recorded
   * (`xmi/save-href-types`, `xmi/annotations`), Java EMF states it only when the reference's type
   * is abstract, so that a reader could not make a proxy of that type: a reference to `EObject`,
   * or to a concrete class holding a subclass, states nothing.
   */
  #referencedTypeOf(object: EObject, reference: EReference): string | null {
    const type = reference.eReferenceType;
    const stated = this.#settings.saveTypeInformation || (type !== null && (type.abstract || type.interface) && object.eClass() !== type);
    return stated ? this.#qualifiedName(object.eClass()) : null;
  }

  #contained(object: EObject, reference: EReference, children: Element[]): void {
    const name = reference.name as string;
    for (const child of values(object, reference)) {
      const type = this.#typeOf(child, reference);
      if (child.eIsProxy() || formatSupport.directResourceOf(child) !== null) {
        // A child that is a proxy or a root of a resource of its own is referred to, not written.
        // Its extensions are written with the reference all the same (`xmi/extensions-follow-objects`).
        const element = this.#href(name, child, type);
        this.#extensions(child, element.children);
        children.push(element);
      } else {
        children.push(this.#object(child, name, type));
      }
    }
  }

  /**
   * A cross-reference: one attribute of fragments when every target is an object of this resource,
   * otherwise one element with an `href` for each target. In the encoded attribute style it is
   * always one attribute, of URIs. Targets that are in no resource are left out.
   */
  #referenced(object: EObject, reference: EReference, attributes: string[], children: Element[]): void {
    const name = reference.name as string;
    const targets = values(object, reference).filter((target) => !this.#isDangling(target));
    if (targets.length === 0) {
      return;
    }
    if (this.#settings.useEncodedAttributeStyle) {
      const uris = targets.map((target) => {
        const uri = this.#uriOf(target);
        // Only a target in another document states its class.
        const type = uri.startsWith("#") ? null : this.#referencedTypeOf(target, reference);
        return type === null ? uri : `${type} ${uri}`;
      });
      attributes.push(`${name}="${this.#escapeAttribute(uris.join(" "))}"`);
      return;
    }
    if (targets.every((target) => !target.eIsProxy() && target.eResource() === this.#resource)) {
      const fragments = targets.map((target) => this.#resource.getURIFragment(target) as string);
      attributes.push(`${name}="${this.#escapeAttribute(fragments.join(" "))}"`);
      return;
    }
    for (const target of targets) {
      children.push(this.#href(name, target, this.#referencedTypeOf(target, reference)));
    }
  }

  /** Whether the object is in no resource, which is reported as the options say. */
  #isDangling(target: EObject): boolean {
    if (target.eIsProxy() || target.eResource() !== null) {
      return false;
    }
    this.#dangling++;
    if (this.#settings.processDanglingHref !== "discard") {
      formatSupport.reportError(this.#resource, {
        kind: "DanglingHREF",
        message: `an object of class '${target.eClass().name ?? ""}' is referred to but is in no resource`,
      });
    }
    return true;
  }

  #href(name: string, target: EObject, type: string | null): Element {
    const attributes = type === null ? [] : [this.#type(type)];
    attributes.push(`href="${this.#escapeAttribute(this.#uriOf(target))}"`);
    return { name, attributes, children: [] };
  }

  /**
   * Text that is written as it is, where a character reference would not be read as one. A
   * character the encoding cannot hold is refused; Java EMF writes a byte that reads back as
   * another character.
   */
  #literal(value: string, where: string): string {
    const end = this.#settings.lineDelimiter;
    for (const char of value) {
      const code = char.codePointAt(0) as number;
      if (isControl(code, this.#settings) || code > this.#settings.lastLiteral) {
        const name = `U+${code.toString(16).toUpperCase().padStart(4, "0")}`;
        throw new SapwoodError("IllegalArgument", `the character ${name} cannot be written in ${where} in this encoding`);
      }
    }
    // Its line breaks are written as the delimiter, as text's are (`xmi/save-line-delimiter-mixed`).
    return end === "\n" ? value : value.replaceAll("\n", end);
  }

  #escapeAttribute(value: string): string {
    return escape(value, true, this.#settings);
  }

  #escapeText(value: string): string {
    return escape(value, false, this.#settings);
  }

  /** The URI, as seen from this resource, of a proxy or of an object that is in a resource. */
  #uriOf(target: EObject): string {
    let resourceURI: URI;
    let fragment: string;
    if (target.eIsProxy()) {
      const proxy = target.eProxyURI() as URI;
      resourceURI = proxy.trimFragment();
      const text = proxy.toString();
      fragment = text.slice(text.indexOf("#") + 1);
    } else {
      const resource = target.eResource() as Resource;
      resourceURI = resource.uri;
      fragment = resource.getURIFragment(target) as string;
    }
    if (resourceURI.equals(this.#base)) {
      return `#${fragment}`;
    }
    return `${this.#relative(resourceURI).toString()}#${fragment}`;
  }

  /** The URI of another resource relative to this one's where the two allow it. */
  #relative(uri: URI): URI {
    const base = this.#base;
    const related = uri.authority === base.authority && uri.device === base.device && uri.hasAbsolutePath() && base.hasAbsolutePath();
    return related ? uri.deresolve(base, true, true, false) : uri;
  }
}

/** The objects a reference holds, one or many. */
function values(object: EObject, reference: EReference): EObject[] {
  const value = object.eGet(reference);
  return reference.many ? (value as EList<EObject>).toArray() : [value as EObject];
}

/** Features a document holds: not transient, and not the reference to an object's container. */
function persisted(feature: EStructuralFeature): boolean {
  return !feature.transient && !(feature.isReference && (feature as EReference).container);
}

/** The element as text, without a line break after it. */
function render(element: Element, indent: string, settings: Settings): string {
  if (element.raw !== undefined) {
    return element.raw;
  }
  if (element.extension !== undefined) {
    return `${indent}${element.extension()}`;
  }
  const start = `${indent}<${element.name}${attributes(element, indent, settings)}`;
  if (element.text !== undefined) {
    return `${start}>${element.text}</${element.name}>`;
  }
  if (element.children.length === 0) {
    return `${start}/>`;
  }
  if (!settings.formatted) {
    return `${start}>${element.children.map((child) => render(child, "", settings)).join("")}</${element.name}>`;
  }
  // Each element ends its line; text, comments and CDATA do not.
  const end = settings.lineDelimiter;
  const children = element.children.map((child) => render(child, indent + INDENT, settings) + (child.raw === undefined ? end : ""));
  return `${start}>${end}${children.join("")}${indent}</${element.name}>`;
}

/**
 * An element's attributes, each after a space or, once the line is longer than the line width, at
 * the start of a new line. The document element's own attributes are laid out as if the header's
 * were not there, except that the first of them follows the header's line.
 */
function attributes(element: Element, indent: string, settings: Settings): string {
  const width = settings.lineWidth;
  const start = indent.length + 1 + element.name.length;
  const header = element.headerLength ?? 0;
  let out = "";
  let headerLine = start;
  let line = start;
  element.attributes.forEach((attribute, index) => {
    const own = index >= header;
    const brokenInOwnRun = line > width;
    if (own) {
      line = brokenInOwnRun ? indent.length + ATTRIBUTE_INDENT.length + attribute.length : line + 1 + attribute.length;
    }
    const broken = index <= header ? headerLine > width : brokenInOwnRun;
    if (!own) {
      headerLine = broken ? indent.length + ATTRIBUTE_INDENT.length + attribute.length : headerLine + 1 + attribute.length;
    }
    out += broken ? `${settings.lineDelimiter}${indent}${ATTRIBUTE_INDENT}${attribute}` : ` ${attribute}`;
  });
  return out;
}

/** Fails for a character XML cannot hold, even as a reference; says whether it must be a reference. */
function isControl(code: number, settings: Settings): boolean {
  const control = code < 0x20 && code !== 0x9 && code !== 0xa && code !== 0xd;
  const allowed = settings.xmlVersion === "1.1" && code !== 0;
  if ((control && !allowed) || code === 0xfffe || code === 0xffff || (code >= 0xd800 && code <= 0xdfff)) {
    throw new SapwoodError("IllegalArgument", `the character U+${code.toString(16).toUpperCase().padStart(4, "0")} cannot be written in XML ${settings.xmlVersion}`);
  }
  return control;
}

function escape(value: string, attribute: boolean, settings: Settings): string {
  let out = "";
  for (const char of value) {
    const code = char.codePointAt(0) as number;
    const control = isControl(code, settings);
    if (char === "&") {
      out += "&amp;";
    } else if (char === "<") {
      out += "&lt;";
    } else if (char === '"') {
      out += "&quot;";
    } else if (char === "\r") {
      out += "&#xD;";
    } else if (!attribute && char === "\n") {
      out += settings.lineDelimiter;
    } else if (attribute && char === "\n") {
      out += "&#xA;";
    } else if (attribute && char === "\t") {
      out += "&#x9;";
    } else if (!attribute && char === ">" && out.endsWith("]]")) {
      out += "&gt;";
    } else if (control || code > settings.lastLiteral) {
      out += `&#x${code.toString(16)};`;
    } else {
      out += char;
    }
  }
  return out;
}

/** The outermost package a package is nested in, or the package itself. */
function rootOf(pkg: EPackage): EPackage {
  let root: EObject = pkg;
  for (let outer = root.eContainer(); outer !== null; outer = outer.eContainer()) {
    root = outer;
  }
  return root as EPackage;
}

/**
 * An attribute's data type and the factory that converts its values. A type that is still a proxy
 * after looking for it without loading cannot convert anything, so saving fails with that reason.
 */
function conversion(feature: EAttribute): [EDataType, EFactory] {
  const type = feature.eAttributeType;
  const factory = (type?.ePackage?.eGet("eFactoryInstance") ?? null) as EFactory | null;
  if (type === null || factory === null) {
    const proxy = feature.eType?.eProxyURI() ?? null;
    throw new SapwoodError(
      "IllegalState",
      proxy === null
        ? `the type of '${feature.name ?? ""}' has no factory`
        : `the type of '${feature.name ?? ""}' is an unresolved proxy (${proxy.toString()}): resolve the metamodel first`,
    );
  }
  return [type, factory];
}
