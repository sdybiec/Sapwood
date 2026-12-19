import {
  ChangeRecorder,
  loadChangeDescriptionWithIds,
  saveChangeDescription,
  type ChangeDescription,
} from "@emf-sapwood/change";
import { CompoundCommand, type Command } from "@emf-sapwood/edit";
import {
  loadEmfJson,
  metamodelHash,
  SapwoodError,
  saveEmfJson,
  type EObject,
  type EPackage,
  type JsonValue,
  type Resource,
  type ResourceSet,
} from "@emf-sapwood/core";
import type { CachedCommand, CachedResource, SyncCache } from "./cache.js";
import { PROTOCOL_VERSION, type ClientMessage, type RejectReason, type ServerMessage, type Transport, type UpgradeReport } from "./protocol.js";

/**
 * Why a command left the pending queue without reaching the server. `unconfirmed`: it was on its
 * way when the connection was lost, and the server, answering with its whole document, could not
 * say whether it applied it (ADR 0045).
 */
export type DropReason = "cannot-execute" | RejectReason | "retries" | "unconfirmed";

/** A command the client gave up on: reported so the application can tell the user. */
export interface DroppedCommand {
  readonly label: string;
  readonly reason: DropReason;
  readonly diagnostics: readonly string[];
}

/** Options for {@link SyncClient}. */
export interface SyncClientOptions {
  /** Hears the server's `error` messages and messages the client cannot place. */
  onError?: (message: string) => void;
  /** How often a command rejected as a conflict is re-executed and sent again. Default 3. */
  maxRetries?: number;
  /**
   * Starts every transaction ID this client sends, so that the server's history tells this
   * client's changes from others'. Default: a random UUID.
   */
  clientId?: string;
  /**
   * Keeps every open resource, with its pending commands, between sessions (specification, Local
   * persistence; ADR 0052): a later `open` of it starts from the cached copy at once, offline too,
   * then asks the server for the changes since. Default: no cache.
   */
  cache?: SyncCache;
}

/** Options for {@link SyncClient.open}. */
export interface OpenOptions {
  /** The namespace URI of the resource's metamodel, for the server to check. */
  nsURI?: string;
  /**
   * The metamodel's content hash, for the server to check (ADR 0038), such as the one a generated
   * package records. Default: the hash of the package registered at `nsURI`, if there is one.
   */
  hash?: string;
}

/** Options for {@link SyncClient.upgrade} and {@link SyncClient.upgradeDocument}. */
export interface UpgradeOptions {
  /** The namespace URI of the version to upgrade to. Default: the newest the server knows. */
  target?: string;
}

/** A document the server upgraded without keeping it. */
export interface UpgradedDocument {
  readonly nsURI: string;
  readonly document: JsonValue;
  readonly report: UpgradeReport;
}

/**
 * The server holds the resource at a newer version of its metamodel than the client asked for
 * (ADR 0036). Open it again with `nsURI`, once the application has that version's package.
 */
export class UpgradeRequired extends SapwoodError {
  readonly uri: string;
  /** The namespace URI of the version the server's document uses. */
  readonly nsURI: string;

  constructor(uri: string, nsURI: string) {
    super("VersionMismatch", `the server's document at '${uri}' uses the newer '${nsURI}'`);
    this.uri = uri;
    this.nsURI = nsURI;
  }
}

/** The URI a change about the resource at `uri` is read and written at, as on the server. */
export function changeURI(uri: string): string {
  return `${uri}.change`;
}

/**
 * The client side of the Sapwood Protocol over one transport. Each resource it opens is kept in
 * step with the server: local commands apply at once and wait in a pending queue until the server
 * acknowledges them; changes from other clients are applied as they arrive, with the pending
 * commands re-executed on top (ADR 0031).
 */
export class SyncClient {
  /** The connection, or null while the client works offline. */
  #transport: Transport | null = null;
  readonly #clientId: string;
  readonly #resourceSet: ResourceSet;
  readonly #options: SyncClientOptions;
  readonly #resources = new Map<string, SyncedResource>();
  readonly #documentUpgrades = new Map<string, { resolve: (upgraded: UpgradedDocument) => void; reject: (error: Error) => void }>();
  readonly #hashes = new WeakMap<EPackage, Promise<string>>();
  #transactions = 0;
  #documents = 0;

  /** With a null transport the client starts offline, as a page opened without a network does. */
  constructor(transport: Transport | null, resourceSet: ResourceSet, options: SyncClientOptions = {}) {
    this.#resourceSet = resourceSet;
    this.#options = options;
    this.#clientId = options.clientId ?? randomId();
    if (transport !== null) {
      this.#attach(transport);
    }
  }

  get resourceSet(): ResourceSet {
    return this.#resourceSet;
  }

  /** Whether the client has a connection. Without one, commands still execute and wait in the queue. */
  get connected(): boolean {
    return this.#transport !== null;
  }

  /**
   * Closes the connection and works offline: commands still execute locally and wait in their
   * resources' queues until {@link reconnect}. A transport that tells the client it closed has the
   * same effect.
   */
  disconnect(): void {
    const transport = this.#transport;
    if (transport === null) {
      return;
    }
    this.#offline();
    transport.close();
  }

  /**
   * Continues over a new connection (ADR 0045). Each open resource is opened again from the last
   * version the server confirmed; the server's changes since then are applied, a change of ours
   * that the server took before the connection was lost is recognized by its transaction ID, and
   * the pending commands are re-executed on top and sent.
   */
  reconnect(transport: Transport): void {
    if (this.#transport !== null) {
      throw new SapwoodError("IllegalState", "the client is connected: disconnect first");
    }
    this.#attach(transport);
    for (const synced of [...this.#resources.values()]) {
      synced.internalReconnect();
    }
  }

  #attach(transport: Transport): void {
    this.#transport = transport;
    transport.onMessage((text) => {
      if (this.#transport === transport) {
        this.#receive(text);
      }
    });
    transport.onClose?.(() => {
      if (this.#transport === transport) {
        this.#offline();
      }
    });
  }

  #offline(): void {
    this.#transport = null;
    for (const [uri, waiting] of [...this.#documentUpgrades]) {
      this.#documentUpgrades.delete(uri);
      waiting.reject(new SapwoodError("IllegalState", "the connection was lost"));
    }
    for (const synced of this.#resources.values()) {
      synced.internalOffline();
    }
  }

  /**
   * Opens the resource at `uri`: the resource set gets a resource there whose objects have
   * generated IDs, and the promise settles once the server has sent its contents. With a cache
   * that holds the resource, it settles at once with the cached copy and its pending commands, and
   * the server is asked for the changes since (offline, once the client reconnects).
   */
  open(uri: string, options: OpenOptions = {}): Promise<SyncedResource> {
    if (this.#resources.has(uri)) {
      throw new SapwoodError("IllegalState", `the resource is already open: ${uri}`);
    }
    const synced = this.#follow(uri);
    synced.internalOpenedWith(options.nsURI, options.hash);
    const opened = synced.internalWhenOpen();
    const cache = this.#options.cache;
    if (cache === undefined) {
      this.internalOpen(uri, options.nsURI, options.hash);
    } else {
      cache.get(uri).then(
        (entry) => (entry === null ? this.internalOpen(uri, options.nsURI, options.hash) : synced.internalRestore(entry, options)),
        (error: unknown) => {
          this.internalError(`cannot read ${uri} from the cache: ${String(error)}`);
          this.internalOpen(uri, options.nsURI, options.hash);
        },
      );
    }
    return opened;
  }

  /** Settles once every open resource's state so far is written to the cache. */
  async flush(): Promise<void> {
    await Promise.all([...this.#resources.values()].map((synced) => synced.internalFlush()));
  }

  /**
   * Asks the server to upgrade the document it holds at `uri` through Cambium, and follows the
   * upgraded resource. Every other client with it open is told to open it again. The resource
   * must not be open here, or must have no pending commands.
   */
  upgrade(uri: string, options: UpgradeOptions = {}): Promise<{ resource: SyncedResource; report: UpgradeReport }> {
    const open = this.#resources.get(uri);
    if (open !== undefined && open.pendingCount > 0) {
      throw new SapwoodError("IllegalState", `cannot upgrade a resource with pending commands: ${uri}`);
    }
    if (this.#transport === null) {
      throw new SapwoodError("IllegalState", `cannot upgrade offline: ${uri}`);
    }
    const synced = open ?? this.#follow(uri);
    const upgraded = synced.internalWhenUpgraded();
    this.internalSend({ type: "upgrade", uri, ...(options.target === undefined ? {} : { target: options.target }) });
    return upgraded;
  }

  /** Asks the server to upgrade an emfjson document with IDs, which it gives back without keeping. */
  upgradeDocument(document: JsonValue, options: UpgradeOptions = {}): Promise<UpgradedDocument> {
    if (this.#transport === null) {
      return Promise.reject(new SapwoodError("IllegalState", "cannot upgrade a document offline"));
    }
    this.#documents += 1;
    const uri = `upgrade:/document-${this.#documents}`;
    const upgraded = new Promise<UpgradedDocument>((resolve, reject) => this.#documentUpgrades.set(uri, { resolve, reject }));
    this.internalSend({ type: "upgrade", uri, document, ...(options.target === undefined ? {} : { target: options.target }) });
    return upgraded;
  }

  #follow(uri: string): SyncedResource {
    const resource = this.#resourceSet.getResource(uri) ?? this.#resourceSet.createResource(uri, { useUUIDs: true });
    const synced = new SyncedResource(this, uri, resource);
    this.#resources.set(uri, synced);
    return synced;
  }

  /** Stops following every resource and closes the transport. */
  close(): void {
    for (const synced of [...this.#resources.values()]) {
      synced.close();
    }
    this.#transport?.close();
    this.#transport = null;
  }

  /** @internal */
  /**
   * Sends `open`, with the metamodel's hash when the namespace URI names a registered package: the
   * hash given, or the package's own, worked out once per package. @internal
   */
  internalOpen(uri: string, nsURI: string | undefined, hash?: string, version?: number): void {
    const known = version === undefined ? {} : { version };
    const protocol = PROTOCOL_VERSION;
    if (nsURI === undefined) {
      this.internalSend({ type: "open", uri, protocol, ...known });
      return;
    }
    const pkg = this.#resourceSet.packageRegistry.getEPackage(nsURI);
    if (hash !== undefined || pkg === null) {
      this.internalSend({ type: "open", uri, protocol, ...known, nsURI, ...(hash === undefined ? {} : { hash }) });
      return;
    }
    let hashed = this.#hashes.get(pkg);
    if (hashed === undefined) {
      hashed = metamodelHash(pkg);
      this.#hashes.set(pkg, hashed);
    }
    const transport = this.#transport;
    void hashed.then((ours) => {
      // Sent only over the connection it was meant for: a reconnect opens the resource again.
      if (this.#transport === transport) {
        this.internalSend({ type: "open", uri, protocol, ...known, nsURI, hash: ours });
      }
    });
  }

  /**
   * Sends a message; offline, it is not sent, and reconnecting brings the resources back in step.
   * @internal
   */
  internalSend(message: ClientMessage): void {
    this.#transport?.send(JSON.stringify(message));
  }

  /** @internal */
  internalTransaction(): string {
    this.#transactions += 1;
    return `${this.#clientId}:${this.#transactions}`;
  }

  /** @internal */
  internalForget(uri: string): void {
    this.#resources.delete(uri);
  }

  /** @internal */
  get internalCache(): SyncCache | undefined {
    return this.#options.cache;
  }

  /** @internal */
  internalError(message: string): void {
    this.#options.onError?.(message);
  }

  /** @internal */
  get internalMaxRetries(): number {
    return this.#options.maxRetries ?? 3;
  }

  #receive(text: string): void {
    let message: ServerMessage;
    try {
      message = JSON.parse(text) as ServerMessage;
    } catch {
      this.#options.onError?.(`not a JSON message: ${text}`);
      return;
    }
    const document = message.uri === undefined ? undefined : this.#documentUpgrades.get(message.uri);
    if (document !== undefined && message.uri !== undefined) {
      this.#documentUpgrades.delete(message.uri);
      if (message.type === "upgraded") {
        document.resolve({ nsURI: message.nsURI, document: message.document, report: message.report });
      } else {
        document.reject(new SapwoodError("IllegalState", message.type === "error" ? message.message : `unexpected ${message.type} for an upgrade`));
      }
      return;
    }
    if (message.type === "error") {
      const failed = message.uri === undefined ? undefined : this.#resources.get(message.uri);
      if (failed === undefined || !failed.internalFail(new SapwoodError("IllegalState", message.message))) {
        this.#options.onError?.(message.message);
      }
      return;
    }
    const synced = this.#resources.get(message.uri);
    if (synced === undefined) {
      this.#options.onError?.(`a ${message.type} message for a resource that is not open: ${message.uri}`);
      return;
    }
    synced.internalReceive(message);
  }
}

/** A local command and what it changed, waiting for the server. */
interface Pending {
  readonly make: () => Command;
  readonly label: string;
  /** Undoes the command's change on the local model. */
  change: ChangeDescription;
  transaction: string;
  retries: number;
}

/** A change from another client that arrived while one of ours was on its way. */
interface Remote {
  readonly version: number;
  readonly change: JsonValue;
}

/** One resource kept in step with the server. */
export class SyncedResource {
  readonly uri: string;
  readonly resource: Resource;
  #client: SyncClient | null;
  #version = -1;
  readonly #pending: Pending[] = [];
  #inFlight: Pending | null = null;
  readonly #arrived: Remote[] = [];
  readonly #dropped: ((dropped: DroppedCommand) => void)[] = [];
  readonly #remote: ((author: string, version: number) => void)[] = [];
  #synced: (() => void)[] = [];
  #opened: { resolve: (synced: SyncedResource) => void; reject: (error: Error) => void } | null = null;
  #upgraded: { resolve: (upgraded: { resource: SyncedResource; report: UpgradeReport }) => void; reject: (error: Error) => void } | null = null;
  /** The version the server upgraded the resource to, while it is being opened again. */
  #reopening: string | null = null;
  /** The namespace URI and hash it is opened with, to open it again after a reconnect. */
  #nsURI: string | undefined;
  #hash: string | undefined;
  /** After a reconnect, until the server answers the open: nothing is sent meanwhile. */
  #resuming = false;
  /** The command that was on its way when the connection was lost: the server may have it. */
  #unconfirmed: Pending | null = null;
  /** A write to the cache is due at the end of the current task. */
  #dirty = false;
  /** The cache writes, in order. */
  #writes: Promise<void> = Promise.resolve();
  readonly #upgradeRequired: ((nsURI: string) => void)[] = [];

  /** @internal */
  constructor(client: SyncClient, uri: string, resource: Resource) {
    this.#client = client;
    this.uri = uri;
    this.resource = resource;
  }

  /** The server's version this resource is at, not counting pending commands; -1 before it opened. */
  get version(): number {
    return this.#version;
  }

  /** How many local commands the server has not acknowledged yet. */
  get pendingCount(): number {
    return this.#pending.length;
  }

  /**
   * Executes a command on the resource at once and queues it for the server. `make` builds the
   * command; it is called again whenever the command has to be re-executed on top of other
   * clients' changes, so it must build a new one each time. Returns false, changing nothing, if
   * the command cannot execute.
   */
  execute(make: () => Command): boolean {
    const client = this.#open("execute a command");
    const pending = this.#run(make, client);
    if (pending === null) {
      return false;
    }
    this.#pending.push(pending);
    this.#sendNext();
    this.#persist();
    return true;
  }

  /** Settles once every pending command has been acknowledged or dropped. */
  whenSynced(): Promise<void> {
    if (this.#pending.length === 0) {
      return Promise.resolve();
    }
    return new Promise((resolve) => this.#synced.push(resolve));
  }

  /** Hears each command the client gives up on. */
  onDropped(listener: (dropped: DroppedCommand) => void): void {
    this.#dropped.push(listener);
  }

  /** Hears each change from another client, once it is applied. */
  onRemote(listener: (author: string, version: number) => void): void {
    this.#remote.push(listener);
  }

  /**
   * Hears that the server upgraded the resource to the version `nsURI`. If the resource set (or
   * the global registry) has that version's package, the client opens the resource again at it and
   * re-executes the pending commands, dropping those that no longer can; otherwise it stops
   * following the resource, and the application decides.
   */
  onUpgradeRequired(listener: (nsURI: string) => void): void {
    this.#upgradeRequired.push(listener);
  }

  /**
   * Stops following the resource. Pending commands stay applied locally and are not sent, and the
   * cache, if there is one, forgets the resource. A page that is only being closed or reloaded
   * should not call this: its cached copy is what the next session starts from.
   */
  close(): void {
    const client = this.#client;
    if (client === null) {
      return;
    }
    client.internalSend({ type: "close", uri: this.uri });
    client.internalForget(this.uri);
    this.#client = null;
    this.#dirty = false;
    const cache = client.internalCache;
    if (cache !== undefined) {
      this.#writes = this.#writes
        .then(() => cache.delete(this.uri))
        .catch((error: unknown) => client.internalError(`cannot remove ${this.uri} from the cache: ${String(error)}`));
    }
  }

  /** @internal */
  internalOpenedWith(nsURI: string | undefined, hash: string | undefined): void {
    this.#nsURI = nsURI;
    this.#hash = hash;
  }

  /**
   * The connection was lost. A command on its way may or may not have reached the server; it
   * stays at the head of the queue until the reconnect tells. @internal
   */
  internalOffline(): void {
    if (this.#inFlight !== null) {
      this.#unconfirmed = this.#inFlight;
      this.#inFlight = null;
    }
    // Changes that came in while ours was on its way come again in the reconnect's delta.
    this.#arrived.splice(0);
    this.#resuming = false;
    const upgraded = this.#upgraded;
    this.#upgraded = null;
    upgraded?.reject(new SapwoodError("IllegalState", `the connection was lost during the upgrade of ${this.uri}`));
  }

  /** Opens the resource again over a new connection, from the last version the server confirmed. @internal */
  internalReconnect(): void {
    const client = this.#client;
    if (client === null) {
      return;
    }
    if (this.#reopening !== null) {
      client.internalOpen(this.uri, this.#reopening);
    } else if (this.#version < 0) {
      client.internalOpen(this.uri, this.#nsURI, this.#hash);
    } else {
      this.#resuming = true;
      client.internalOpen(this.uri, this.#nsURI, this.#hash, this.#version);
    }
  }

  /** @internal */
  internalWhenOpen(): Promise<SyncedResource> {
    return new Promise((resolve, reject) => {
      this.#opened = { resolve, reject };
    });
  }

  /** @internal */
  internalWhenUpgraded(): Promise<{ resource: SyncedResource; report: UpgradeReport }> {
    return new Promise((resolve, reject) => {
      this.#upgraded = { resolve, reject };
    });
  }

  /** @internal Settles an open or upgrade this resource waits on with `error`; false if none waits. */
  internalFail(error: Error): boolean {
    const waiting = this.#upgraded ?? this.#opened;
    if (waiting === null) {
      return false;
    }
    this.#upgraded = null;
    this.#opened = null;
    if (this.#version < 0) {
      this.#client?.internalForget(this.uri);
      this.#client = null;
    }
    waiting.reject(error);
    return true;
  }

  /**
   * Starts from a cached copy: the document at the version the server confirmed, then the pending
   * commands, re-applied from their recorded changes. The open settles at once; connected, the
   * server is asked for the changes since that version, as after a reconnect. @internal
   */
  internalRestore(entry: CachedResource, options: OpenOptions): void {
    const client = this.#client;
    if (client === null) {
      return;
    }
    this.#nsURI = options.nsURI ?? entry.nsURI;
    this.#hash = options.hash ?? (options.nsURI === undefined || options.nsURI === entry.nsURI ? entry.hash : undefined);
    try {
      this.#snapshot(entry.document, entry.version);
    } catch (error) {
      // An unreadable copy, as one written for another metamodel version: open from the server.
      client.internalError(`cannot restore ${this.uri} from the cache: ${String(error)}`);
      this.resource.unload();
      this.#version = -1;
      client.internalOpen(this.uri, this.#nsURI, this.#hash);
      return;
    }
    for (const cached of entry.pending) {
      const pending = this.#run(() => new CachedChangeCommand(this, cached), client);
      if (pending === null) {
        this.#report({ label: cached.label, reason: "cannot-execute", diagnostics: [] });
        continue;
      }
      pending.transaction = cached.transaction;
      pending.retries = cached.retries;
      this.#pending.push(pending);
    }
    const head = this.#pending[0];
    this.#unconfirmed = entry.unconfirmed !== null && head !== undefined && head.transaction === entry.unconfirmed ? head : null;
    const opened = this.#opened;
    this.#opened = null;
    opened?.resolve(this);
    if (client.connected) {
      this.internalReconnect();
    }
    this.#persist();
  }

  /** Writes what is due to the cache now; settles once every write so far is done. @internal */
  internalFlush(): Promise<void> {
    this.#write();
    return this.#writes;
  }

  /** Applies a change in the protocol's change format, with the IDs of the objects it brings in. @internal */
  internalApply(change: JsonValue): void {
    const client = this.#client;
    if (client === null) {
      return;
    }
    const read = loadChangeDescriptionWithIds(change, changeURI(this.uri), client.resourceSet);
    this.#applyRead(read);
  }

  /** @internal */
  internalRead(change: JsonValue): ReturnType<typeof loadChangeDescriptionWithIds> | null {
    const client = this.#client;
    return client === null ? null : loadChangeDescriptionWithIds(change, changeURI(this.uri), client.resourceSet);
  }

  /** @internal */
  internalApplyRead(read: ReturnType<typeof loadChangeDescriptionWithIds>): void {
    this.#applyRead(read);
  }

  #applyRead(read: ReturnType<typeof loadChangeDescriptionWithIds>): void {
    read.description.apply();
    for (const [object, id] of read.ids) {
      if (object.eResource() === this.resource) {
        this.resource.setID(object, id);
      }
    }
  }

  /** @internal */
  internalReceive(message: Exclude<ServerMessage, { type: "error" }>): void {
    this.#handle(message);
    this.#persist();
  }

  #handle(message: Exclude<ServerMessage, { type: "error" }>): void {
    if (this.#resuming && (message.type === "snapshot" || message.type === "delta")) {
      this.#resume(message);
      return;
    }
    switch (message.type) {
      case "snapshot":
        this.#snapshot(message.document, message.version);
        break;
      case "delta":
        for (const each of message.changes) {
          this.#applyServerChange(each.change);
        }
        this.#version = message.version;
        break;
      case "remote":
        if (this.#inFlight === null) {
          this.#rebase([{ version: message.version, change: message.change }], null);
        } else {
          this.#arrived.push({ version: message.version, change: message.change });
        }
        this.#remote.forEach((listener) => listener(message.author, message.version));
        break;
      case "ack":
        this.#acknowledged(message.transaction, message.version);
        break;
      case "reject":
        this.#rejected(message.transaction, message.reason, message.diagnostics);
        break;
      case "upgrade-required":
        this.#upgradeRequiredBy(message.nsURI);
        return;
      case "upgraded": {
        this.#nsURI = message.nsURI;
        this.#hash = undefined;
        this.#snapshot(message.document, message.version ?? 0);
        this.#replay([]);
        this.#sendNext();
        const upgraded = this.#upgraded;
        this.#upgraded = null;
        upgraded?.resolve({ resource: this, report: message.report });
        return;
      }
    }
    if (message.type === "snapshot" && this.#reopening !== null) {
      // Opened again at the upgraded version: the pending commands are re-executed on it.
      this.#reopening = null;
      this.#replay([]);
      this.#sendNext();
    }
    if (message.type === "snapshot" || message.type === "delta") {
      const opened = this.#opened;
      this.#opened = null;
      opened?.resolve(this);
    }
  }

  #upgradeRequiredBy(nsURI: string): void {
    const client = this.#client;
    if (this.#version < 0 && this.#opened !== null) {
      // The answer to our open: the server's document is newer than the version we asked for.
      this.internalFail(new UpgradeRequired(this.uri, nsURI));
      return;
    }
    this.#upgradeRequired.forEach((listener) => listener(nsURI));
    if (client === null) {
      return;
    }
    // A change on its way is lost with the subscription: it stays at the head of the queue.
    this.#inFlight = null;
    this.#arrived.splice(0);
    const registry = client.resourceSet.packageRegistry;
    if (registry.getEPackage(nsURI) === null) {
      client.internalForget(this.uri);
      this.#client = null;
      this.#settle();
      return;
    }
    this.#reopening = nsURI;
    this.#nsURI = nsURI;
    this.#hash = undefined;
    client.internalOpen(this.uri, nsURI);
  }

  /**
   * The server's answer to the open a reconnect sent. A delta holds the changes since the last
   * version we had: the pending commands are taken out, the changes applied in order, and the
   * pending commands re-executed on top, except ours that the server took, which its transaction
   * ID shows. A snapshot means the server no longer has those changes: the document replaces
   * ours, and a command that was on its way is reported as unconfirmed rather than sent twice.
   */
  #resume(message: Extract<ServerMessage, { type: "snapshot" | "delta" }>): void {
    this.#resuming = false;
    const unconfirmed = this.#unconfirmed;
    this.#unconfirmed = null;
    if (message.type === "delta") {
      this.#undoPending();
      for (const each of message.changes) {
        if (unconfirmed !== null && each.transaction === unconfirmed.transaction && this.#pending[0] === unconfirmed) {
          // Ours, applied before the connection was lost: it is no longer pending.
          this.#pending.shift();
        }
        this.#applyServerChange(each.change);
        this.#version = each.version;
      }
      this.#version = message.version;
    } else {
      this.#snapshot(message.document, message.version);
      if (unconfirmed !== null && this.#pending[0] === unconfirmed) {
        this.#pending.shift();
        this.#report({ label: unconfirmed.label, reason: "unconfirmed", diagnostics: [] });
      }
    }
    this.#replay([]);
    this.#sendNext();
  }

  #snapshot(document: JsonValue, version: number): void {
    this.resource.unload();
    loadEmfJson(this.resource, document, { useIds: true });
    this.#version = version;
  }

  #acknowledged(transaction: string, version: number): void {
    const done = this.#inFlight;
    if (done === null || done.transaction !== transaction) {
      return;
    }
    this.#inFlight = null;
    this.#pending.shift();
    if (this.#arrived.length === 0) {
      // The server applied our change to the state we made it on: nothing to do locally.
      this.#version = version;
    } else {
      // The server applied other clients' changes first, then ours as we sent it.
      this.#rebase(this.#arrived.splice(0), done, version);
    }
    this.#sendNext();
  }

  #rejected(transaction: string, reason: RejectReason, diagnostics: string[]): void {
    const rejected = this.#inFlight;
    if (rejected === null || rejected.transaction !== transaction) {
      return;
    }
    this.#inFlight = null;
    if (reason !== "conflict" || rejected.retries >= (this.#client?.internalMaxRetries ?? 0)) {
      // Sending it again would be rejected again: take it out, with what came after it rebased.
      this.#undoPending();
      this.#pending.shift();
      this.#report({ label: rejected.label, reason: reason === "conflict" ? "retries" : reason, diagnostics });
      this.#replay(this.#arrived.splice(0));
    } else {
      rejected.retries += 1;
      this.#rebase(this.#arrived.splice(0), null);
    }
    this.#sendNext();
  }

  /**
   * Takes the pending commands out, applies the server's changes in order (with `acknowledged`,
   * a command of ours the server took, last), and re-executes the pending commands on top.
   */
  #rebase(remotes: Remote[], acknowledged: Pending | null, version?: number): void {
    const ids = this.#ids();
    if (acknowledged !== null) {
      // The acknowledged command is no longer in the queue, but its change is still applied locally.
      this.#pending.unshift(acknowledged);
    }
    this.#undoPending();
    if (acknowledged !== null) {
      this.#pending.shift();
    }
    for (const remote of remotes) {
      this.#applyServerChange(remote.change);
      this.#version = remote.version;
    }
    if (acknowledged !== null) {
      // Undone, its description redoes it: apply that, as the server applied what we sent.
      acknowledged.change.applyAndReverse();
      this.#restoreIds(ids);
      this.#version = version ?? this.#version;
    }
    this.#replay([]);
  }

  /** Re-executes the pending commands after the server's changes, dropping those that no longer can. */
  #replay(remotes: Remote[]): void {
    for (const remote of remotes) {
      this.#applyServerChange(remote.change);
      this.#version = remote.version;
    }
    const client = this.#client;
    const queue = this.#pending.splice(0);
    for (const pending of queue) {
      const again = client === null ? null : this.#run(pending.make, client);
      if (again === null) {
        this.#report({ label: pending.label, reason: "cannot-execute", diagnostics: [] });
      } else {
        again.retries = pending.retries;
        this.#pending.push(again);
      }
    }
    this.#settle();
  }

  /** Undoes the pending commands, newest first. Their descriptions then redo them. */
  #undoPending(): void {
    const ids = this.#ids();
    for (let i = this.#pending.length - 1; i >= 0; i--) {
      (this.#pending[i] as Pending).change.applyAndReverse();
    }
    this.#restoreIds(ids);
  }

  #applyServerChange(change: JsonValue): void {
    this.internalApply(change);
  }

  /** Asks for a cache write at the end of the current task, so a burst of changes writes once. */
  #persist(): void {
    if (this.#client?.internalCache === undefined || this.#dirty) {
      return;
    }
    this.#dirty = true;
    queueMicrotask(() => this.#write());
  }

  #write(): void {
    if (!this.#dirty) {
      return;
    }
    this.#dirty = false;
    const client = this.#client;
    const cache = client?.internalCache;
    // Before the open settles, or while the resource is opened again at an upgraded version,
    // the cached copy stays as it was.
    if (client === null || cache === undefined || this.#version < 0 || this.#reopening !== null) {
      return;
    }
    let entry: CachedResource;
    try {
      entry = this.#entry();
    } catch (error) {
      client.internalError(`cannot write ${this.uri} to the cache: ${String(error)}`);
      return;
    }
    this.#writes = this.#writes
      .then(() => cache.put(entry))
      .catch((error: unknown) => client.internalError(`cannot write ${this.uri} to the cache: ${String(error)}`));
  }

  /**
   * The cached copy: the pending commands are undone to write the confirmed document, then redone
   * one by one, each written as the change it makes, as {@link #forward} writes the one it sends.
   */
  #entry(): CachedResource {
    const ids = this.#ids();
    const pending = this.#pending;
    for (let i = pending.length - 1; i >= 0; i--) {
      (pending[i] as Pending).change.applyAndReverse();
    }
    this.#restoreIds(ids);
    const document = saveEmfJson(this.resource, { useIds: true });
    const commands: CachedCommand[] = [];
    for (const each of pending) {
      const change = saveChangeDescription(each.change, changeURI(this.uri), { ids: (object) => ids.get(object) ?? null });
      commands.push({ label: each.label, transaction: each.transaction, change, retries: each.retries });
      each.change.applyAndReverse();
    }
    this.#restoreIds(ids);
    const sent = this.#inFlight ?? this.#unconfirmed;
    return {
      uri: this.uri,
      ...(this.#nsURI === undefined ? {} : { nsURI: this.#nsURI }),
      ...(this.#hash === undefined ? {} : { hash: this.#hash }),
      version: this.#version,
      document,
      pending: commands,
      unconfirmed: sent !== null && sent === pending[0] ? sent.transaction : null,
    };
  }

  /** Runs a new command under a change recorder; null if it cannot execute. */
  #run(make: () => Command, client: SyncClient): Pending | null {
    const command = make();
    if (!command.canExecute()) {
      return null;
    }
    const recorder = new ChangeRecorder();
    recorder.beginRecording([this.resource]);
    let change: ChangeDescription;
    try {
      command.execute();
    } finally {
      // A command that changes nothing is still sent: the server versions it like any other.
      change = recorder.endRecording() as ChangeDescription;
    }
    return { make, label: command.label, change, transaction: client.internalTransaction(), retries: 0 };
  }

  #sendNext(): void {
    const client = this.#client;
    const next = this.#pending[0];
    if (client === null || !client.connected || this.#resuming || this.#inFlight !== null || this.#reopening !== null || next === undefined) {
      this.#settle();
      return;
    }
    this.#inFlight = next;
    client.internalSend({ type: "change", uri: this.uri, transaction: next.transaction, base: this.#version, change: this.#forward(next) });
  }

  /**
   * The change format document of a pending command, as a change from the state before it: the
   * description is turned forward to be written, then back. Only the first pending command is
   * sent at a time, so the state before it is the server's version.
   */
  #forward(pending: Pending): JsonValue {
    const ids = this.#ids();
    const later = this.#pending.slice(this.#pending.indexOf(pending) + 1);
    for (let i = later.length - 1; i >= 0; i--) {
      (later[i] as Pending).change.applyAndReverse();
    }
    pending.change.applyAndReverse();
    const document = saveChangeDescription(pending.change, changeURI(this.uri), { ids: (object) => ids.get(object) ?? null });
    pending.change.applyAndReverse();
    for (const each of later) {
      each.change.applyAndReverse();
    }
    this.#restoreIds(ids);
    return document;
  }

  /** The ID of every object in the resource and of every object a pending command took out. */
  #ids(): Map<EObject, string> {
    const ids = new Map<EObject, string>();
    for (const root of this.resource.contents.toArray()) {
      for (const each of [root, ...root.eAllContents()]) {
        const id = this.resource.getID(each);
        if (id !== null) {
          ids.set(each, id);
        }
      }
    }
    return ids;
  }

  /** Gives objects back the IDs they had, wherever undo or redo took them out and back. */
  #restoreIds(ids: Map<EObject, string>): void {
    for (const [object, id] of ids) {
      if (object.eResource() === this.resource && this.resource.getID(object) !== id) {
        this.resource.setID(object, id);
      }
    }
  }

  #report(dropped: DroppedCommand): void {
    this.#dropped.forEach((listener) => listener(dropped));
  }

  #settle(): void {
    if (this.#pending.length === 0 && this.#synced.length > 0) {
      const waiting = this.#synced;
      this.#synced = [];
      waiting.forEach((resolve) => resolve());
    }
  }

  #open(what: string): SyncClient {
    if (this.#client === null || this.#version < 0) {
      throw new SapwoodError("IllegalState", `cannot ${what}: the resource is not open: ${this.uri}`);
    }
    return this.#client;
  }

  /** The resource as the server writes it, for tests and diagnostics. */
  document(): JsonValue {
    return saveEmfJson(this.resource, { useIds: true });
  }
}

/**
 * A pending command restored from the cache. Its own code did not survive the session, so it is
 * its recorded change, applied again on top of whatever the model is now, as the server applies a
 * change; it cannot execute once an object it changes is gone.
 */
class CachedChangeCommand implements Command {
  readonly label: string;
  readonly description = "";
  readonly result: readonly unknown[] = [];
  readonly affectedObjects: readonly unknown[] = [];
  readonly #synced: SyncedResource;
  readonly #change: JsonValue;
  #read: ReturnType<typeof loadChangeDescriptionWithIds> | null = null;

  constructor(synced: SyncedResource, cached: CachedCommand) {
    this.#synced = synced;
    this.#change = cached.change;
    this.label = cached.label;
  }

  canExecute(): boolean {
    if (this.#read === null) {
      try {
        this.#read = this.#synced.internalRead(this.#change);
      } catch {
        return false;
      }
    }
    const read = this.#read;
    if (read === null) {
      return false;
    }
    const attached = new Set(read.description.objectsToAttach);
    for (const object of read.description.objectChanges.keys()) {
      if (object.eIsProxy() || (object.eResource() !== this.#synced.resource && !attached.has(object))) {
        return false;
      }
    }
    return true;
  }

  execute(): void {
    if (!this.canExecute()) {
      throw new SapwoodError("IllegalState", `cannot execute ${this.label}`);
    }
    this.#synced.internalApplyRead(this.#read as ReturnType<typeof loadChangeDescriptionWithIds>);
  }

  canUndo(): boolean {
    return false;
  }

  undo(): void {
    throw new SapwoodError("Unsupported", "a restored command is undone by the sync client");
  }

  redo(): void {
    throw new SapwoodError("Unsupported", "a restored command is redone by the sync client");
  }

  dispose(): void {
    this.#read = null;
  }

  chain(command: Command): Command {
    return new CompoundCommand([this, command], this.label);
  }
}

/** A random ID for a client, from the platform's random UUIDs where it has them. */
function randomId(): string {
  const crypto = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto;
  return crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}
