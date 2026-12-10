import type { EList } from "../elist.js";
import type { EObject } from "../eobject.js";
import { EAnnotation, EModelElement, ENamedElement, type EReference } from "./metaobjects.js";

// Fragment segments for metamodel objects, as recorded on Java EMF in `bootstrap/ecore-package`
// and `resources/metamodel-fragments`. Inside a model element, a named element is addressed by
// its name and an annotation by its source between percent signs; a repeated key gets `.n`,
// counting the earlier siblings with the same key. Everything else is addressed by position.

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

/** The positional segment: `@feature` or `@feature.index`. */
export function positionalSegment(container: EObject, child: EObject): string | null {
  const feature = child.eContainmentFeature();
  if (feature === null) {
    return null;
  }
  return feature.many ? `@${feature.name}.${(container.eGet(feature) as EList<EObject>).indexOf(child)}` : `@${feature.name}`;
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
