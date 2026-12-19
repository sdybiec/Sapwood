import "fake-indexeddb/auto";
import { describe, expect, it } from "vitest";
import type { EList, EObject, EStructuralFeature, JsonValue } from "@emf-sapwood/core";
import { AddCommand, RemoveCommand, SetCommand, type Command } from "@emf-sapwood/edit";
import { IndexedDBSyncCache, MemorySyncCache, PROTOCOL_VERSION, SyncClient, type CachedResource, type DroppedCommand, type SyncCache, type SyncedResource } from "../src/index.js";
import { librarySet, make, ScriptedTransport } from "./support.js";

const URI = "lib.json";

/** A library with one shelf, as the server would send it. */
async function seed(): Promise<JsonValue> {
  const transport = new ScriptedTransport();
  const client = new SyncClient(transport, librarySet());
  const opening = client.open(URI);
  transport.deliver({ type: "snapshot", uri: URI, version: 0, document: [] });
  const synced = await opening;
  const library = make("Library", { name: "City" });
  (library.eGet("shelves") as EList<EObject>).add(make("Shelf", { label: "Fiction" }));
  synced.resource.contents.add(library);
  return synced.document();
}

/** A client with a cache that opened the resource from the server, at version 1. */
async function opened(document: JsonValue, cache: SyncCache, clientId: string): Promise<{ client: SyncClient; transport: ScriptedTransport; synced: SyncedResource }> {
  const transport = new ScriptedTransport();
  const client = new SyncClient(transport, librarySet(), { cache, clientId });
  const opening = client.open(URI);
  await Promise.resolve();
  transport.deliver({ type: "snapshot", uri: URI, version: 1, document });
  return { client, transport, synced: await opening };
}

/** The page is closed: whatever the client wrote is in the cache; the client is gone. */
async function closeTab(client: SyncClient): Promise<void> {
  await client.flush();
}

const root = (synced: SyncedResource): EObject => synced.resource.contents.get(0);
const shelf = (synced: SyncedResource): EObject => (root(synced).eGet("shelves") as EList<EObject>).get(0);
const f = (object: EObject, name: string): EStructuralFeature => object.eClass().getEStructuralFeature(name) as EStructuralFeature;
const rename = (synced: SyncedResource, name: string) => (): Command => new SetCommand(null, root(synced), f(root(synced), "name"), name);
const relabel = (synced: SyncedResource, label: string) => (): Command => new SetCommand(null, shelf(synced), f(shelf(synced), "label"), label);
const addBook = (synced: SyncedResource, title: string) => (): Command =>
  new AddCommand(null, shelf(synced), f(shelf(synced), "books"), [make("Book", { title })]);
const removeShelf = (synced: SyncedResource) => (): Command => new RemoveCommand(null, root(synced), f(root(synced), "shelves"), [shelf(synced)]);
const titles = (synced: SyncedResource): unknown[] => (shelf(synced).eGet("books") as EList<EObject>).toArray().map((book) => book.eGet("title"));

describe("the local cache", () => {
  it("keeps the confirmed document and the pending commands, and writes once per task", async () => {
    const document = await seed();
    const cache = new MemorySyncCache();
    const b = await opened(document, cache, "b");
    await b.client.flush();
    expect((await cache.get(URI))?.version).toBe(1);
    b.transport.drop();
    b.synced.execute(addBook(b.synced, "Emma"));
    b.synced.execute(relabel(b.synced, "Novels"));
    await b.client.flush();
    const entry = (await cache.get(URI)) as CachedResource;
    expect(entry.version).toBe(1);
    expect(entry.pending.map((each) => [each.label, each.transaction])).toEqual([
      ["Add", "b:1"],
      ["Set", "b:2"],
    ]);
    expect(entry.unconfirmed).toBe(null);
    // The document is the server's: the pending commands are not in it.
    expect(JSON.stringify(entry.document)).not.toContain("Emma");
    expect(JSON.stringify(entry.document)).toContain("Fiction");
    // Writing undid and redid the commands; the model is as it was.
    expect(titles(b.synced)).toEqual(["Emma"]);
    expect(shelf(b.synced).eGet("label")).toBe("Novels");
  });

  it("reopens offline from the cache, with the pending commands, and sends them once reconnected", async () => {
    const document = await seed();
    const cache = new MemorySyncCache();
    const a = await opened(document, new MemorySyncCache(), "a");
    const b = await opened(document, cache, "b");
    b.transport.drop();
    b.synced.execute(addBook(b.synced, "Emma"));
    await closeTab(b.client);

    // A new page, opened without a network: the resource is there at once.
    const client = new SyncClient(null, librarySet(), { cache, clientId: "b2" });
    const synced = await client.open(URI);
    expect(synced.version).toBe(1);
    expect(titles(synced)).toEqual(["Emma"]);
    expect(synced.pendingCount).toBe(1);

    // Meanwhile another client renamed the library.
    a.synced.execute(rename(a.synced, "Town"));
    const fromA = a.transport.lastChange();

    const again = new ScriptedTransport();
    client.reconnect(again);
    expect(again.sent[0]).toEqual({ type: "open", uri: URI, protocol: PROTOCOL_VERSION, version: 1 });
    again.deliver({ type: "delta", uri: URI, version: 2, changes: [{ version: 2, change: fromA.change, transaction: fromA.transaction }] });
    expect(root(synced).eGet("name")).toBe("Town");
    expect(titles(synced)).toEqual(["Emma"]);
    const sent = again.lastChange();
    expect(sent.base).toBe(2);
    expect(JSON.stringify(sent.change)).toContain("Emma");
    const synchronized = synced.whenSynced();
    again.deliver({ type: "ack", uri: URI, transaction: sent.transaction, version: 3 });
    await synchronized;
    await client.flush();
    const entry = (await cache.get(URI)) as CachedResource;
    expect(entry.version).toBe(3);
    expect(entry.pending).toEqual([]);
    expect(JSON.stringify(entry.document)).toContain("Emma");
  });

  it("opens from the cache without waiting for the server when connected, then asks for a delta", async () => {
    const document = await seed();
    const cache = new MemorySyncCache();
    const b = await opened(document, cache, "b");
    await closeTab(b.client);
    const transport = new ScriptedTransport();
    const client = new SyncClient(transport, librarySet(), { cache });
    const synced = await client.open(URI);
    expect(root(synced).eGet("name")).toBe("City");
    expect(transport.sent).toEqual([{ type: "open", uri: URI, protocol: PROTOCOL_VERSION, version: 1 }]);
    // Commands made before the answer wait for it.
    synced.execute(rename(synced, "Town"));
    expect(transport.sent.filter((m) => m.type === "change")).toHaveLength(0);
    transport.deliver({ type: "delta", uri: URI, version: 1, changes: [] });
    expect(transport.lastChange().base).toBe(1);
  });

  it("recognizes a change that was sent but not answered before the tab closed", async () => {
    const document = await seed();
    const cache = new MemorySyncCache();
    const b = await opened(document, cache, "b");
    b.synced.execute(addBook(b.synced, "Emma"));
    const lost = b.transport.lastChange();
    await closeTab(b.client);
    expect((await cache.get(URI))?.unconfirmed).toBe("b:1");

    const client = new SyncClient(null, librarySet(), { cache, clientId: "b2" });
    const synced = await client.open(URI);
    const again = new ScriptedTransport();
    client.reconnect(again);
    // The server applied the book before the tab closed, so its history holds it.
    again.deliver({ type: "delta", uri: URI, version: 2, changes: [{ version: 2, change: lost.change, transaction: lost.transaction }] });
    expect(titles(synced)).toEqual(["Emma"]);
    expect(synced.pendingCount).toBe(0);
    expect(again.sent.filter((m) => m.type === "change")).toHaveLength(0);
  });

  it("drops a restored command whose object another client removed", async () => {
    const document = await seed();
    const cache = new MemorySyncCache();
    const a = await opened(document, new MemorySyncCache(), "a");
    const b = await opened(document, cache, "b");
    b.transport.drop();
    b.synced.execute(relabel(b.synced, "Novels"));
    b.synced.execute(rename(b.synced, "Town"));
    await closeTab(b.client);

    a.synced.execute(removeShelf(a.synced));
    const fromA = a.transport.lastChange();

    const client = new SyncClient(null, librarySet(), { cache });
    const synced = await client.open(URI);
    const dropped: DroppedCommand[] = [];
    synced.onDropped((each) => dropped.push(each));
    const again = new ScriptedTransport();
    client.reconnect(again);
    again.deliver({ type: "delta", uri: URI, version: 2, changes: [{ version: 2, change: fromA.change, transaction: fromA.transaction }] });
    expect(dropped).toEqual([{ label: "Set", reason: "cannot-execute", diagnostics: [] }]);
    expect((root(synced).eGet("shelves") as EList<EObject>).size).toBe(0);
    expect(root(synced).eGet("name")).toBe("Town");
    expect(synced.pendingCount).toBe(1);
  });

  it("forgets a resource that is closed", async () => {
    const document = await seed();
    const cache = new MemorySyncCache();
    const b = await opened(document, cache, "b");
    await b.client.flush();
    expect(await cache.uris()).toEqual([URI]);
    b.synced.close();
    await b.client.flush();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(await cache.uris()).toEqual([]);
  });

  it("opens from the server when the cache has nothing, and keeps what the server sent", async () => {
    const document = await seed();
    const cache = new MemorySyncCache();
    const transport = new ScriptedTransport();
    const client = new SyncClient(transport, librarySet(), { cache });
    const opening = client.open(URI);
    await Promise.resolve();
    expect(transport.sent).toEqual([{ type: "open", uri: URI, protocol: PROTOCOL_VERSION }]);
    transport.deliver({ type: "snapshot", uri: URI, version: 4, document });
    await opening;
    await client.flush();
    expect((await cache.get(URI))?.version).toBe(4);
  });
});

describe("IndexedDBSyncCache", () => {
  it("stores, lists and deletes resources by URI", async () => {
    const cache = new IndexedDBSyncCache({ databaseName: `cache-${Math.random()}` });
    expect(await cache.get(URI)).toBe(null);
    const entry: CachedResource = {
      uri: URI,
      nsURI: "http://example.org/library",
      version: 3,
      document: [{ eClass: "x", name: "City" }],
      pending: [{ label: "Set", transaction: "b:1", change: { a: [1, 2] }, retries: 1 }],
      unconfirmed: "b:1",
    };
    await cache.put(entry);
    expect(await cache.get(URI)).toEqual(entry);
    expect(await cache.uris()).toEqual([URI]);
    await cache.delete(URI);
    expect(await cache.get(URI)).toBe(null);
    await cache.close();
  });

  it("survives a reload through a real client", async () => {
    const document = await seed();
    const name = `reload-${Math.random()}`;
    const first = new IndexedDBSyncCache({ databaseName: name });
    const b = await opened(document, first, "b");
    b.transport.drop();
    b.synced.execute(addBook(b.synced, "Emma"));
    await closeTab(b.client);
    await first.close();

    const client = new SyncClient(null, librarySet(), { cache: new IndexedDBSyncCache({ databaseName: name }) });
    const synced = await client.open(URI);
    expect(titles(synced)).toEqual(["Emma"]);
    expect(synced.pendingCount).toBe(1);
  });
});
