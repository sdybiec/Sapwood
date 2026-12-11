import {
  formatSupport,
  SapwoodError,
  type EAttribute,
  type EClass,
  type EDataType,
  type EFactory,
  type EList,
  type EObject,
  type EPackage,
  type EReference,
  type EStructuralFeature,
  type Resource,
  type ResourceFormat,
  type URI,
} from "@sapwood/core";

export const XMI_NS_URI = "http://www.omg.org/XMI";
export const XSI_NS_URI = "http://www.w3.org/2001/XMLSchema-instance";

const INDENT = "  ";

/**
 * Writes a resource's contents as an XMI document, as Java EMF's XMI resource writes it with its
 * default options: ASCII, so every character outside ASCII is a character reference. Never resolves
 * proxies. A reference to an object that is in no resource is reported in `resource.errors` and the
 * save fails with `IllegalState`; a character XML cannot hold fails it with `IllegalArgument`.
 */
export function saveXmi(resource: Resource): string {
  formatSupport.beginSave(resource);
  const text = new Writer(resource).document();
  formatSupport.endSave(resource);
  return text;
}

/** The XMI format for a resource set's format registry. Reading is not implemented yet. */
export const xmiFormat: ResourceFormat = {
  contentType: "application/xmi+xml",
  read() {
    throw new SapwoodError("Unsupported", "reading XMI is not implemented yet");
  },
  write(resource) {
    // The document is ASCII, so each character is one byte.
    const text = saveXmi(resource);
    const bytes = new Uint8Array(text.length);
    for (let i = 0; i < text.length; i++) {
      bytes[i] = text.charCodeAt(i);
    }
    return bytes;
  },
};

interface Element {
  readonly name: string;
  readonly attributes: string[];
  readonly children: (Element | string)[];
  /** Text content, for a many-valued attribute's value; children are then empty. */
  readonly text?: string;
}

class Writer {
  readonly #resource: Resource;
  readonly #base: URI;
  /** Namespace prefixes in the order their packages are first used. */
  readonly #prefixes = new Map<EPackage, string>();
  #usesXsi = false;
  #dangling = 0;

  constructor(resource: Resource) {
    this.#resource = resource;
    this.#base = resource.uri;
  }

  document(): string {
    const roots = this.#resource.contents.toArray();
    const elements = roots.map((root) => this.#object(root, this.#qualifiedName(root.eClass()), null));
    if (this.#dangling > 0) {
      throw new SapwoodError("IllegalState", "the resource refers to objects that are in no resource");
    }
    const header = [`xmi:version="2.0"`, `xmlns:xmi="${XMI_NS_URI}"`];
    if (this.#usesXsi) {
      header.push(`xmlns:xsi="${XSI_NS_URI}"`);
    }
    for (const [pkg, prefix] of this.#prefixes) {
      header.push(`xmlns:${prefix}="${escapeAttribute(pkg.nsURI ?? "")}"`);
    }
    const only = elements.length === 1 ? (elements[0] as Element) : null;
    const top: Element =
      only !== null
        ? { name: only.name, attributes: [...header, ...only.attributes], children: only.children }
        : { name: "xmi:XMI", attributes: header, children: elements };
    const lines = [`<?xml version="1.0" encoding="ASCII"?>`];
    render(top, "", lines);
    return `${lines.join("\n")}\n`;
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
    const children: (Element | string)[] = [];
    if (type !== null) {
      attributes.push(this.#type(type));
    }
    const id = this.#resource.getID(object);
    if (id !== null) {
      attributes.push(`xmi:id="${escapeAttribute(id)}"`);
    }
    for (const feature of object.eClass().eAllStructuralFeatures) {
      if (feature.name === null || !persisted(feature) || !object.eIsSet(feature)) {
        continue;
      }
      if (!feature.isReference) {
        this.#attribute(object, feature as EAttribute, attributes, children);
      } else if ((feature as EReference).containment) {
        this.#contained(object, feature as EReference, children);
      } else {
        this.#referenced(object, feature as EReference, attributes, children);
      }
    }
    return { name, attributes, children };
  }

  #type(qualifiedName: string): string {
    this.#usesXsi = true;
    return `xsi:type="${qualifiedName}"`;
  }

  #attribute(object: EObject, feature: EAttribute, attributes: string[], children: (Element | string)[]): void {
    const name = feature.name as string;
    const type = feature.eAttributeType as EDataType;
    const factory = type.ePackage?.eGet("eFactoryInstance") as EFactory;
    const literal = (value: unknown): string | null => factory.convertToString(type, value);
    const nil = (): Element => {
      this.#usesXsi = true;
      return { name, attributes: [`xsi:nil="true"`], children: [] };
    };
    if (feature.many) {
      for (const value of object.eGet(feature) as EList<unknown>) {
        const text = literal(value);
        children.push(text === null ? nil() : { name, attributes: [], children: [], text: escapeText(text) });
      }
      return;
    }
    const text = literal(object.eGet(feature));
    if (text === null) {
      children.push(nil());
    } else {
      attributes.push(`${name}="${escapeAttribute(text)}"`);
    }
  }

  #contained(object: EObject, reference: EReference, children: (Element | string)[]): void {
    const name = reference.name as string;
    for (const child of values(object, reference)) {
      const type = child.eClass() !== reference.eReferenceType ? this.#qualifiedName(child.eClass()) : null;
      if (child.eIsProxy() || formatSupport.directResourceOf(child) !== null) {
        // A child that is a proxy or a root of a resource of its own is referred to, not written.
        children.push(this.#href(name, child, type));
      } else {
        children.push(this.#object(child, name, type));
      }
    }
  }

  /**
   * A cross-reference: one attribute of fragments when every target is an object of this resource,
   * otherwise one element with an `href` for each target.
   */
  #referenced(object: EObject, reference: EReference, attributes: string[], children: (Element | string)[]): void {
    const name = reference.name as string;
    const targets = values(object, reference);
    if (targets.every((target) => !target.eIsProxy() && target.eResource() === this.#resource)) {
      const fragments = targets.map((target) => this.#resource.getURIFragment(target) as string);
      attributes.push(`${name}="${escapeAttribute(fragments.join(" "))}"`);
      return;
    }
    for (const target of targets) {
      const type = target.eClass() !== reference.eReferenceType ? this.#qualifiedName(target.eClass()) : null;
      children.push(this.#href(name, target, type));
    }
  }

  #href(name: string, target: EObject, type: string | null): Element {
    const attributes = type === null ? [] : [this.#type(type)];
    const href = this.#uriOf(target);
    if (href !== null) {
      attributes.push(`href="${escapeAttribute(href)}"`);
    }
    return { name, attributes, children: [] };
  }

  /** The target's URI as seen from this resource, or null for an object that is in no resource. */
  #uriOf(target: EObject): string | null {
    let resourceURI: URI;
    let fragment: string;
    if (target.eIsProxy()) {
      const proxy = target.eProxyURI() as URI;
      resourceURI = proxy.trimFragment();
      const text = proxy.toString();
      fragment = text.slice(text.indexOf("#") + 1);
    } else {
      const resource = target.eResource();
      if (resource === null) {
        this.#dangling++;
        formatSupport.reportError(this.#resource, {
          kind: "DanglingHREF",
          message: `an object of class '${target.eClass().name ?? ""}' is referred to but is in no resource`,
        });
        return null;
      }
      resourceURI = resource.uri;
      fragment = resource.getURIFragment(target) as string;
    }
    if (resourceURI.equals(this.#base)) {
      return `#${fragment}`;
    }
    const relative =
      resourceURI.authority === this.#base.authority &&
      resourceURI.device === this.#base.device &&
      resourceURI.hasAbsolutePath() &&
      this.#base.hasAbsolutePath()
        ? resourceURI.deresolve(this.#base, true, true, false)
        : resourceURI;
    return `${relative.toString()}#${fragment}`;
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

function render(element: Element, indent: string, lines: string[]): void {
  const start = `${indent}<${[element.name, ...element.attributes].join(" ")}`;
  if (element.text !== undefined) {
    // Text can hold line breaks of its own; they are part of the value, not of the layout.
    lines.push(...`${start}>${element.text}</${element.name}>`.split("\n"));
  } else if (element.children.length === 0) {
    lines.push(`${start}/>`);
  } else {
    lines.push(`${start}>`);
    for (const child of element.children) {
      render(child as Element, indent + INDENT, lines);
    }
    lines.push(`${indent}</${element.name}>`);
  }
}

/** Fails for a character XML 1.0 cannot hold, even as a reference. */
function check(code: number): void {
  if (code < 0x20 && code !== 0x9 && code !== 0xa && code !== 0xd) {
    throw new SapwoodError("IllegalArgument", `the character U+${code.toString(16).toUpperCase().padStart(4, "0")} cannot be written in XML`);
  }
}

function escape(value: string, attribute: boolean): string {
  let out = "";
  for (const char of value) {
    const code = char.codePointAt(0) as number;
    check(code);
    if (char === "&") {
      out += "&amp;";
    } else if (char === "<") {
      out += "&lt;";
    } else if (char === '"') {
      out += "&quot;";
    } else if (char === "\r") {
      out += "&#xD;";
    } else if (attribute && char === "\n") {
      out += "&#xA;";
    } else if (attribute && char === "\t") {
      out += "&#x9;";
    } else if (!attribute && char === ">" && out.endsWith("]]")) {
      out += "&gt;";
    } else if (code > 0x7e && code !== 0x7f) {
      out += `&#x${code.toString(16)};`;
    } else {
      out += char;
    }
  }
  return out;
}

function escapeAttribute(value: string): string {
  return escape(value, true);
}

function escapeText(value: string): string {
  return escape(value, false);
}
