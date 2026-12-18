import { URI, type StoredContents, type URIHandler } from "@emf-sapwood/core";

/**
 * The file types a picker offers: a description and, for each media type, its extensions with
 * their dots, as `{ description: "Library", accept: { "application/xmi": [".xmi"] } }`.
 */
export interface LocalFileType {
  readonly description?: string;
  readonly accept: Readonly<Record<string, readonly string[]>>;
}

/** Options for {@link LocalFileHandler.open}. */
export interface LocalFileOpenOptions {
  /** The file types offered; any file when none are given. */
  readonly types?: readonly LocalFileType[];
}

/** Options for {@link LocalFileHandler.saveAs}. */
export interface LocalFileSaveOptions {
  /** The name the picker suggests, and the downloaded file's name where there is no picker. */
  readonly suggestedName: string;
  readonly types?: readonly LocalFileType[];
}

/**
 * The parts of a File System Access file handle the handler uses: the browser's
 * `FileSystemFileHandle`, or one from drag and drop or a launch queue.
 */
export interface LocalFileHandle {
  readonly kind: "file";
  readonly name: string;
  getFile(): Promise<Blob>;
  createWritable(): Promise<{
    write(data: Uint8Array): Promise<void>;
    close(): Promise<void>;
    abort(): Promise<void>;
  }>;
  queryPermission?(descriptor: { mode: "read" | "readwrite" }): Promise<PermissionState>;
  requestPermission?(descriptor: { mode: "read" | "readwrite" }): Promise<PermissionState>;
}

/**
 * What the handler needs from the browser. Each defaults to the browser's own; a test or an app
 * with its own file dialogs gives others.
 */
export interface LocalFilePlatform {
  /** `window.showOpenFilePicker`; absent where the browser has no File System Access. */
  readonly showOpenFilePicker?: (options: {
    multiple?: boolean;
    types?: LocalFileType[];
    excludeAcceptAllOption?: boolean;
  }) => Promise<LocalFileHandle[]>;
  /** `window.showSaveFilePicker`; absent where the browser has no File System Access. */
  readonly showSaveFilePicker?: (options: {
    suggestedName?: string;
    types?: LocalFileType[];
    excludeAcceptAllOption?: boolean;
  }) => Promise<LocalFileHandle>;
  /** Lets the user choose a file to upload, where there is no open picker; null when they cancel. */
  readonly upload: (accept: string) => Promise<File | null>;
  /** Offers bytes to the user as a downloaded file, where there is no save picker. */
  readonly download: (name: string, contents: Uint8Array, contentType: string | null) => void;
}

/** Options for {@link LocalFileHandler}. */
export interface LocalFileHandlerOptions {
  /** The scheme served; `local` unless another is given. */
  readonly scheme?: string;
  readonly platform?: Partial<LocalFilePlatform>;
}

type Entry =
  | { readonly kind: "handle"; readonly handle: LocalFileHandle }
  | { readonly kind: "upload"; readonly file: File }
  | { readonly kind: "download"; readonly name: string; written: boolean };

/**
 * Files the user opens or saves on their own computer, with the File System Access API where the
 * browser has it, and upload and download elsewhere (spec, Local persistence). Each file the
 * user picks gets a URI such as `local:/1/library.xmi`, ending in the file's own name so its
 * format can be found by its extension; resources load and save it through the resource set as
 * any other. A file from a picker is written back in place. An uploaded file, or a file chosen
 * where there is no save picker, is saved by downloading it. `delete` forgets a file and never
 * removes it from the user's disk. See docs/decisions/0057.
 */
export class LocalFileHandler implements URIHandler {
  readonly #scheme: string;
  readonly #platform: LocalFilePlatform;
  readonly #entries = new Map<string, Entry>();
  #next = 1;

  constructor(options: LocalFileHandlerOptions = {}) {
    this.#scheme = (options.scheme ?? "local").toLowerCase();
    this.#platform = { ...browserPlatform(), ...options.platform };
  }

  /** Whether the browser can write files back in place; download is used where it cannot. */
  get canSaveInPlace(): boolean {
    return this.#platform.showSaveFilePicker !== undefined;
  }

  /**
   * Asks the user for a file to open, with the open picker where there is one and a file upload
   * elsewhere; call it from a user gesture, such as a click. Its URI, or null when the user
   * cancels.
   */
  async open(options: LocalFileOpenOptions = {}): Promise<URI | null> {
    const { showOpenFilePicker } = this.#platform;
    if (showOpenFilePicker !== undefined) {
      let handles: LocalFileHandle[];
      try {
        handles = await showOpenFilePicker(pickerTypes({ multiple: false }, options.types));
      } catch (error) {
        if (isAbort(error)) {
          return null;
        }
        throw error;
      }
      const handle = handles[0];
      return handle === undefined ? null : this.add(handle);
    }
    const file = await this.#platform.upload(acceptAttribute(options.types));
    return file === null ? null : this.add(file);
  }

  /**
   * Asks the user where to save a file, with the save picker where there is one; elsewhere the
   * file is downloaded under the suggested name when it is saved. Call it from a user gesture.
   * Its URI, or null when the user cancels.
   */
  async saveAs(options: LocalFileSaveOptions): Promise<URI | null> {
    const { showSaveFilePicker } = this.#platform;
    if (showSaveFilePicker !== undefined) {
      try {
        return this.add(await showSaveFilePicker(pickerTypes({ suggestedName: options.suggestedName }, options.types)));
      } catch (error) {
        if (isAbort(error)) {
          return null;
        }
        throw error;
      }
    }
    return this.#register(options.suggestedName, { kind: "download", name: options.suggestedName, written: false });
  }

  /**
   * A URI for a file handle or file the app has from elsewhere: drag and drop, a launch queue,
   * or a handle it kept in IndexedDB from an earlier visit. A handle is written back in place;
   * a file, which cannot be, is downloaded when saved.
   */
  add(file: LocalFileHandle | File): URI {
    return isHandle(file)
      ? this.#register(file.name, { kind: "handle", handle: file })
      : this.#register(file.name, { kind: "upload", file });
  }

  /** The file handle behind a URI, for an app that keeps it to reopen the file later; else null. */
  handle(uri: URI): LocalFileHandle | null {
    const entry = this.#entries.get(key(uri));
    return entry?.kind === "handle" ? entry.handle : null;
  }

  canHandle(uri: URI): boolean {
    return uri.scheme?.toLowerCase() === this.#scheme;
  }

  async read(uri: URI): Promise<StoredContents> {
    const entry = this.#entry(uri);
    switch (entry.kind) {
      case "handle": {
        await permit(entry.handle, "read");
        const file = await entry.handle.getFile();
        return { contents: new Uint8Array(await file.arrayBuffer()), contentType: mediaType(file) };
      }
      case "upload":
        return { contents: new Uint8Array(await entry.file.arrayBuffer()), contentType: mediaType(entry.file) };
      case "download":
        throw new Error(`nothing is stored under '${uri.trimFragment()}'`);
    }
  }

  async write(uri: URI, contents: Uint8Array, contentType: string | null = null): Promise<void> {
    const entry = this.#entry(uri);
    switch (entry.kind) {
      case "handle": {
        await permit(entry.handle, "readwrite");
        const writable = await entry.handle.createWritable();
        try {
          await writable.write(new Uint8Array(contents));
        } catch (error) {
          await writable.abort();
          throw error;
        }
        await writable.close();
        return;
      }
      case "upload":
        this.#platform.download(entry.file.name, contents, contentType);
        return;
      case "download":
        this.#platform.download(entry.name, contents, contentType);
        entry.written = true;
        return;
    }
  }

  exists(uri: URI): Promise<boolean> {
    const entry = this.#entries.get(key(uri));
    return Promise.resolve(entry !== undefined && (entry.kind !== "download" || entry.written));
  }

  /** Forgets the file; the file on the user's disk is left as it is. */
  delete(uri: URI): Promise<void> {
    this.#entries.delete(key(uri));
    return Promise.resolve();
  }

  #register(name: string, entry: Entry): URI {
    if (name === "" || name === "." || name === "..") {
      throw new Error(`'${name}' is not a file name`);
    }
    const uri = URI.createURI(`${this.#scheme}:/${this.#next++}/${URI.encodeSegment(name, false)}`);
    this.#entries.set(key(uri), entry);
    return uri;
  }

  #entry(uri: URI): Entry {
    const entry = this.#entries.get(key(uri));
    if (entry === undefined) {
      throw new Error(`'${uri.trimFragment()}' names no file the user has opened or chosen to save`);
    }
    return entry;
  }
}

function key(uri: URI): string {
  return uri.trimFragment().toString();
}

function isHandle(file: LocalFileHandle | File): file is LocalFileHandle {
  return (file as { kind?: unknown }).kind === "file" && typeof (file as { getFile?: unknown }).getFile === "function";
}

function isAbort(error: unknown): boolean {
  return (error as { name?: unknown } | null)?.name === "AbortError";
}

/** Asks for permission where the browser has not yet given it; rejects when the user refuses. */
async function permit(handle: LocalFileHandle, mode: "read" | "readwrite"): Promise<void> {
  if (handle.queryPermission === undefined || (await handle.queryPermission({ mode })) === "granted") {
    return;
  }
  const state = handle.requestPermission === undefined ? "denied" : await handle.requestPermission({ mode });
  if (state !== "granted") {
    throw new Error(`permission to ${mode === "read" ? "read" : "write"} '${handle.name}' was not given`);
  }
}

function mediaType(file: Blob): string | null {
  return file.type === "" ? null : file.type;
}

function pickerTypes<T extends object>(
  options: T,
  types: readonly LocalFileType[] | undefined,
): T & { types?: LocalFileType[]; excludeAcceptAllOption?: boolean } {
  return types === undefined || types.length === 0
    ? options
    : { ...options, types: [...types], excludeAcceptAllOption: false };
}

/** The `accept` attribute of a file input for the types, such as `application/xmi,.xmi`. */
export function acceptAttribute(types: readonly LocalFileType[] | undefined): string {
  return (types ?? []).flatMap((type) => Object.entries(type.accept).flatMap(([media, ext]) => [media, ...ext])).join(",");
}

function browserPlatform(): LocalFilePlatform {
  const window = globalThis as unknown as {
    showOpenFilePicker?: LocalFilePlatform["showOpenFilePicker"];
    showSaveFilePicker?: LocalFilePlatform["showSaveFilePicker"];
  };
  return {
    ...(typeof window.showOpenFilePicker === "function"
      ? { showOpenFilePicker: window.showOpenFilePicker.bind(globalThis) }
      : {}),
    ...(typeof window.showSaveFilePicker === "function"
      ? { showSaveFilePicker: window.showSaveFilePicker.bind(globalThis) }
      : {}),
    upload: browserUpload,
    download: browserDownload,
  };
}

function browserUpload(accept: string): Promise<File | null> {
  const document = globalThis.document;
  if (document === undefined) {
    return Promise.reject(new Error("files can be opened only in a browser"));
  }
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    if (accept !== "") {
      input.accept = accept;
    }
    input.addEventListener("change", () => resolve(input.files?.[0] ?? null), { once: true });
    input.addEventListener("cancel", () => resolve(null), { once: true });
    input.click();
  });
}

function browserDownload(name: string, contents: Uint8Array, contentType: string | null): void {
  const document = globalThis.document;
  if (document === undefined) {
    throw new Error("files can be downloaded only in a browser");
  }
  const url = URL.createObjectURL(new Blob([new Uint8Array(contents)], { type: contentType ?? "application/octet-stream" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.style.display = "none";
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}
