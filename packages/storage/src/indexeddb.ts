import { URI, type StoredContents, type URIHandler } from "@emf-sapwood/core";

/** Options for {@link IndexedDBURIHandler}. */
export interface IndexedDBURIHandlerOptions {
  /** The scheme served; `idb` unless another is given. */
  readonly scheme?: string;
  /** The database's name; `sapwood` unless another is given. */
  readonly databaseName?: string;
  /** The object store's name; `contents` unless another is given. */
  readonly storeName?: string;
  /** The IndexedDB factory to use; the global `indexedDB` unless another is given. */
  readonly indexedDB?: IDBFactory;
}

/** What is stored for each URI. */
interface Stored {
  readonly contents: Uint8Array;
  readonly contentType: string | null;
}

/**
 * Stores contents in an IndexedDB object store, one record per URI, keyed by the URI's text
 * without its fragment, with the content type the format gave. Any URI of its scheme is served,
 * such as `idb:library.json` or `idb:/projects/a/library.xmi`. See docs/decisions/0050.
 */
export class IndexedDBURIHandler implements URIHandler {
  readonly #scheme: string;
  readonly #databaseName: string;
  readonly #storeName: string;
  readonly #factory: IDBFactory | undefined;
  #database: Promise<IDBDatabase> | null = null;

  constructor(options: IndexedDBURIHandlerOptions = {}) {
    this.#scheme = (options.scheme ?? "idb").toLowerCase();
    this.#databaseName = options.databaseName ?? "sapwood";
    this.#storeName = options.storeName ?? "contents";
    this.#factory = options.indexedDB;
  }

  canHandle(uri: URI): boolean {
    return uri.scheme?.toLowerCase() === this.#scheme;
  }

  async read(uri: URI): Promise<StoredContents> {
    const stored = (await this.#run("readonly", (store) => store.get(key(uri)))) as Stored | undefined;
    if (stored === undefined) {
      throw new Error(`nothing is stored under '${key(uri)}'`);
    }
    return { contents: stored.contents.slice(), contentType: stored.contentType };
  }

  async write(uri: URI, contents: Uint8Array, contentType?: string | null): Promise<void> {
    const stored: Stored = { contents: contents.slice(), contentType: contentType ?? null };
    await this.#run("readwrite", (store) => store.put(stored, key(uri)));
  }

  async exists(uri: URI): Promise<boolean> {
    return (await this.#run("readonly", (store) => store.count(key(uri)))) > 0;
  }

  async delete(uri: URI): Promise<void> {
    await this.#run("readwrite", (store) => store.delete(key(uri)));
  }

  /** The URIs stored under a folder's URI, as `folder/name`, without those in folders below it, sorted. */
  async list(folder: URI): Promise<URI[]> {
    const text = folder.trimFragment().toString();
    const prefix = text.endsWith("/") ? text : `${text}/`;
    // Every key, filtered here: a key range needs the IDBKeyRange of the factory in use, which
    // the handler is not given.
    const keys = await this.#run("readonly", (store) => store.getAllKeys());
    return keys
      .map(String)
      .filter((each) => each.length > prefix.length && each.startsWith(prefix) && !each.slice(prefix.length).includes("/"))
      .sort()
      .map((each) => URI.createURI(each));
  }

  /** Closes the database; the handler opens it again when it is next used. */
  async close(): Promise<void> {
    const database = this.#database;
    this.#database = null;
    if (database !== null) {
      (await database).close();
    }
  }

  async #run<T>(mode: IDBTransactionMode, operation: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
    const database = await this.#open();
    return new Promise<T>((resolve, reject) => {
      const transaction = database.transaction(this.#storeName, mode);
      const request = operation(transaction.objectStore(this.#storeName));
      let result: T;
      request.onsuccess = () => {
        result = request.result;
      };
      // A write is only durable once its transaction completes.
      transaction.oncomplete = () => resolve(result);
      transaction.onerror = () => reject(transaction.error ?? request.error);
      transaction.onabort = () => reject(transaction.error ?? new Error("the transaction was aborted"));
    });
  }

  #open(): Promise<IDBDatabase> {
    if (this.#database === null) {
      const factory = this.#factory ?? globalThis.indexedDB;
      if (factory === undefined) {
        return Promise.reject(new Error("IndexedDB is not available here"));
      }
      const storeName = this.#storeName;
      this.#database = new Promise<IDBDatabase>((resolve, reject) => {
        const request = factory.open(this.#databaseName);
        request.onupgradeneeded = () => {
          if (!request.result.objectStoreNames.contains(storeName)) {
            request.result.createObjectStore(storeName);
          }
        };
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      // A failed open is not kept, so the next call tries again.
      this.#database.catch(() => {
        this.#database = null;
      });
    }
    return this.#database;
  }
}

function key(uri: URI): string {
  return uri.trimFragment().toString();
}
