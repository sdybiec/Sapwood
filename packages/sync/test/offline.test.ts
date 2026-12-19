import { describe, expect, it } from "vitest";
import type { EList, EObject, EStructuralFeature, JsonValue } from "@emf-sapwood/core";
import { AddCommand, SetCommand, type Command } from "@emf-sapwood/edit";
import { PROTOCOL_VERSION, SyncClient, type DroppedCommand, type SyncedResource } from "../src/index.js";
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

async function opened(document: JsonValue, clientId?: string): Promise<{ client: SyncClient; transport: ScriptedTransport; synced: SyncedResource }> {
  const transport = new ScriptedTransport();
  const client = new SyncClient(transport, librarySet(), clientId === undefined ? {} : { clientId });
  const opening = client.open(URI);
  transport.deliver({ type: "snapshot", uri: URI, version: 1, document });
  return { client, transport, synced: await opening };
}

const root = (synced: SyncedResource): EObject => synced.resource.contents.get(0);
const shelf = (synced: SyncedResource): EObject => (root(synced).eGet("shelves") as EList<EObject>).get(0);
const f = (object: EObject, name: string): EStructuralFeature => object.eClass().getEStructuralFeature(name) as EStructuralFeature;
const rename = (synced: SyncedResource, name: string) => (): Command => new SetCommand(null, root(synced), f(root(synced), "name"), name);
const relabel = (synced: SyncedResource, label: string) => (): Command => new SetCommand(null, shelf(synced), f(shelf(synced), "label"), label);
const addBook = (synced: SyncedResource, title: string) => (): Command =>
  new AddCommand(null, shelf(synced), f(shelf(synced), "books"), [make("Book", { title })]);
const titles = (synced: SyncedResource): unknown[] => (shelf(synced).eGet("books") as EList<EObject>).toArray().map((book) => book.eGet("title"));
const changes = (transport: ScriptedTransport) => transport.sent.filter((message) => message.type === "change");

describe("offline replay", () => {
  it("queues commands while offline and sends them after the reconnect, on top of the server's changes", async () => {
    const document = await seed();
    const a = await opened(document);
    const b = await opened(document);
    b.transport.drop();
    expect(b.client.connected).toBe(false);
    expect(b.synced.execute(addBook(b.synced, "Emma"))).toBe(true);
    expect(titles(b.synced)).toEqual(["Emma"]);
    expect(changes(b.transport)).toHaveLength(0);

    a.synced.execute(rename(a.synced, "Town"));
    const fromA = a.transport.lastChange();

    const again = new ScriptedTransport();
    b.client.reconnect(again);
    expect(again.sent[0]).toEqual({ type: "open", uri: URI, protocol: PROTOCOL_VERSION, version: 1 });
    expect(changes(again)).toHaveLength(0);
    again.deliver({ type: "delta", uri: URI, version: 2, changes: [{ version: 2, change: fromA.change, transaction: fromA.transaction }] });
    expect(root(b.synced).eGet("name")).toBe("Town");
    expect(titles(b.synced)).toEqual(["Emma"]);
    const sent = again.lastChange();
    expect(sent.base).toBe(2);
    expect(JSON.stringify(sent.change)).toContain("Emma");
    const synchronized = b.synced.whenSynced();
    again.deliver({ type: "ack", uri: URI, transaction: sent.transaction, version: 3 });
    await synchronized;
    expect(b.synced.version).toBe(3);
  });

  it("recognizes its own change, taken before the connection was lost, by its transaction ID", async () => {
    const document = await seed();
    const b = await opened(document, "b");
    b.synced.execute(addBook(b.synced, "Emma"));
    const lost = b.transport.lastChange();
    expect(lost.transaction).toBe("b:1");
    b.transport.drop();
    b.synced.execute(relabel(b.synced, "Novels"));

    const again = new ScriptedTransport();
    b.client.reconnect(again);
    // The server applied the book before the connection was lost, so its history holds it.
    again.deliver({ type: "delta", uri: URI, version: 2, changes: [{ version: 2, change: lost.change, transaction: lost.transaction }] });
    expect(titles(b.synced)).toEqual(["Emma"]);
    expect(shelf(b.synced).eGet("label")).toBe("Novels");
    expect(b.synced.pendingCount).toBe(1);
    const sent = again.lastChange();
    expect(sent.base).toBe(2);
    expect(JSON.stringify(sent.change)).toContain("Novels");
    expect(JSON.stringify(sent.change)).not.toContain("Emma");
  });

  it("sends a change again that the server never got", async () => {
    const document = await seed();
    const b = await opened(document);
    b.synced.execute(rename(b.synced, "Town"));
    b.transport.drop();
    const again = new ScriptedTransport();
    b.client.reconnect(again);
    again.deliver({ type: "delta", uri: URI, version: 1, changes: [] });
    expect(root(b.synced).eGet("name")).toBe("Town");
    const sent = again.lastChange();
    expect(sent.base).toBe(1);
    expect(JSON.stringify(sent.change)).toContain("Town");
  });

  it("reports a change on its way as unconfirmed when the server answers with its whole document", async () => {
    const document = await seed();
    const b = await opened(document);
    const dropped: DroppedCommand[] = [];
    b.synced.onDropped((each) => dropped.push(each));
    b.synced.execute(rename(b.synced, "Town"));
    b.transport.drop();
    b.synced.execute(addBook(b.synced, "Emma"));
    const again = new ScriptedTransport();
    b.client.reconnect(again);
    // The server lost the history since version 1, so it cannot say whether it has the rename.
    again.deliver({ type: "snapshot", uri: URI, version: 5, document });
    expect(dropped).toEqual([{ label: "Set", reason: "unconfirmed", diagnostics: [] }]);
    expect(root(b.synced).eGet("name")).toBe("City");
    expect(titles(b.synced)).toEqual(["Emma"]);
    expect(again.lastChange().base).toBe(5);
  });

  it("works offline after disconnect, and opens a resource it was still opening once reconnected", async () => {
    const document = await seed();
    const transport = new ScriptedTransport();
    const client = new SyncClient(transport, librarySet());
    const opening = client.open(URI);
    client.disconnect();
    expect(transport.closed).toBe(true);
    client.reconnect(new ScriptedTransport());
    expect(() => client.reconnect(new ScriptedTransport())).toThrow(/connected/);
    client.disconnect();
    const again = new ScriptedTransport();
    client.reconnect(again);
    expect(again.sent).toEqual([{ type: "open", uri: URI, protocol: PROTOCOL_VERSION }]);
    again.deliver({ type: "snapshot", uri: URI, version: 1, document });
    expect(root(await opening).eGet("name")).toBe("City");
  });

  it("ignores messages from a connection it no longer uses", async () => {
    const document = await seed();
    const b = await opened(document);
    b.transport.drop();
    b.client.reconnect(new ScriptedTransport());
    b.transport.deliver({ type: "remote", uri: URI, version: 2, change: [], author: "x" });
    expect(b.synced.version).toBe(1);
  });
});
