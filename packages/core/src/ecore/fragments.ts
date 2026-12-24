import type { EList } from "../elist.js";
import type { EObject } from "../eobject.js";
import { illegalArgument, indexOutOfBounds } from "../errors.js";
import { convertToString, createFromString } from "./data-types.js";
import { EAnnotation, type EAttribute, EModelElement, ENamedElement, type EReference } from "./metaobjects.js";

// Fragment segments for metamodel objects, as recorded on Java EMF in `bootstrap/ecore-package`
// and `resources/metamodel-fragments`. Inside a model element, a named element is addressed by
// its name and an annotation by its source between percent signs; a repeated key gets `.n`,
// counting the earlier siblings with the same key. Everything else is addressed by its feature.

/** The characters the recordings show escaped; `:`, `&`, `=`, `.`, `@` and non-ASCII letters are not. */
const ESCAPES = new Map([
  ["%", "%25"],
  [" ", "%20"],
  ["#", "%23"],
  ["?", "%3F"],
  ["/", "%2F"],
  ["[", "%5B"],
  ["]", "%5D"],
]);

/** A missing name or source is a lone percent sign. */
function encode(text: string | null): string {
  return text === null ? "%" : [...text].map((ch) => ESCAPES.get(ch) ?? ch).join("");
}

/** Decodes the escapes that are valid and leaves everything else as written. */
function decode(text: string): string {
  return text.replace(/(?:%[0-9A-Fa-f]{2})+/g, (run) => {
    try {
      return decodeURIComponent(run);
    } catch {
      return run;
    }
  });
}

function keyOf(child: EObject): string | null {
  if (child instanceof ENamedElement) {
    return encode(child.name);
  }
  return child instanceof EAnnotation ? `%${encode(child.source)}%` : null;
}

/** Each keyed child of `parent` with its segment. */
function keyedChildren(parent: EObject): [EObject, string][] {
  const seen = new Map<string, number>();
  const result: [EObject, string][] = [];
  for (const child of parent.eContents()) {
    const key = keyOf(child);
    if (key !== null) {
      const earlier = seen.get(key) ?? 0;
      seen.set(key, earlier + 1);
      result.push([child, earlier === 0 ? key : `${key}.${earlier}`]);
    }
  }
  return result;
}

/** The name-based segment for `child` in `container`, or null when it is addressed by position. */
export function namedSegment(container: EObject, child: EObject): string | null {
  if (!(container instanceof EModelElement) || keyOf(child) === null) {
    return null;
  }
  return keyedChildren(container).find(([c]) => c === child)?.[1] ?? null;
}

/**
 * The segment for `child` by the feature that holds it: `@feature`, `@feature.index`, or, when the
 * reference has `eKeys`, `@feature[key='value',…]` (recorded in `resources/keyed-fragments`).
 */
export function featureSegment(container: EObject, child: EObject): string | null {
  const feature = child.eContainmentFeature() as EReference | null;
  if (feature === null) {
    return null;
  }
  if (!feature.many) {
    return `@${feature.name}`;
  }
  const keys = feature.eKeys;
  return keys.size === 0
    ? `@${feature.name}.${(container.eGet(feature) as EList<EObject>).indexOf(child)}`
    : `@${feature.name}[${keys.toArray().map((key) => `${key.name}=${keyText(child, key)}`).join(",")}]`;
}

/** A key's value as a path writes it: quoted, `null` without one, and a list in brackets. */
function keyText(object: EObject, key: EAttribute): string {
  const text = (value: unknown): string => {
    const literal = literalOf(key, value);
    return literal === null ? "null" : `'${literal.replace(KEY_ESCAPES, escapeCharacter)}'`;
  };
  const value = object.eGet(key);
  return key.many ? `[${(value as EList<unknown>).toArray().map(text).join(",")}]` : text(value);
}

/** The characters the recordings show escaped in a key's value. `?`, `[`, `]` and non-ASCII ones are not. */
const KEY_ESCAPES = /[\x00-\x20"#%&',/:<>]/g;

function escapeCharacter(ch: string): string {
  return `%${ch.charCodeAt(0).toString(16).toUpperCase().padStart(2, "0")}`;
}

function literalOf(attribute: EAttribute, value: unknown): string | null {
  const type = attribute.eAttributeType;
  return type === null ? null : convertToString(type, value);
}

/**
 * The first object of a many-valued reference that has the values between the brackets of a
 * segment such as `@employees[first='Ann',last='Lee']`, or null. Any attributes of the reference's
 * type may be named, in any order, not only its keys. Throws `IllegalArgument` when the text is
 * malformed, names no attribute or gives a value its type can't read (`resources/keyed-lookup`).
 */
export function keyedChild(parent: EObject, reference: EReference, text: string): EObject | null {
  const wanted: [EAttribute, string | null | (string | null)[]][] = [];
  let at = 0;
  const malformed = () => illegalArgument(`'${text}' does not select an object of '${reference.name}' by its values`);
  const value = (attribute: EAttribute): string | null => {
    if (text.startsWith("null", at)) {
      at += 4;
      return null;
    }
    const quote = text[at];
    const end = quote === "'" || quote === '"' ? text.indexOf(quote, at + 1) : -1;
    if (end < 0) {
      throw malformed();
    }
    const type = attribute.eAttributeType;
    const plain = decode(text.slice(at + 1, end));
    at = end + 1;
    return type === null ? plain : literalOf(attribute, createFromString(type, plain));
  };
  while (at < text.length) {
    const equals = text.indexOf("=", at);
    const attribute = equals < 0 ? null : reference.eReferenceType?.getEStructuralFeature(text.slice(at, equals));
    if (attribute === null || attribute === undefined || attribute.isReference) {
      throw malformed();
    }
    at = equals + 1;
    if (at === text.length) {
      throw indexOutOfBounds(at, at);
    }
    if (text[at] === "[") {
      const list: (string | null)[] = [];
      at++;
      while (text[at] !== "]") {
        list.push(value(attribute as EAttribute));
        if (text[at] === ",") {
          at++;
        } else if (text[at] !== "]") {
          throw malformed();
        }
      }
      at++;
      wanted.push([attribute as EAttribute, list]);
    } else {
      wanted.push([attribute as EAttribute, value(attribute as EAttribute)]);
    }
    if (at < text.length && text[at++] !== ",") {
      throw malformed();
    }
  }
  const matches = (object: EObject): boolean =>
    wanted.every(([attribute, literal]) => {
      const held = object.eGet(attribute);
      if (!attribute.many) {
        return literalOf(attribute, held) === literal;
      }
      const values = (held as EList<unknown>).toArray();
      return Array.isArray(literal) && values.length === literal.length && values.every((v, i) => literalOf(attribute, v) === literal[i]);
    });
  return (parent.eGet(reference) as EList<EObject>).toArray().find(matches) ?? null;
}

/**
 * The child of `parent` a name-based segment selects, or null. A segment may be written with or
 * without escapes; Java EMF accepts both.
 */
export function namedChild(parent: EObject, segment: string): EObject | null {
  if (!(parent instanceof EModelElement)) {
    return null;
  }
  const children = keyedChildren(parent);
  const exact = children.find(([, s]) => s === segment);
  if (exact !== undefined) {
    return exact[0];
  }
  const plain = decode(segment);
  return children.find(([, s]) => decode(s) === plain)?.[0] ?? null;
}

/** The child a positional segment selects, or null. */
export function positionalChild(parent: EObject, segment: string): EObject | null {
  const match = /^@([^.]+)(?:\.(\d+))?$/.exec(segment);
  const feature = match === null ? null : parent.eClass().getEStructuralFeature(match[1] as string);
  if (match === null || feature === null || !feature.isReference || !(feature as EReference).containment) {
    return null;
  }
  const value = parent.eGet(feature);
  if (feature.many) {
    return match[2] === undefined ? null : ((value as EList<EObject>).toArray()[Number(match[2])] ?? null);
  }
  return match[2] === undefined ? ((value as EObject | null) ?? null) : null;
}
