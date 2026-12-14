// A metamodel's content hash, as the Sapwood Protocol's `open` carries it (ADR 0038). Sapwood for
// Java computes the same hash from the same package (`dev.sapwood.protocol.MetamodelHash`), and the
// conformance suite checks that both agree (`protocol/metamodel-hash`).

import { EEnumLiteral, type EAttribute, type EFactory, type EPackage, type EReference } from "./ecore/metaobjects.js";
import type { EList } from "./elist.js";
import type { EObject } from "./eobject.js";

/**
 * A package's canonical form: the conformance suite's canonical tree (conformance/README.md),
 * written as compact JSON.
 *
 * - Each object is `{"$id":fragment,"eClass":classURI,feature:value,…}`, with the features that
 *   are neither derived nor transient and are set, in the order its class lists them.
 * - Contained objects nest. A reference to an object in the same package is `{"$ref":fragment}`;
 *   one to an object in another package is `{"$ref":"nsURI#fragment"}`, that package's namespace
 *   URI, wherever its file is. A proxy is `{"$ref":proxyURI}`.
 * - Fragments are name-based, as EMF writes them for Ecore objects.
 * - Strings, booleans and integers are JSON values; any other value is its data type's literal.
 * - Strings escape only `"`, `\` and control characters (as `\u00xx`, lowercase); there is no
 *   whitespace.
 */
export function canonicalMetamodel(pkg: EPackage): string {
  return json(tree(pkg, pkg));
}

/** A package's content hash: `sha256:` and the hex SHA-256 of its UTF-8 {@link canonicalMetamodel}. */
export async function metamodelHash(pkg: EPackage): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(canonicalMetamodel(pkg)));
  return `sha256:${[...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("")}`;
}

type Json = string | number | boolean | null | Json[] | { readonly [key: string]: Json };

function tree(object: EObject, root: EObject): Json {
  const node: Record<string, Json> = { $id: fragmentOf(object), eClass: uriOf(object.eClass()) };
  for (const feature of object.eClass().eAllStructuralFeatures) {
    if (feature.derived || feature.transient || !object.eIsSet(feature)) {
      continue;
    }
    const single = (value: unknown): Json => {
      if (value === null || value === undefined) {
        return null;
      }
      if (!feature.isReference) {
        return attribute(feature as EAttribute, value);
      }
      const target = value as EObject;
      if ((feature as EReference).containment) {
        return tree(target, root);
      }
      const proxy = target.eProxyURI();
      if (proxy !== null) {
        return { $ref: proxy.toString() };
      }
      return { $ref: rootOf(target) === root ? fragmentOf(target) : uriOf(target) };
    };
    const value = object.eGet(feature);
    node[feature.name as string] = feature.many ? [...(value as EList<unknown>)].map(single) : single(value);
  }
  return node;
}

function attribute(feature: EAttribute, value: unknown): Json {
  if (typeof value === "string" || typeof value === "boolean") {
    return value;
  }
  if (typeof value === "number" && Number.isInteger(value) && isIntegral(feature)) {
    return value;
  }
  if (value instanceof EEnumLiteral) {
    return value.literal;
  }
  const type = feature.eAttributeType;
  const factory = (type?.ePackage?.eGet("eFactoryInstance") ?? null) as EFactory | null;
  return type === null || factory === null ? String(value) : (factory.convertToString(type, value) ?? null);
}

/** Whether a feature's values are Java `int`, `short` or `byte`, which Java writes as JSON numbers. */
function isIntegral(feature: EAttribute): boolean {
  const name = feature.eAttributeType?.instanceClassName ?? "";
  return ["int", "short", "byte", "java.lang.Integer", "java.lang.Short", "java.lang.Byte"].includes(name);
}

/** The URI of an object by its package: `nsURI#fragment`. */
function uriOf(object: EObject): string {
  const pkg = rootOf(object) as EPackage;
  return `${pkg.nsURI ?? ""}#${fragmentOf(object)}`;
}

function rootOf(object: EObject): EObject {
  let current = object;
  while (current.eContainer() !== null) {
    current = current.eContainer() as EObject;
  }
  return current;
}

/**
 * EMF's name-based fragment of an object in a package (`bootstrap/ecore-package`): a named object
 * uses its name, with `.n` when n earlier siblings share it; an annotation uses its source between
 * percent signs, with `/` written as `%2F` and a missing source as `%`; anything else its position,
 * `@feature` or `@feature.index`.
 */
function fragmentOf(object: EObject): string {
  const segments: string[] = [];
  for (let current: EObject | null = object; current?.eContainer() != null; current = current.eContainer()) {
    segments.unshift(segmentOf(current, current.eContainer() as EObject));
  }
  return segments.length === 0 ? "/" : `//${segments.join("/")}`;
}

function segmentOf(object: EObject, container: EObject): string {
  const named = (o: EObject): boolean => o.eClass().getEStructuralFeature("name") !== null;
  if (named(object)) {
    const name = String(object.eGet("name"));
    const siblings = container.eContents();
    const earlier = siblings.slice(0, siblings.indexOf(object)).filter((s) => named(s) && s.eGet("name") === name).length;
    return earlier === 0 ? name : `${name}.${earlier}`;
  }
  if (object.eClass().name === "EAnnotation") {
    const source = object.eGet("source") as string | null;
    return `%${source === null ? "%" : source.replaceAll("/", "%2F")}%`;
  }
  const feature = object.eContainmentFeature() as EReference;
  return feature.many ? `@${feature.name}.${(container.eGet(feature) as EList<EObject>).indexOf(object)}` : `@${feature.name}`;
}

/** Compact JSON with keys in insertion order and the minimal string escapes {@link canonicalMetamodel} states. */
function json(value: Json): string {
  if (value === null) {
    return "null";
  }
  if (typeof value === "string") {
    return string(value);
  }
  if (typeof value === "number" || typeof value === "boolean") {
    return String(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map(json).join(",")}]`;
  }
  return `{${Object.entries(value)
    .map(([key, entry]) => `${string(key)}:${json(entry)}`)
    .join(",")}}`;
}

function string(text: string): string {
  let out = '"';
  for (const char of text) {
    const code = char.codePointAt(0) as number;
    if (char === '"' || char === "\\") {
      out += `\\${char}`;
    } else if (code < 0x20) {
      out += `\\u${code.toString(16).padStart(4, "0")}`;
    } else {
      out += char;
    }
  }
  return `${out}"`;
}
