import { URI, type StoredContents, type URIHandler } from "@emf-sapwood/core";

/** Options for {@link OPFSURIHandler}. */
export interface OPFSURIHandlerOptions {
  /** The scheme served; `opfs` unless another is given. */
  readonly scheme?: string;
  /**
   * The directory paths are resolved in; the origin's private file system root
   * (`navigator.storage.getDirectory()`) unless another is given.
   */
  readonly root?: () => Promise<FileSystemDirectoryHandle>;
}

/**
 * Stores contents as files in the browser's Origin Private File System. A URI's path names the
 * file: `opfs:/projects/a/library.xmi` is the file `library.xmi` in the directory `a` of the
 * directory `projects`, and writing creates the directories. The file system keeps no content
 * type, so `read` reports none and the format is found by the file's extension. See
 * docs/decisions/0050.
 */
export class OPFSURIHandler implements URIHandler {
  readonly #scheme: string;
  readonly #root: () => Promise<FileSystemDirectoryHandle>;

  constructor(options: OPFSURIHandlerOptions = {}) {
    this.#scheme = (options.scheme ?? "opfs").toLowerCase();
    this.#root = options.root ?? defaultRoot;
  }

  canHandle(uri: URI): boolean {
    return uri.scheme?.toLowerCase() === this.#scheme;
  }

  async read(uri: URI): Promise<StoredContents> {
    const file = await this.#file(uri, false);
    if (file === null) {
      throw new Error(`nothing is stored under '${uri.trimFragment()}'`);
    }
    return { contents: new Uint8Array(await (await file.getFile()).arrayBuffer()), contentType: null };
  }

  async write(uri: URI, contents: Uint8Array): Promise<void> {
    const file = (await this.#file(uri, true)) as FileSystemFileHandle;
    const writable = await file.createWritable();
    try {
      await writable.write(new Uint8Array(contents));
    } catch (error) {
      await writable.abort();
      throw error;
    }
    await writable.close();
  }

  async exists(uri: URI): Promise<boolean> {
    return (await this.#file(uri, false)) !== null;
  }

  async delete(uri: URI): Promise<void> {
    const { directories, name } = path(uri);
    const directory = await this.#directory(directories, false);
    if (directory === null) {
      return;
    }
    try {
      await directory.removeEntry(name);
    } catch (error) {
      if (!isNotFound(error)) {
        throw error;
      }
    }
  }

  /** The files in the directory a URI's path names, sorted; none when the directory does not exist. */
  async list(folder: URI): Promise<URI[]> {
    const directory = await this.#directory(directoryPath(folder), false);
    if (directory === null) {
      return [];
    }
    const names: string[] = [];
    for await (const [name, entry] of (directory as unknown as Listable).entries()) {
      if (entry.kind === "file") {
        names.push(name);
      }
    }
    const prefix = folderPrefix(folder);
    return names.sort().map((name) => URI.createURI(prefix + URI.encodeSegment(name, false)));
  }

  /** The file's handle; null when it or a directory on its path does not exist and `create` is false. */
  async #file(uri: URI, create: boolean): Promise<FileSystemFileHandle | null> {
    const { directories, name } = path(uri);
    const directory = await this.#directory(directories, create);
    if (directory === null) {
      return null;
    }
    try {
      return await directory.getFileHandle(name, { create });
    } catch (error) {
      if (!create && isNotFound(error)) {
        return null;
      }
      throw error;
    }
  }

  async #directory(names: readonly string[], create: boolean): Promise<FileSystemDirectoryHandle | null> {
    let directory = await this.#root();
    for (const name of names) {
      try {
        directory = await directory.getDirectoryHandle(name, { create });
      } catch (error) {
        if (!create && isNotFound(error)) {
          return null;
        }
        throw error;
      }
    }
    return directory;
  }
}

function defaultRoot(): Promise<FileSystemDirectoryHandle> {
  const storage = globalThis.navigator?.storage;
  if (storage?.getDirectory === undefined) {
    return Promise.reject(new Error("the Origin Private File System is not available here"));
  }
  return storage.getDirectory();
}

/** The directories and file name a URI's path names, decoded; rejects a path that names no file. */
function path(uri: URI): { directories: string[]; name: string } {
  if (!uri.isHierarchical() || !uri.hasAbsolutePath() || (uri.authority ?? "") !== "" || uri.device !== null) {
    throw new Error(`'${uri.trimFragment()}' does not name a file: use an absolute path, such as opfs:/library.xmi`);
  }
  const names = uri.segments.map((segment) => URI.decode(segment));
  const name = names.pop();
  if (name === undefined || name === "" || names.some((segment) => segment === "") || [...names, name].some(isDot)) {
    throw new Error(`'${uri.trimFragment()}' does not name a file: use an absolute path, such as opfs:/library.xmi`);
  }
  return { directories: names, name };
}

/** The directories a folder URI's path names, decoded, with or without its closing `/`. */
function directoryPath(uri: URI): string[] {
  if (!uri.isHierarchical() || !uri.hasAbsolutePath() || (uri.authority ?? "") !== "" || uri.device !== null) {
    throw new Error(`'${uri.trimFragment()}' does not name a folder: use an absolute path, such as opfs:/projects/`);
  }
  const names = uri.segments.map((segment) => URI.decode(segment));
  if (names.at(-1) === "") {
    names.pop();
  }
  if (names.some((segment) => segment === "" || isDot(segment))) {
    throw new Error(`'${uri.trimFragment()}' does not name a folder: use an absolute path, such as opfs:/projects/`);
  }
  return names;
}

/** A folder URI's text, without its fragment, ending in `/`. */
function folderPrefix(folder: URI): string {
  const text = folder.trimFragment().toString();
  return text.endsWith("/") ? text : `${text}/`;
}

/** The part of a directory handle `list` uses; not in every version of TypeScript's DOM types. */
interface Listable {
  entries(): AsyncIterable<[string, { readonly kind: "file" | "directory" }]>;
}

function isDot(segment: string): boolean {
  return segment === "." || segment === "..";
}

/** A `NotFoundError`, or a `TypeMismatchError` for a file where a directory is expected or the reverse. */
function isNotFound(error: unknown): boolean {
  const name = (error as { name?: unknown } | null)?.name;
  return name === "NotFoundError" || name === "TypeMismatchError";
}
