import { SapwoodError } from "./errors.js";

/** A metamodel version, `major.minor.patch`. */
export interface Version {
  readonly major: number;
  readonly minor: number;
  readonly patch: number;
}

/** A namespace URI split into its family, the package's URI without the version, and its version. */
export interface VersionedNsURI {
  readonly family: string;
  readonly version: Version;
}

const VERSION = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;

/** Parses `major.minor.patch`; anything else gives null. */
export function parseVersion(text: string): Version | null {
  const match = VERSION.exec(text);
  return match === null ? null : { major: Number(match[1]), minor: Number(match[2]), patch: Number(match[3]) };
}

/** Negative, zero or positive as `a` is older than, the same as or newer than `b`, segment by segment. */
export function compareVersions(a: Version, b: Version): number {
  return a.major - b.major || a.minor - b.minor || a.patch - b.patch;
}

export function formatVersion(version: Version): string {
  return `${version.major}.${version.minor}.${version.patch}`;
}

/**
 * Splits a namespace URI of the form `http://host/…/packageId/version`, Cambium's identity rule,
 * into its family and version. A namespace URI whose last path segment is not a version, such
 * as Ecore's, has no version and gives null.
 */
export function versionOf(nsURI: string): VersionedNsURI | null {
  const end = nsURI.search(/[?#]/);
  const path = end < 0 ? nsURI : nsURI.slice(0, end);
  const slash = path.lastIndexOf("/");
  if (slash <= 0 || end >= 0) {
    return null;
  }
  const version = parseVersion(path.slice(slash + 1));
  return version === null ? null : { family: path.slice(0, slash), version };
}

/**
 * A document is at a version of a metamodel the application does not work with: older than the
 * version it requires, or newer than the newest it allows or knows. Thrown by `Resource.load`
 * before anything is read.
 */
export class VersionMismatch extends SapwoodError {
  /** The namespace URI of the document's root. */
  readonly found: string;
  /**
   * The namespace URI of the version the document was checked against: the version required
   * for an older document, the newest allowed or registered for a newer one.
   */
  readonly required: string;
  /** Whether the document is older or newer than `required`. */
  readonly direction: "older" | "newer";

  constructor(found: string, required: string, direction: "older" | "newer" = "older") {
    super(
      "VersionMismatch",
      direction === "older"
        ? `the document is at '${found}', older than the required '${required}'`
        : `the document is at '${found}', newer than '${required}', the newest this application works with`,
    );
    this.found = found;
    this.required = required;
    this.direction = direction;
  }
}
