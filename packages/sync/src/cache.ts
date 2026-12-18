import type { JsonValue } from "@emf-sapwood/core";

/** A pending command as the cache keeps it: its change, in the Sapwood Protocol's change format. */
export interface CachedCommand {
  readonly label: string;
  /** The transaction ID it was, or would have been, sent with. */
  readonly transaction: string;
  /** Its change, from the state before it (the confirmed document and the commands before it). */
  readonly change: JsonValue;
  /** How often it has been re-executed after a conflict. */
  readonly retries: number;
}

/**
 * A synced resource as the cache keeps it: the document at the last version the server confirmed,
 * and the commands the server has not acknowledged yet (specification, Local persistence).
 */
export interface CachedResource {
  readonly uri: string;
  readonly nsURI?: string;
  readonly hash?: string;
  /** The server's version `document` is at. */
  readonly version: number;
  /** The resource at `version`, as emfjson with IDs. */
  readonly document: JsonValue;
  readonly pending: readonly CachedCommand[];
  /**
   * The transaction of the first pending command if it was sent and not answered: the server may
   * have applied it, which the reconnect's `delta` tells (ADR 0045).
   */
  readonly unconfirmed: string | null;
}

/** Where a sync client keeps its resources between sessions, such as IndexedDB in a browser. */
export interface SyncCache {
  get(uri: string): Promise<CachedResource | null>;
  put(entry: CachedResource): Promise<void>;
  delete(uri: string): Promise<void>;
  /** The URIs of every resource kept. */
  uris(): Promise<string[]>;
}

/** A cache in memory, for tests and for runtimes without IndexedDB. Entries are copied in and out. */
export class MemorySyncCache implements SyncCache {
  readonly #entries = new Map<string, CachedResource>();

  get(uri: string): Promise<CachedResource | null> {
    const entry = this.#entries.get(uri);
    return Promise.resolve(entry === undefined ? null : structuredClone(entry));
  }

  put(entry: CachedResource): Promise<void> {
    this.#entries.set(entry.uri, structuredClone(entry));
    return Promise.resolve();
  }

  delete(uri: string): Promise<void> {
    this.#entries.delete(uri);
    return Promise.resolve();
  }

  uris(): Promise<string[]> {
    return Promise.resolve([...this.#entries.keys()]);
  }
}

/** Options for {@link IndexedDBSyncCache}. */
export interface IndexedDBSyncCacheOptions {
  /** The database's name; `sapwood-sync` unless another is given. */
  readonly databaseName?: string;
  /** The object store's name; `resources` unless another is given. */
  readonly storeName?: string;
  /** The IndexedDB factory to use; the global `indexedDB` unless another is given. */
  readonly indexedDB?: IDBFactory;
}

/**
 * The browser cache: one IndexedDB record per resource, keyed by its URI. A write resolves once
 * IndexedDB has committed it, so a closed tab keeps what was written.
 */
export class IndexedDBSyncCache implements SyncCache {
  readonly #databaseName: string;
  readonly #storeName: string;
  readonly #factory: IDBFactory | undefined;
  #database: Promise<IDBDatabase> | null = null;

  constructor(options: IndexedDBSyncCacheOptions = {}) {
    this.#databaseName = options.databaseName ?? "sapwood-sync";
    this.#storeName = options.storeName ?? "resources";
    this.#factory = options.indexedDB;
  }

  async get(uri: string): Promise<CachedResource | null> {
    return ((await this.#run("readonly", (store) => store.get(uri))) as CachedResource | undefined) ?? null;
  }

  async put(entry: CachedResource): Promise<void> {
    await this.#run("readwrite", (store) => store.put(entry, entry.uri));
  }

  async delete(uri: string): Promise<void> {
    await this.#run("readwrite", (store) => store.delete(uri));
  }

  async uris(): Promise<string[]> {
    return ((await this.#run("readonly", (store) => store.getAllKeys())) as IDBValidKey[]).map(String);
  }

  /** Closes the database; the cache opens it again when it is next used. */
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
      transaction.oncomplete = () => resolve(request.result);
      transaction.onerror = () => reject(transaction.error ?? request.error ?? new Error("IndexedDB transaction failed"));
      transaction.onabort = () => reject(transaction.error ?? new Error("IndexedDB transaction aborted"));
    });
  }

  #open(): Promise<IDBDatabase> {
    if (this.#database === null) {
      const factory = this.#factory ?? (globalThis as { indexedDB?: IDBFactory }).indexedDB;
      if (factory === undefined) {
        return Promise.reject(new Error("IndexedDB is not available here"));
      }
      const storeName = this.#storeName;
      this.#database = new Promise<IDBDatabase>((resolve, reject) => {
        const request = factory.open(this.#databaseName, 1);
        request.onupgradeneeded = () => {
          if (!request.result.objectStoreNames.contains(storeName)) {
            request.result.createObjectStore(storeName);
          }
        };
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error ?? new Error(`cannot open the IndexedDB database ${this.#databaseName}`));
      });
      this.#database.catch(() => {
        this.#database = null;
      });
    }
    return this.#database;
  }
}
