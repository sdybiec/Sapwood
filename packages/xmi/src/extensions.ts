import type { EObject, Resource } from "@emf-sapwood/core";

/**
 * `xmi:Extension` elements, kept as Java EMF's XMI resource keeps them: per resource, for the
 * object whose element held them, and written again after that object's features
 * (`xmi/load-extensions`, ADR 0026).
 *
 * The content is a small XML tree whose names carry namespace URIs, not prefixes: the prefixes a
 * document declared are not kept, and a save declares each namespace on the document element under
 * a prefix of its own.
 */
export type ExtensionNode = ExtensionElement | ExtensionText | ExtensionInstruction;

export interface ExtensionElement {
  readonly kind: "element";
  /** The element's namespace URI, or null for an element in no namespace. */
  namespace: string | null;
  /** The element's local name. */
  name: string;
  /** The attributes, without namespace declarations, in the order they were read. */
  attributes: ExtensionAttribute[];
  children: ExtensionNode[];
}

export interface ExtensionAttribute {
  /** The attribute's namespace URI, or null for an attribute without a prefix. */
  namespace: string | null;
  name: string;
  value: string;
}

/** Character data: text and CDATA sections alike. Comments are not kept. */
export interface ExtensionText {
  readonly kind: "text";
  text: string;
}

export interface ExtensionInstruction {
  readonly kind: "instruction";
  target: string;
  data: string;
}

const extensions = new WeakMap<Resource, Map<EObject, ExtensionElement[]>>();

/**
 * The `xmi:Extension` elements of a resource's objects: a live map, which a save writes from. An
 * object keeps its entry when it moves to another resource, as in Java EMF; that resource does not
 * write it. Each load starts the map afresh.
 */
export function xmiExtensions(resource: Resource): Map<EObject, ExtensionElement[]> {
  let map = extensions.get(resource);
  if (map === undefined) {
    map = new Map();
    extensions.set(resource, map);
  }
  return map;
}

/** Starts a resource's map afresh, for a load. */
export function forgetExtensions(resource: Resource): void {
  extensions.delete(resource);
}

/** The extensions a resource keeps for an object, if any, without creating its map. */
export function extensionsOf(resource: Resource, object: EObject): readonly ExtensionElement[] {
  return extensions.get(resource)?.get(object) ?? [];
}

const SEPARATORS = /[/:#?=]/;
const NOT_NAME = /[^A-Za-z0-9._-]/g;

/**
 * The prefix Java EMF gives a namespace it declares for an extension, fitted to the recordings in
 * `xmi/load-extensions`: the URI's last part, splitting at `/`, `:`, `#`, `?` and `=`. A part that
 * starts with a digit takes the parts before it, joined by `_`, until it starts with something
 * else. A part with other characters than letters, digits, `.`, `-` and `_` keeps only what follows
 * the last of them. A prefix that still does not start with a letter or `_` gets `_` in front.
 */
export function derivedPrefix(uri: string): string {
  const parts = uri.split(SEPARATORS).filter((part) => part.length > 0);
  let index = parts.length - 1;
  let prefix = parts[index] ?? "";
  const odd = [...prefix.matchAll(NOT_NAME)];
  if (odd.length > 0) {
    prefix = prefix.slice(((odd[odd.length - 1] as RegExpMatchArray).index as number) + 1);
  } else {
    while (/^[0-9]/.test(prefix) && index > 0) {
      index--;
      prefix = `${parts[index] as string}_${prefix}`;
    }
  }
  return /^[A-Za-z_]/.test(prefix) ? prefix : `_${prefix}`;
}
