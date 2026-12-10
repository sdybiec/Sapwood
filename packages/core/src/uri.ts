/**
 * URIs for resources and references. The `URI` class follows what the conformance suite records
 * Java EMF's URI doing (conformance/scenarios/uri); see docs/decisions/0009-uri.md.
 */

import { illegalArgument, indexOutOfBounds } from "./errors.js";

/** Schemes whose authority is another URI that ends in `!`, as in `jar:file:/a.jar!/b`. */
const ARCHIVE_SCHEMES: ReadonlySet<string> = new Set(["jar", "zip", "archive"]);

interface Parts {
  readonly scheme: string | null;
  /** Everything after the scheme of a URI that is not hierarchical, such as `mailto:x@y`. */
  readonly opaquePart: string | null;
  readonly authority: string | null;
  /** A drive, such as `c:`. */
  readonly device: string | null;
  readonly absolutePath: boolean;
  readonly segments: readonly string[];
  readonly query: string | null;
  readonly fragment: string | null;
}

const NO_SEGMENTS: readonly string[] = Object.freeze([]);

function isArchiveScheme(scheme: string | null): boolean {
  return scheme !== null && ARCHIVE_SCHEMES.has(scheme);
}

/** Parses a URI's text without its fragment. */
function parseParts(text: string, fragment: string | null): Parts {
  let scheme: string | null = null;
  let rest = text;
  const mark = rest.search(/[:/?]/);
  if (mark >= 0 && rest[mark] === ":") {
    scheme = rest.slice(0, mark).toLowerCase();
    rest = rest.slice(mark + 1);
  }
  let authority: string | null = null;
  if (isArchiveScheme(scheme)) {
    const end = rest.lastIndexOf("!/");
    if (end < 0) {
      throw illegalArgument(`an archive URI needs "!/" after the archive: ${text}`);
    }
    authority = rest.slice(0, end + 1);
    rest = rest.slice(end + 1);
  } else if (scheme !== null && !rest.startsWith("/")) {
    return {
      scheme,
      opaquePart: rest,
      authority: null,
      device: null,
      absolutePath: false,
      segments: NO_SEGMENTS,
      query: null,
      fragment,
    };
  } else if (rest.startsWith("//")) {
    const found = rest.slice(2).search(/[/?]/);
    const end = found < 0 ? rest.length : found + 2;
    authority = rest.slice(2, end);
    rest = rest.slice(end);
  }
  let query: string | null = null;
  const question = rest.indexOf("?");
  if (question >= 0) {
    query = rest.slice(question + 1);
    rest = rest.slice(0, question);
  }
  let device: string | null = null;
  if (rest.startsWith("/")) {
    const slash = rest.indexOf("/", 1);
    const first = rest.slice(1, slash < 0 ? rest.length : slash);
    if (first.endsWith(":")) {
      device = first;
      rest = slash < 0 ? "" : rest.slice(slash);
    }
  }
  const absolutePath = rest.startsWith("/");
  const path = absolutePath ? rest.slice(1) : rest;
  return {
    scheme,
    opaquePart: null,
    authority,
    device,
    absolutePath,
    segments: path === "" ? NO_SEGMENTS : Object.freeze(path.split("/")),
    query,
    fragment,
  };
}

function textOf(parts: Parts): string {
  let text = parts.scheme === null ? "" : `${parts.scheme}:`;
  if (parts.opaquePart !== null) {
    text += parts.opaquePart;
  } else {
    if (parts.authority !== null) {
      text += isArchiveScheme(parts.scheme) ? parts.authority : `//${parts.authority}`;
    }
    if (parts.device !== null) {
      text += `/${parts.device}`;
    }
    if (parts.absolutePath) {
      text += "/";
    }
    text += parts.segments.join("/");
    if (parts.query !== null) {
      text += `?${parts.query}`;
    }
  }
  if (parts.fragment !== null) {
    text += `#${parts.fragment}`;
  }
  return text;
}

type Part = "segment" | "authority" | "query" | "fragment" | "opaquePart";

/** Characters escaped in every part of a URI, besides control characters and `%`. */
const ALWAYS_ESCAPED = " #[]\\<>\"{}|^`";

function isHexDigit(character: string | undefined): boolean {
  return character !== undefined && /^[0-9A-Fa-f]$/.test(character);
}

function encodePart(value: string, part: Part, ignoreEscaped: boolean): string {
  let result = "";
  for (let i = 0; i < value.length; i++) {
    const character = value[i] as string;
    const code = value.charCodeAt(i);
    let escape: boolean;
    if (character === "%") {
      escape = !(ignoreEscaped && isHexDigit(value[i + 1]) && isHexDigit(value[i + 2]));
    } else if (code < 0x20 || code === 0x7f || ALWAYS_ESCAPED.includes(character)) {
      escape = true;
    } else if (character === "/") {
      escape = part === "segment" || part === "authority" || (part === "opaquePart" && i === 0);
    } else if (character === "?") {
      escape = part === "segment" || part === "authority";
    } else {
      escape = false;
    }
    result += escape ? `%${code.toString(16).toUpperCase().padStart(2, "0")}` : character;
  }
  return result;
}

/** Removes `.` and empty segments and resolves `..`; the last segment decides a trailing slash. */
function normalizeSegments(segments: readonly string[], preserveRootParents: boolean): string[] {
  const result: string[] = [];
  for (const segment of segments) {
    if (segment === "..") {
      if (result.length > 0 && result[result.length - 1] !== "..") {
        result.pop();
      } else if (preserveRootParents) {
        result.push("..");
      }
    } else if (segment !== "." && segment !== "") {
      result.push(segment);
    }
  }
  const last = segments[segments.length - 1];
  if (last === "" || last === "." || last === "..") {
    result.push("");
  }
  return result;
}

function sameSegments(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((segment, i) => segment === b[i]);
}

function checkSegment(segment: string): void {
  if (/[/?#]/.test(segment)) {
    throw illegalArgument(`invalid segment: ${segment}`);
  }
}

/**
 * An immutable URI: `scheme://authority/device/segments?query#fragment` when hierarchical, or
 * `scheme:opaquePart#fragment`. Every change gives a new URI. Parts are held as written; nothing
 * is escaped or unescaped unless asked for.
 */
export class URI {
  readonly #parts: Parts;
  readonly #text: string;

  private constructor(parts: Parts) {
    this.#parts = parts;
    this.#text = textOf(parts);
  }

  #with(changes: Partial<Parts>): URI {
    return new URI({ ...this.#parts, ...changes });
  }

  /** Parses a URI. With `ignoreEscaped` given, its parts are escaped first; see `encodeSegment`. */
  static createURI(text: string, ignoreEscaped?: boolean): URI {
    const escaping = ignoreEscaped !== undefined;
    const hash = escaping ? text.lastIndexOf("#") : text.indexOf("#");
    const parts = parseParts(hash < 0 ? text : text.slice(0, hash), hash < 0 ? null : text.slice(hash + 1));
    if (!escaping) {
      return new URI(parts);
    }
    const escaped = (value: string | null, part: Part): string | null =>
      value === null ? null : encodePart(value, part, ignoreEscaped);
    return new URI({
      scheme: parts.scheme,
      opaquePart: escaped(parts.opaquePart, "opaquePart"),
      authority: escaped(parts.authority, "authority"),
      device: escaped(parts.device, "segment"),
      absolutePath: parts.absolutePath,
      segments: parts.segments.map((segment) => encodePart(segment, "segment", ignoreEscaped)),
      query: escaped(parts.query, "query"),
      fragment: escaped(parts.fragment, "fragment"),
    });
  }

  /** Builds a hierarchical URI from its parts. Its path starts at the root. */
  static createHierarchicalURI(
    scheme: string | null,
    authority: string | null,
    device: string | null,
    segments: readonly string[] | null,
    query: string | null,
    fragment: string | null,
  ): URI {
    if (isArchiveScheme(scheme?.toLowerCase() ?? null)) {
      throw illegalArgument("an archive URI is created from its text");
    }
    if (authority !== null && /[/?#]/.test(authority)) {
      throw illegalArgument(`invalid authority: ${authority}`);
    }
    if (device !== null && (!device.endsWith(":") || /[/?#]/.test(device))) {
      throw illegalArgument(`invalid device: ${device}`);
    }
    (segments ?? []).forEach(checkSegment);
    if (query !== null && query.includes("#")) {
      throw illegalArgument(`invalid query: ${query}`);
    }
    return new URI({
      scheme: scheme === null ? null : scheme.toLowerCase(),
      opaquePart: null,
      authority,
      device,
      absolutePath: true,
      segments: Object.freeze([...(segments ?? [])]),
      query,
      fragment,
    });
  }

  /** Builds a URI that is not hierarchical, such as `mailto:x@y`. */
  static createGenericURI(scheme: string, opaquePart: string, fragment: string | null): URI {
    if (scheme === null || isArchiveScheme(scheme.toLowerCase())) {
      throw illegalArgument("a generic URI needs a scheme that is not an archive scheme");
    }
    if (opaquePart === "" || opaquePart.startsWith("/") || opaquePart.includes("#")) {
      throw illegalArgument(`invalid opaque part: ${opaquePart}`);
    }
    return new URI({
      scheme: scheme.toLowerCase(),
      opaquePart,
      authority: null,
      device: null,
      absolutePath: false,
      segments: NO_SEGMENTS,
      query: null,
      fragment,
    });
  }

  /**
   * Builds `platform:/resource/...` from a workspace path. `#` and `?` in the path are always
   * escaped; with `encode`, so is everything else a segment cannot hold.
   */
  static createPlatformResourceURI(path: string, encode: boolean): URI {
    const escaped = encode
      ? path
          .split("/")
          .map((segment) => encodePart(segment, "segment", false))
          .join("/")
      : path.replaceAll("#", "%23").replaceAll("?", "%3F");
    return URI.createURI(`platform:/resource${escaped.startsWith("/") ? "" : "/"}${escaped}`);
  }

  /**
   * Escapes what a segment cannot hold. With `ignoreEscaped`, a `%` followed by two hex digits is
   * taken as an escape already made and left alone.
   */
  static encodeSegment(value: string, ignoreEscaped: boolean): string {
    return encodePart(value, "segment", ignoreEscaped);
  }

  static encodeAuthority(value: string, ignoreEscaped: boolean): string {
    return encodePart(value, "authority", ignoreEscaped);
  }

  static encodeQuery(value: string, ignoreEscaped: boolean): string {
    return encodePart(value, "query", ignoreEscaped);
  }

  static encodeFragment(value: string, ignoreEscaped: boolean): string {
    return encodePart(value, "fragment", ignoreEscaped);
  }

  static encodeOpaquePart(value: string, ignoreEscaped: boolean): string {
    return encodePart(value, "opaquePart", ignoreEscaped);
  }

  /** Replaces `%XX` escapes with the characters they stand for, read as UTF-8. */
  static decode(value: string): string {
    return value.replace(/(?:%[0-9A-Fa-f]{2})+/g, (escapes) => {
      const bytes = new Uint8Array(escapes.length / 3);
      for (let i = 0; i < bytes.length; i++) {
        bytes[i] = Number.parseInt(escapes.slice(i * 3 + 1, i * 3 + 3), 16);
      }
      return new TextDecoder().decode(bytes);
    });
  }

  get scheme(): string | null {
    return this.#parts.scheme;
  }

  get opaquePart(): string | null {
    return this.#parts.opaquePart;
  }

  get authority(): string | null {
    return this.#parts.authority;
  }

  /** The authority before its `@`, or null. */
  get userInfo(): string | null {
    const authority = this.#parts.authority;
    const at = authority === null ? -1 : authority.indexOf("@");
    return at < 0 ? null : (authority as string).slice(0, at);
  }

  /** The authority after any user info and up to its first `:`. */
  get host(): string | null {
    const authority = this.#parts.authority;
    if (authority === null) {
      return null;
    }
    const rest = authority.slice(authority.indexOf("@") + 1);
    const colon = rest.indexOf(":");
    return colon < 0 ? rest : rest.slice(0, colon);
  }

  /** The authority after the `:` that ends the host, or null. */
  get port(): string | null {
    const authority = this.#parts.authority;
    if (authority === null) {
      return null;
    }
    const rest = authority.slice(authority.indexOf("@") + 1);
    const colon = rest.indexOf(":");
    return colon < 0 ? null : rest.slice(colon + 1);
  }

  get device(): string | null {
    return this.#parts.device;
  }

  get segments(): readonly string[] {
    return this.#parts.segments;
  }

  get segmentCount(): number {
    return this.#parts.segments.length;
  }

  segment(index: number): string {
    const segments = this.#parts.segments;
    if (!Number.isInteger(index) || index < 0 || index >= segments.length) {
      throw indexOutOfBounds(index, segments.length);
    }
    return segments[index] as string;
  }

  get lastSegment(): string | null {
    const segments = this.#parts.segments;
    return segments.length === 0 ? null : (segments[segments.length - 1] as string);
  }

  /** The segments as one text, or null when the URI has no path. */
  get path(): string | null {
    return this.hasPath() ? (this.#parts.absolutePath ? "/" : "") + this.#parts.segments.join("/") : null;
  }

  /** The authority, device and path as one text, or null when the URI has no path. */
  get devicePath(): string | null {
    if (!this.hasPath()) {
      return null;
    }
    const { scheme, authority, device } = this.#parts;
    let text = authority === null ? "" : isArchiveScheme(scheme) ? authority : `//${authority}`;
    if (device !== null) {
      text += (authority === null ? "" : "/") + device;
    }
    return text + (this.path as string);
  }

  get query(): string | null {
    return this.#parts.query;
  }

  get fragment(): string | null {
    return this.#parts.fragment;
  }

  /** The last segment after its last `.`, or null when it has none. */
  get fileExtension(): string | null {
    const last = this.lastSegment;
    const dot = last === null ? -1 : last.lastIndexOf(".");
    return dot < 0 ? null : (last as string).slice(dot + 1);
  }

  isRelative(): boolean {
    return this.#parts.scheme === null;
  }

  isHierarchical(): boolean {
    return this.#parts.opaquePart === null;
  }

  hasAuthority(): boolean {
    return this.#parts.authority !== null;
  }

  hasOpaquePart(): boolean {
    return this.#parts.opaquePart !== null;
  }

  hasDevice(): boolean {
    return this.#parts.device !== null;
  }

  hasPath(): boolean {
    const parts = this.#parts;
    return parts.opaquePart === null && (parts.absolutePath || (parts.authority === null && parts.device === null));
  }

  hasAbsolutePath(): boolean {
    return this.#parts.absolutePath;
  }

  hasRelativePath(): boolean {
    return this.hasPath() && !this.#parts.absolutePath;
  }

  hasEmptyPath(): boolean {
    return this.hasRelativePath() && this.#parts.segments.length === 0;
  }

  hasQuery(): boolean {
    return this.#parts.query !== null;
  }

  hasFragment(): boolean {
    return this.#parts.fragment !== null;
  }

  hasTrailingPathSeparator(): boolean {
    return this.lastSegment === "";
  }

  /** Whether this refers to the document it is written in: no scheme, no path, no query. */
  isCurrentDocumentReference(): boolean {
    return this.#parts.scheme === null && this.hasEmptyPath() && this.#parts.query === null;
  }

  isEmpty(): boolean {
    return this.isCurrentDocumentReference() && this.#parts.fragment === null;
  }

  isFile(): boolean {
    const parts = this.#parts;
    return (
      (parts.opaquePart === null && parts.scheme === "file") ||
      (parts.scheme === null && parts.authority === null && !parts.absolutePath && parts.query === null)
    );
  }

  isPlatform(): boolean {
    return this.#parts.scheme === "platform" && this.#parts.opaquePart === null && this.#parts.segments.length >= 2;
  }

  isPlatformResource(): boolean {
    return this.isPlatform() && this.#parts.segments[0] === "resource";
  }

  isPlatformPlugin(): boolean {
    return this.isPlatform() && this.#parts.segments[0] === "plugin";
  }

  isArchive(): boolean {
    return isArchiveScheme(this.#parts.scheme);
  }

  /** Whether other URIs can be rewritten from this one by `replacePrefix`. */
  isPrefix(): boolean {
    const parts = this.#parts;
    return (
      parts.opaquePart === null &&
      parts.query === null &&
      parts.fragment === null &&
      (this.hasTrailingPathSeparator() || (parts.absolutePath && parts.segments.length === 0))
    );
  }

  /**
   * Makes this URI absolute against a base, which must be hierarchical and have a scheme. A URI
   * that has a scheme is returned as it is. With `preserveRootParents` false, a `..` that would
   * climb above the root is dropped.
   */
  resolve(base: URI, preserveRootParents = true): URI {
    const from = base.#parts;
    if (from.opaquePart !== null || from.scheme === null) {
      throw illegalArgument(`cannot resolve against ${base.toString()}`);
    }
    const parts = this.#parts;
    if (parts.scheme !== null) {
      return this;
    }
    if (parts.authority !== null) {
      return this.#with({ scheme: from.scheme });
    }
    if (parts.device !== null) {
      return this.#with({ scheme: from.scheme, authority: from.authority });
    }
    if (parts.absolutePath) {
      return this.#with({ scheme: from.scheme, authority: from.authority, device: from.device });
    }
    if (parts.segments.length === 0) {
      if (parts.query === null) {
        return base.#with({ fragment: parts.fragment });
      }
      const segments =
        from.segments.length === 0
          ? from.segments
          : normalizeSegments([...from.segments.slice(0, -1), ""], preserveRootParents);
      return base.#with({ segments, query: parts.query, fragment: parts.fragment });
    }
    return base.#with({
      absolutePath: true,
      segments: normalizeSegments([...from.segments.slice(0, -1), ...parts.segments], preserveRootParents),
      query: parts.query,
      fragment: parts.fragment,
    });
  }

  /**
   * Makes this URI relative to a base where it can; `resolve` against the same base gives it back.
   * With `anyRelPath`, a relative path is always used; with `shorterRelPath`, only when it has
   * fewer segments than the path from the root.
   */
  deresolve(base: URI, preserveRootParents = true, anyRelPath = false, shorterRelPath = true): URI {
    const parts = this.#parts;
    const from = base.#parts;
    if (
      parts.opaquePart !== null ||
      from.opaquePart !== null ||
      parts.scheme === null ||
      from.scheme === null ||
      parts.scheme !== from.scheme
    ) {
      return this;
    }
    if (parts.authority !== from.authority) {
      return this.#with({ scheme: null });
    }
    if (parts.device !== from.device) {
      return this.#with({ scheme: null, authority: null });
    }
    if (!parts.absolutePath) {
      if (from.absolutePath) {
        return this.#with({ scheme: null });
      }
      if (parts.query !== from.query) {
        throw illegalArgument(`cannot make ${this.toString()} relative to ${base.toString()}`);
      }
      return URI.#relative(NO_SEGMENTS, null, parts.fragment);
    }
    if (!from.absolutePath) {
      return URI.#relative(NO_SEGMENTS, parts.query, parts.fragment);
    }
    const absolute = this.#with({ scheme: null, authority: null, device: null });
    if (sameSegments(parts.segments, from.segments) && parts.query === from.query) {
      return anyRelPath || shorterRelPath ? URI.#relative(NO_SEGMENTS, null, parts.fragment) : absolute;
    }
    let directory = from.segments.slice(0, -1);
    if (!preserveRootParents) {
      if (parts.segments[0] === "..") {
        return absolute;
      }
      while (directory[0] === "..") {
        directory = directory.slice(1);
      }
    }
    let shared = 0;
    while (
      shared < directory.length &&
      shared < parts.segments.length - 1 &&
      directory[shared] === parts.segments[shared]
    ) {
      shared++;
    }
    const ups = directory.length - shared;
    let rest = parts.segments.slice(shared);
    if (rest.length === 1 && rest[0] === "") {
      rest = ups > 0 ? [] : parts.query === null ? ["."] : [];
    }
    const segments = [...new Array<string>(ups).fill(".."), ...rest];
    if (anyRelPath || (shorterRelPath && segments.length < parts.segments.length)) {
      return URI.#relative(segments, parts.query, parts.fragment);
    }
    return absolute;
  }

  static #relative(segments: readonly string[], query: string | null, fragment: string | null): URI {
    return new URI({
      scheme: null,
      opaquePart: null,
      authority: null,
      device: null,
      absolutePath: false,
      segments,
      query,
      fragment,
    });
  }

  appendSegment(segment: string): URI {
    return this.appendSegments([segment]);
  }

  /** Adds segments to a hierarchical URI; any other URI is returned as it is. */
  appendSegments(segments: readonly string[]): URI {
    segments.forEach(checkSegment);
    const parts = this.#parts;
    if (parts.opaquePart !== null || segments.length === 0) {
      return this;
    }
    return this.#with({
      absolutePath: parts.absolutePath || parts.authority !== null || parts.device !== null,
      segments: [...parts.segments, ...segments],
    });
  }

  /** Removes up to `count` segments from the end. */
  trimSegments(count: number): URI {
    const parts = this.#parts;
    if (parts.opaquePart !== null || count <= 0 || parts.segments.length === 0) {
      return this;
    }
    return this.#with({ segments: parts.segments.slice(0, Math.max(0, parts.segments.length - count)) });
  }

  /** Adds `.` and a file extension to the last segment, when there is one that is not empty. */
  appendFileExtension(fileExtension: string): URI {
    const last = this.lastSegment;
    if (last === null || last === "") {
      return this;
    }
    return this.#with({ segments: [...this.#parts.segments.slice(0, -1), `${last}.${fileExtension}`] });
  }

  trimFileExtension(): URI {
    const last = this.lastSegment;
    const dot = last === null ? -1 : last.lastIndexOf(".");
    if (dot < 0) {
      return this;
    }
    return this.#with({ segments: [...this.#parts.segments.slice(0, -1), (last as string).slice(0, dot)] });
  }

  /** Sets the fragment; null removes it. */
  appendFragment(fragment: string | null): URI {
    return fragment === this.#parts.fragment ? this : this.#with({ fragment });
  }

  trimFragment(): URI {
    return this.appendFragment(null);
  }

  /** Sets the query of a hierarchical URI; null removes it. Any other URI is returned as it is. */
  appendQuery(query: string | null): URI {
    if (query !== null && query.includes("#")) {
      throw illegalArgument(`invalid query: ${query}`);
    }
    return this.#parts.opaquePart !== null || query === this.#parts.query ? this : this.#with({ query });
  }

  trimQuery(): URI {
    return this.appendQuery(null);
  }

  /**
   * Rewrites a URI that starts with one prefix to start with another, keeping the rest. Gives
   * null when this URI does not start with the old prefix. Both prefixes must answer `isPrefix`.
   */
  replacePrefix(oldPrefix: URI, newPrefix: URI): URI | null {
    if (!oldPrefix.isPrefix() || !newPrefix.isPrefix()) {
      throw illegalArgument("a prefix is hierarchical, ends in a slash, and has no query or fragment");
    }
    const parts = this.#parts;
    const before = oldPrefix.#parts;
    const after = newPrefix.#parts;
    const trimmed = (segments: readonly string[]): readonly string[] =>
      segments[segments.length - 1] === "" ? segments.slice(0, -1) : segments;
    const start = trimmed(before.segments);
    if (
      parts.opaquePart !== null ||
      parts.scheme !== before.scheme ||
      parts.authority !== before.authority ||
      parts.device !== before.device ||
      parts.absolutePath !== before.absolutePath ||
      parts.segments.length < start.length ||
      !start.every((segment, i) => segment === parts.segments[i])
    ) {
      return null;
    }
    return newPrefix.#with({
      segments: [...trimmed(after.segments), ...parts.segments.slice(start.length)],
      query: parts.query,
      fragment: parts.fragment,
    });
  }

  /** The workspace path of a `platform:` URI, such as `/project/file`, or null for other URIs. */
  toPlatformString(decode: boolean): string | null {
    if (!this.isPlatform()) {
      return null;
    }
    const path = `/${this.#parts.segments.slice(1).join("/")}`;
    return decode ? URI.decode(path) : path;
  }

  equals(other: unknown): boolean {
    return other instanceof URI && other.#text === this.#text;
  }

  toString(): string {
    return this.#text;
  }
}

/** Splits `resource#fragment` into its two parts; the fragment is empty when there is none. */
export function splitFragment(uri: string): [resource: string, fragment: string] {
  const hash = uri.indexOf("#");
  return hash < 0 ? [uri, ""] : [uri.slice(0, hash), uri.slice(hash + 1)];
}

/**
 * Makes a reference absolute against a base URI. Neither has a fragment. A reference with a
 * scheme is returned as it is, and so is any reference when the base has no scheme or is not
 * hierarchical; an empty reference is the base itself.
 */
export function resolveURI(reference: string, base: string): string {
  const from = URI.createURI(base);
  if (from.isRelative() || !from.isHierarchical()) {
    return reference;
  }
  return URI.createURI(reference).resolve(from).toString();
}

/**
 * Makes a URI relative to a base URI when both have the same scheme, authority and device and a
 * path that starts at the root; otherwise returns it unchanged. Neither has a fragment.
 */
export function relativizeURI(uri: string, base: string): string {
  const to = URI.createURI(uri);
  const from = URI.createURI(base);
  if (
    to.authority !== from.authority ||
    to.device !== from.device ||
    !to.hasAbsolutePath() ||
    !from.hasAbsolutePath()
  ) {
    return uri;
  }
  return to.deresolve(from, true, true, false).toString();
}
