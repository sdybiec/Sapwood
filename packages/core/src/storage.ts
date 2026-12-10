import { illegalArgument } from "./errors.js";
import type { Resource } from "./resource.js";
import { splitFragment } from "./uri.js";

/**
 * Storage and formats for resources. A {@link URIHandler} reads and writes the bytes behind a
 * URI; a {@link ResourceFormat} turns those bytes into a resource's contents and back. All input
 * and output is asynchronous. See docs/decisions/0007.
 */

/** Reads and writes the contents stored under URIs. URIs are passed without a fragment. */
export interface URIHandler {
  /** Whether this handler serves the URI, usually decided by its scheme. */
  canHandle(uri: string): boolean;
  /** The stored bytes. Rejects when nothing is stored under the URI. */
  read(uri: string): Promise<Uint8Array>;
  write(uri: string, contents: Uint8Array): Promise<void>;
  exists(uri: string): Promise<boolean>;
  /** Removes what is stored under the URI; does nothing when there is nothing. */
  delete(uri: string): Promise<void>;
}

/** Keeps contents in memory, for tests and for documents that are never stored elsewhere. */
export class MemoryURIHandler implements URIHandler {
  readonly #prefix: string;
  readonly #files = new Map<string, Uint8Array>();

  /** Serves every URI of one scheme; `mem` unless another is given. */
  constructor(scheme = "mem") {
    this.#prefix = `${scheme}:`;
  }

  canHandle(uri: string): boolean {
    return uri.startsWith(this.#prefix);
  }

  read(uri: string): Promise<Uint8Array> {
    const contents = this.#files.get(uri);
    return contents === undefined
      ? Promise.reject(illegalArgument(`nothing is stored under '${uri}'`))
      : Promise.resolve(contents.slice());
  }

  write(uri: string, contents: Uint8Array): Promise<void> {
    this.#files.set(uri, contents.slice());
    return Promise.resolve();
  }

  exists(uri: string): Promise<boolean> {
    return Promise.resolve(this.#files.has(uri));
  }

  delete(uri: string): Promise<void> {
    this.#files.delete(uri);
    return Promise.resolve();
  }
}

/** A resource set's storage: the handlers it tries, in order, for each URI. */
export class URIConverter {
  readonly handlers: URIHandler[] = [];

  /** The first handler that serves the URI, or null. */
  getURIHandler(uri: string): URIHandler | null {
    const [resourceURI] = splitFragment(uri);
    return this.handlers.find((handler) => handler.canHandle(resourceURI)) ?? null;
  }
}

/** Turns stored bytes into a resource's contents and back. Does no input or output. */
export interface ResourceFormat {
  /** Fills the resource from stored bytes. Called for a resource that is not loaded. */
  read(resource: Resource, contents: Uint8Array): void;
  write(resource: Resource): Uint8Array;
}

/**
 * Maps file extensions to formats; `*` is the format for every other URI. A registry can
 * delegate to a parent, as a resource set's registry falls back to {@link defaultResourceFormats}.
 */
export class ResourceFormatRegistry {
  readonly #byExtension = new Map<string, ResourceFormat>();
  readonly #parent: ResourceFormatRegistry | null;

  constructor(parent: ResourceFormatRegistry | null = null) {
    this.#parent = parent;
  }

  /** Registers a format for an extension without its dot, such as `json`, or for `*`. */
  register(extension: string, format: ResourceFormat): void {
    this.#byExtension.set(extension.toLowerCase(), format);
  }

  /** The format for a URI: by the extension of its last path segment, else the `*` format. */
  getFormat(uri: string): ResourceFormat | null {
    const [path] = splitFragment(uri);
    const name = (path.split("?")[0] as string).split("/").pop() as string;
    const dot = name.lastIndexOf(".");
    const extension = dot < 0 ? null : name.slice(dot + 1).toLowerCase();
    return this.#lookup(extension) ?? this.#lookup("*");
  }

  #lookup(extension: string | null): ResourceFormat | null {
    if (extension === null) {
      return null;
    }
    return this.#byExtension.get(extension) ?? (this.#parent === null ? null : this.#parent.#lookup(extension));
  }
}

/** The formats every resource set starts with. Holds emfjson for `json`. */
export const defaultResourceFormats = new ResourceFormatRegistry();
