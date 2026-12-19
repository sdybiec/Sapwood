/**
 * An in-memory stand-in for the parts of the Origin Private File System's directory and file
 * handles that the handler uses, with the browser's error names. Tests only.
 */
export class FakeDirectory {
  readonly kind = "directory";
  readonly #entries = new Map<string, FakeDirectory | FakeFile>();

  getDirectoryHandle(name: string, options: { create?: boolean } = {}): Promise<FakeDirectory> {
    const entry = this.#entries.get(name);
    if (entry instanceof FakeDirectory) {
      return Promise.resolve(entry);
    }
    if (entry !== undefined) {
      return Promise.reject(new DOMException(`${name} is a file`, "TypeMismatchError"));
    }
    if (options.create !== true) {
      return Promise.reject(new DOMException(`${name} not found`, "NotFoundError"));
    }
    const directory = new FakeDirectory();
    this.#entries.set(name, directory);
    return Promise.resolve(directory);
  }

  getFileHandle(name: string, options: { create?: boolean } = {}): Promise<FakeFile> {
    const entry = this.#entries.get(name);
    if (entry instanceof FakeFile) {
      return Promise.resolve(entry);
    }
    if (entry !== undefined) {
      return Promise.reject(new DOMException(`${name} is a directory`, "TypeMismatchError"));
    }
    if (options.create !== true) {
      return Promise.reject(new DOMException(`${name} not found`, "NotFoundError"));
    }
    const file = new FakeFile();
    this.#entries.set(name, file);
    return Promise.resolve(file);
  }

  removeEntry(name: string): Promise<void> {
    return this.#entries.delete(name)
      ? Promise.resolve()
      : Promise.reject(new DOMException(`${name} not found`, "NotFoundError"));
  }

  /** The directory's entries, as the browser's async iterator gives them. */
  async *entries(): AsyncIterableIterator<[string, FakeDirectory | FakeFile]> {
    yield* this.#entries;
  }

  /** Every file's path, for checking what was made. */
  list(prefix = ""): string[] {
    return [...this.#entries].flatMap(([name, entry]) =>
      entry instanceof FakeDirectory ? entry.list(`${prefix}${name}/`) : [`${prefix}${name}`],
    );
  }
}

export class FakeFile {
  readonly kind = "file";
  #contents = new Uint8Array();

  getFile(): Promise<{ arrayBuffer(): Promise<ArrayBuffer> }> {
    const copy = this.#contents.slice();
    return Promise.resolve({ arrayBuffer: () => Promise.resolve(copy.buffer) });
  }

  /** Like the browser's, a writable stream's contents replace the file's only when it closes. */
  createWritable(): Promise<{ write(data: Uint8Array): Promise<void>; close(): Promise<void>; abort(): Promise<void> }> {
    const chunks: Uint8Array[] = [];
    return Promise.resolve({
      write: (data: Uint8Array) => {
        chunks.push(data.slice());
        return Promise.resolve();
      },
      close: () => {
        const total = new Uint8Array(chunks.reduce((sum, chunk) => sum + chunk.length, 0));
        let offset = 0;
        for (const chunk of chunks) {
          total.set(chunk, offset);
          offset += chunk.length;
        }
        this.#contents = total;
        return Promise.resolve();
      },
      abort: () => Promise.resolve(),
    });
  }
}
