import { illegalArgument } from "./errors.js";
import type { Resource } from "./resource.js";
import { URI } from "./uri.js";

/**
 * Storage and formats for resources. A {@link URIHandler} reads and writes the bytes behind a
 * URI; a {@link ResourceFormat} turns those bytes into a resource's contents and back. All input
 * and output is asynchronous. See docs/decisions/0007.
 */

/** Reads and writes the contents stored under URIs. URIs are passed without a fragment. */
export interface URIHandler {
  /** Whether this handler serves the URI, usually decided by its scheme. */
  canHandle(uri: URI): boolean;
  /** The stored bytes and their content type. Rejects when nothing is stored under the URI. */
  read(uri: URI): Promise<StoredContents>;
  /** Stores the bytes, with their content type when the format has one. */
  write(uri: URI, contents: Uint8Array, contentType?: string | null): Promise<void>;
  exists(uri: URI): Promise<boolean>;
  /** Removes what is stored under the URI; does nothing when there is nothing. */
  delete(uri: URI): Promise<void>;
}

/** What a handler holds under a URI. */
export interface StoredContents {
  readonly contents: Uint8Array;
  /**
   * The media type the storage reports, such as `application/json`, with or without parameters;
   * null or absent when it reports none.
   */
  readonly contentType?: string | null;
}

/** Keeps contents in memory, for tests and for documents that are never stored elsewhere. */
export class MemoryURIHandler implements URIHandler {
  readonly #scheme: string;
  readonly #files = new Map<string, { contents: Uint8Array; contentType: string | null }>();

  /** Serves every URI of one scheme; `mem` unless another is given. */
  constructor(scheme = "mem") {
    this.#scheme = scheme.toLowerCase();
  }

  // The methods also take a URI's text, for convenience.
  canHandle(uri: URI | string): boolean {
    return asURI(uri).scheme === this.#scheme;
  }

  read(uri: URI | string): Promise<StoredContents> {
    const stored = this.#files.get(uri.toString());
    return stored === undefined
      ? Promise.reject(illegalArgument(`nothing is stored under '${uri}'`))
      : Promise.resolve({ contents: stored.contents.slice(), contentType: stored.contentType });
  }

  write(uri: URI | string, contents: Uint8Array, contentType: string | null = null): Promise<void> {
    this.#files.set(uri.toString(), { contents: contents.slice(), contentType });
    return Promise.resolve();
  }

  exists(uri: URI | string): Promise<boolean> {
    return Promise.resolve(this.#files.has(uri.toString()));
  }

  delete(uri: URI | string): Promise<void> {
    this.#files.delete(uri.toString());
    return Promise.resolve();
  }
}

/** A resource set's storage: the handlers it tries, in order, for each URI. */
export class URIConverter {
  readonly handlers: URIHandler[] = [];

  /** The first handler that serves the URI, or null. */
  getURIHandler(uri: URI | string): URIHandler | null {
    const resourceURI = asURI(uri).trimFragment();
    return this.handlers.find((handler) => handler.canHandle(resourceURI)) ?? null;
  }
}

/** Turns stored bytes into a resource's contents and back. Does no input or output. */
export interface ResourceFormat {
  /** Fills the resource from stored bytes. Called for a resource that is not loaded. */
  read(resource: Resource, contents: Uint8Array): void;
  write(resource: Resource): Uint8Array;
  /** The content type of what `write` produces, passed to the handler; absent when it has none. */
  readonly contentType?: string;
  /**
   * The namespace URI of the document's first root, read from as little of it as it takes, so
   * that `Resource.load` can check its version before reading the rest. Null when it cannot
   * tell; a format without this method is not checked.
   */
  rootNsURI?(contents: Uint8Array): string | null;
}

/**
 * Maps content types and file extensions to formats. A content type wins over an extension, and
 * `*` is the format for everything else. A registry can delegate to a parent, as a resource
 * set's registry falls back to {@link defaultResourceFormats}.
 */
export class ResourceFormatRegistry {
  readonly #byExtension = new Map<string, ResourceFormat>();
  readonly #byContentType = new Map<string, ResourceFormat>();
  readonly #parent: ResourceFormatRegistry | null;

  constructor(parent: ResourceFormatRegistry | null = null) {
    this.#parent = parent;
  }

  /** Registers a format for an extension without its dot, such as `json`, or for `*`. */
  register(extension: string, format: ResourceFormat): void {
    this.#byExtension.set(extension.toLowerCase(), format);
  }

  /**
   * Registers a format for a content type, such as `application/json`. Parameters and letter
   * case are ignored, here and in lookups.
   */
  registerContentType(contentType: string, format: ResourceFormat): void {
    this.#byContentType.set(mediaType(contentType), format);
  }

  /**
   * The format for stored contents: by content type when one is given and registered, else by
   * the extension of the URI's last path segment, else the `*` format.
   */
  getFormat(uri: URI | string, contentType: string | null = null): ResourceFormat | null {
    const byType = contentType === null ? null : this.#lookupContentType(mediaType(contentType));
    if (byType !== null) {
      return byType;
    }
    const extension = asURI(uri).fileExtension?.toLowerCase() ?? null;
    return this.#lookup(extension) ?? this.#lookup("*");
  }

  #lookupContentType(type: string): ResourceFormat | null {
    return this.#byContentType.get(type) ?? (this.#parent === null ? null : this.#parent.#lookupContentType(type));
  }

  #lookup(extension: string | null): ResourceFormat | null {
    if (extension === null) {
      return null;
    }
    return this.#byExtension.get(extension) ?? (this.#parent === null ? null : this.#parent.#lookup(extension));
  }
}

/** A content type without its parameters, in lower case: `Text/X; charset=utf-8` is `text/x`. */
function mediaType(contentType: string): string {
  return (contentType.split(";")[0] as string).trim().toLowerCase();
}

/** The formats every resource set starts with. Holds emfjson for `application/json` and `json`. */
export const defaultResourceFormats = new ResourceFormatRegistry();

function asURI(uri: URI | string): URI {
  return typeof uri === "string" ? URI.createURI(uri) : uri;
}
