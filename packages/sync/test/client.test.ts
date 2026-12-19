import { describe, expect, it } from "vitest";
import type { EList, EObject, EStructuralFeature, JsonValue } from "@emf-sapwood/core";
import { AddCommand, RemoveCommand, SetCommand, type Command } from "@emf-sapwood/edit";
import { PROTOCOL_VERSION, SyncClient, type DroppedCommand, type SyncedResource } from "../src/index.js";
import { librarySet, make, ScriptedTransport } from "./support.js";

const URI = "lib.json";

/** A client whose resource holds a library with one shelf, at version `version` of the server. */
async function opened(version = 1, document?: JsonValue): Promise<{ transport: ScriptedTransport; synced: SyncedResource }> {
  const transport = new ScriptedTransport();
  const client = new SyncClient(transport, librarySet());
  const opening = client.open(URI);
  transport.deliver({ type: "snapshot", uri: URI, version, document: document ?? (await seed()) });
  return { transport, synced: await opening };
}

/** The document of a library with one shelf, with IDs, as the server would send it. */
let seeded: JsonValue | null = null;
async function seed(): Promise<JsonValue> {
  if (seeded === null) {
    const transport = new ScriptedTransport();
    const client = new SyncClient(transport, librarySet());
    const opening = client.open(URI);
    transport.deliver({ type: "snapshot", uri: URI, version: 0, document: [] });
    const synced = await opening;
    const library = make("Library", { name: "City" });
    (library.eGet("shelves") as EList<EObject>).add(make("Shelf", { label: "Fiction" }));
    synced.resource.contents.add(library);
    seeded = synced.document();
  }
  return seeded;
}

const root = (synced: SyncedResource): EObject => synced.resource.contents.get(0);
const shelf = (synced: SyncedResource): EObject => (root(synced).eGet("shelves") as EList<EObject>).get(0);
const f = (object: EObject, name: string): EStructuralFeature => object.eClass().getEStructuralFeature(name) as EStructuralFeature;
const rename = (synced: SyncedResource, name: string) => (): Command => new SetCommand(null, root(synced), f(root(synced), "name"), name);
const addBook = (synced: SyncedResource, book: EObject) => (): Command => new AddCommand(null, shelf(synced), f(shelf(synced), "books"), [book]);
const removeShelf = (synced: SyncedResource, theShelf: EObject) => (): Command =>
  new RemoveCommand(null, root(synced), f(root(synced), "shelves"), [theShelf]);

describe("SyncClient", () => {
  it("opens a resource from the server's snapshot, with the objects' IDs", async () => {
    const { transport, synced } = await opened(4);
    expect(transport.sent[0]).toEqual({ type: "open", uri: URI, protocol: PROTOCOL_VERSION });
    expect(synced.version).toBe(4);
    expect(root(synced).eGet("name")).toBe("City");
    expect(synced.resource.getID(shelf(synced))).toMatch(/^_/);
    expect(synced.document()).toEqual(await seed());
  });

  it("sends a command's change from the server's version and takes the acknowledgment", async () => {
    const { transport, synced } = await opened(1);
    expect(synced.execute(rename(synced, "Town"))).toBe(true);
    expect(root(synced).eGet("name")).toBe("Town");
    const sent = transport.lastChange();
    expect(sent.base).toBe(1);
    expect(JSON.stringify(sent.change)).toContain('"dataValue":"Town"');
    expect(JSON.stringify(sent.change)).toContain(`lib.json#${synced.resource.getID(root(synced)) as string}`);
    expect(synced.pendingCount).toBe(1);

    const synchronized = synced.whenSynced();
    transport.deliver({ type: "ack", uri: URI, transaction: sent.transaction, version: 2 });
    await synchronized;
    expect(synced.version).toBe(2);
    expect(synced.pendingCount).toBe(0);
  });

  it("sends one change at a time, each from the version the last one made", async () => {
    const { transport, synced } = await opened(1);
    synced.execute(rename(synced, "Town"));
    synced.execute(() => new SetCommand(null, shelf(synced), f(shelf(synced), "label"), "Novels"));
    expect(transport.sent.filter((message) => message.type === "change")).toHaveLength(1);
    transport.deliver({ type: "ack", uri: URI, transaction: transport.lastChange().transaction, version: 2 });
    const second = transport.lastChange();
    expect(second.base).toBe(2);
    expect(JSON.stringify(second.change)).toContain('"dataValue":"Novels"');
    expect(JSON.stringify(second.change)).not.toContain("Town");
  });

  it("brings new objects to the server with their IDs", async () => {
    const { transport, synced } = await opened(1);
    const book = make("Book", { title: "Dune" });
    synced.execute(addBook(synced, book));
    const id = synced.resource.getID(book) as string;
    expect(id).toMatch(/^_/);
    expect(JSON.stringify(transport.lastChange().change)).toContain(`"@id":"${id}"`);
  });

  it("applies another client's change while nothing is pending", async () => {
    const a = await opened(1);
    const b = await opened(1);
    a.synced.execute(rename(a.synced, "Town"));
    const heard: string[] = [];
    b.synced.onRemote((author, version) => heard.push(`${author}@${version}`));
    b.transport.deliver({ type: "remote", uri: URI, version: 2, change: a.transport.lastChange().change, author: "client-1" });
    expect(root(b.synced).eGet("name")).toBe("Town");
    expect(b.synced.version).toBe(2);
    expect(heard).toEqual(["client-1@2"]);
  });

  it("re-executes pending commands on top of a change that arrived while one was on its way", async () => {
    const a = await opened(1);
    const b = await opened(1);
    // b renames the library, and queues a new book behind it.
    b.synced.execute(rename(b.synced, "Town"));
    const sentByB = b.transport.lastChange();
    const emma = make("Book", { title: "Emma" });
    b.synced.execute(addBook(b.synced, emma));
    // a's new book reached the server first; b's rename touches another feature, so the server
    // applies it after a's change.
    a.synced.execute(addBook(a.synced, make("Book", { title: "Ulysses" })));
    b.transport.deliver({ type: "remote", uri: URI, version: 2, change: a.transport.lastChange().change, author: "client-1" });
    expect(b.synced.version).toBe(1);
    b.transport.deliver({ type: "ack", uri: URI, transaction: sentByB.transaction, version: 3 });
    const titles = (shelf(b.synced).eGet("books") as EList<EObject>).toArray().map((book) => book.eGet("title"));
    expect(titles).toEqual(["Ulysses", "Emma"]);
    expect(root(b.synced).eGet("name")).toBe("Town");
    expect(b.synced.version).toBe(3);
    // The queued book is sent as made again on top: the list now starts with a's book.
    const next = b.transport.lastChange();
    expect(next.base).toBe(3);
    expect(JSON.stringify(next.change)).toContain('"title":"Emma"');
    expect(JSON.stringify(next.change)).toContain(`"@id":"${b.synced.resource.getID(emma) as string}"`);
    // The book a added has the ID a gave it.
    const ulysses = (shelf(b.synced).eGet("books") as EList<EObject>).get(0);
    const aBook = (shelf(a.synced).eGet("books") as EList<EObject>).get(0);
    expect(b.synced.resource.getID(ulysses)).toBe(a.synced.resource.getID(aBook));
  });

  it("re-executes a command rejected as a conflict and sends it again", async () => {
    const a = await opened(1);
    const b = await opened(1);
    b.synced.execute(rename(b.synced, "Village"));
    const rejected = b.transport.lastChange();
    a.synced.execute(rename(a.synced, "Town"));
    b.transport.deliver({ type: "remote", uri: URI, version: 2, change: a.transport.lastChange().change, author: "client-1" });
    b.transport.deliver({ type: "reject", uri: URI, transaction: rejected.transaction, reason: "conflict", diagnostics: ["x/name"] });
    expect(root(b.synced).eGet("name")).toBe("Village");
    const again = b.transport.lastChange();
    expect(again.transaction).not.toBe(rejected.transaction);
    expect(again.base).toBe(2);
    expect(b.synced.pendingCount).toBe(1);
  });

  it("drops a command after too many conflicts, and one the server refuses", async () => {
    const { transport, synced } = await opened(1);
    const dropped: DroppedCommand[] = [];
    synced.onDropped((each) => dropped.push(each));
    synced.execute(rename(synced, "Village"));
    for (let i = 0; i < 4; i++) {
      transport.deliver({ type: "reject", uri: URI, transaction: transport.lastChange().transaction, reason: "conflict", diagnostics: [] });
    }
    expect(dropped.map((each) => each.reason)).toEqual(["retries"]);
    expect(root(synced).eGet("name")).toBe("City");
    expect(synced.pendingCount).toBe(0);

    synced.execute(rename(synced, "Hamlet"));
    transport.deliver({ type: "reject", uri: URI, transaction: transport.lastChange().transaction, reason: "validation", diagnostics: ["bad"] });
    expect(dropped.at(-1)).toEqual({ label: "Set", reason: "validation", diagnostics: ["bad"] });
    expect(root(synced).eGet("name")).toBe("City");
  });

  it("drops a pending command that can no longer execute after another client's change", async () => {
    const a = await opened(1);
    const b = await opened(1);
    const dropped: DroppedCommand[] = [];
    b.synced.onDropped((each) => dropped.push(each));
    b.synced.execute(rename(b.synced, "Village"));
    const first = b.transport.lastChange();
    // Removing the shelf from b's library only works while the shelf is there.
    const theShelf = shelf(b.synced);
    b.synced.execute(removeShelf(b.synced, theShelf));
    a.synced.execute(removeShelf(a.synced, shelf(a.synced)));
    b.transport.deliver({ type: "remote", uri: URI, version: 2, change: a.transport.lastChange().change, author: "client-1" });
    b.transport.deliver({ type: "ack", uri: URI, transaction: first.transaction, version: 3 });
    expect(dropped.map((each) => each.reason)).toEqual(["cannot-execute"]);
    expect(b.synced.pendingCount).toBe(0);
    expect((root(b.synced).eGet("shelves") as EList<EObject>).toArray()).toHaveLength(0);
    expect(root(b.synced).eGet("name")).toBe("Village");
  });

  it("reports server errors and refuses commands before the resource opens and after it closes", async () => {
    const transport = new ScriptedTransport();
    const errors: string[] = [];
    const client = new SyncClient(transport, librarySet(), { onError: (message) => errors.push(message) });
    void client.open(URI);
    const waiting = client.resourceSet.getResource(URI);
    expect(waiting).not.toBeNull();
    transport.deliver({ type: "error", message: "unknown metamodel: urn:x" });
    transport.deliver({ type: "ack", uri: "other.json", transaction: "t1", version: 1 });
    expect(errors).toEqual(["unknown metamodel: urn:x", "a ack message for a resource that is not open: other.json"]);

    const { transport: open, synced } = await opened(1);
    synced.close();
    expect(open.sent.at(-1)).toEqual({ type: "close", uri: URI });
    expect(() => synced.execute(rename(synced, "x"))).toThrow(/not open/);
  });
});
