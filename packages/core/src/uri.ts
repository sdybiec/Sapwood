/**
 * URI helpers for resources and references. Internal until the `URI` class arrives; see
 * docs/roadmap/phase-1.md. The behavior follows what the conformance suite records Java EMF
 * writing and reading for references between resources.
 */

interface Parts {
  /** Scheme with its colon, such as `mem:`, or the empty string. */
  scheme: string;
  /** Authority with its two slashes, such as `//host`, or the empty string. */
  authority: string;
  path: string;
}

/** Splits `resource#fragment` into its two parts; the fragment is empty when there is none. */
export function splitFragment(uri: string): [resource: string, fragment: string] {
  const hash = uri.indexOf("#");
  return hash < 0 ? [uri, ""] : [uri.slice(0, hash), uri.slice(hash + 1)];
}

function parse(uri: string): Parts {
  const match = /^([A-Za-z][A-Za-z0-9+.-]*:)?(\/\/[^/]*)?(.*)$/s.exec(uri) as RegExpExecArray;
  return { scheme: match[1] ?? "", authority: match[2] ?? "", path: match[3] ?? "" };
}

/** Removes `.` and `..` segments; a `..` with nothing left to remove is dropped. */
function normalize(segments: string[]): string[] {
  const result: string[] = [];
  for (const segment of segments) {
    if (segment === "..") {
      result.pop();
    } else if (segment !== ".") {
      result.push(segment);
    }
  }
  return result;
}

/**
 * Makes a reference absolute against a base URI. Neither has a fragment. A reference with a
 * scheme is returned as it is; an empty reference is the base itself.
 */
export function resolveURI(reference: string, base: string): string {
  if (reference === "") {
    return base;
  }
  const ref = parse(reference);
  if (ref.scheme !== "") {
    return reference;
  }
  const from = parse(base);
  if (ref.authority !== "") {
    return from.scheme + reference;
  }
  if (ref.path.startsWith("/")) {
    return from.scheme + from.authority + ref.path;
  }
  const directory = from.path.split("/").slice(0, -1);
  const absolute = from.path.startsWith("/");
  const segments = normalize([...(absolute ? directory.slice(1) : directory), ...ref.path.split("/")]);
  return from.scheme + from.authority + (absolute ? "/" : "") + segments.join("/");
}

/**
 * Makes a URI relative to a base URI when both have the same scheme and authority and a path that
 * starts at the root; otherwise returns it unchanged. Neither has a fragment.
 */
export function relativizeURI(uri: string, base: string): string {
  const to = parse(uri);
  const from = parse(base);
  if (
    to.scheme !== from.scheme ||
    to.authority !== from.authority ||
    !to.path.startsWith("/") ||
    !from.path.startsWith("/")
  ) {
    return uri;
  }
  const target = to.path.split("/").slice(1);
  const directory = from.path.split("/").slice(1, -1);
  let shared = 0;
  while (shared < directory.length && shared < target.length - 1 && directory[shared] === target[shared]) {
    shared++;
  }
  return [...directory.slice(shared).map(() => ".."), ...target.slice(shared)].join("/");
}
