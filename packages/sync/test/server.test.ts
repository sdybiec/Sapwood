import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import type { EList, EObject, EStructuralFeature } from "@emf-sapwood/core";
import { AddCommand, RecordingCommand, SetCommand, type Command } from "@emf-sapwood/edit";
import { SyncClient, webSocketTransport, type DroppedCommand, type SyncedResource } from "../src/index.js";
import { openSocket, serverAvailable, serverViolations, startServer, type RunningServer } from "./reference-server.js";
import { librarySet, make } from "./support.js";

afterEach(() => {
  // Everything the server sent fits the protocol's schema (ADR 0067).
  expect(serverViolations.splice(0)).toEqual([]);
});

let server: RunningServer | null = null;
let port = 0;
let resources = 0;

async function connect(): Promise<SyncClient> {
  return new SyncClient(webSocketTransport(await openSocket(port)), librarySet());
}

/** A command that adds a root object to a resource. */
class AddRoot extends RecordingCommand {
  constructor(
    readonly synced: SyncedResource,
    readonly object: EObject,
  ) {
    super(null, "Add root");
  }
  protected prepare(): boolean {
    return true;
  }
  protected doExecute(): void {
    this.synced.resource.contents.add(this.object);
  }
}

const f = (object: EObject, name: string): EStructuralFeature => object.eClass().getEStructuralFeature(name) as EStructuralFeature;
const root = (synced: SyncedResource): EObject => synced.resource.contents.get(0);
const shelf = (synced: SyncedResource): EObject => (root(synced).eGet("shelves") as EList<EObject>).get(0);
const set = (object: () => EObject, feature: string, value: unknown) => (): Command => new SetCommand(null, object(), f(object(), feature), value);

/** Waits until every resource has no pending command and is at the server's latest version. */
async function settled(all: SyncedResource[]): Promise<void> {
  for (let i = 0; i < 200; i++) {
    await Promise.all(all.map((each) => each.whenSynced()));
    const versions = new Set(all.map((each) => each.version));
    if (versions.size === 1 && all.every((each) => each.pendingCount === 0)) {
      const latest = await open(all[0] as SyncedResource);
      if (latest.version === all[0]?.version) {
        return;
      }
    }
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  throw new Error(`the clients did not settle: ${all.map((each) => `${each.version}/${each.pendingCount}`).join(", ")}`);
}

/** Opens the resource of `synced` in a new client: what the server holds now. */
async function open(synced: SyncedResource): Promise<SyncedResource> {
  const client = await connect();
  const fresh = await client.open(synced.uri);
  client.close();
  return fresh;
}

/** Two clients on a new resource that holds a library with one shelf. */
async function twoClients(): Promise<[SyncedResource, SyncedResource]> {
  resources += 1;
  const uri = `lib${resources}.json`;
  const a = await (await connect()).open(uri);
  const library = make("Library", { name: "City" });
  (library.eGet("shelves") as EList<EObject>).add(make("Shelf", { label: "Fiction" }));
  a.execute(() => new AddRoot(a, library));
  await a.whenSynced();
  const b = await (await connect()).open(uri);
  return [a, b];
}

describe.skipIf(!serverAvailable)("Sync clients against the Java reference server", () => {
  beforeAll(async () => {
    server = await startServer();
    port = server.port;
  });
  afterAll(() => {
    server?.stop();
  });

  it("opens what another client made, with the same IDs", async () => {
    const [a, b] = await twoClients();
    expect(b.version).toBe(1);
    expect(b.document()).toEqual(a.document());
    expect(b.resource.getID(shelf(b))).toBe(a.resource.getID(shelf(a)));
  });

  it("sends changes to the other client, new objects with their IDs", async () => {
    const [a, b] = await twoClients();
    const book = make("Book", { title: "Dune", pages: 412 });
    a.execute(() => new AddCommand(null, shelf(a), f(shelf(a), "books"), [book]));
    a.execute(set(() => root(a), "name", "Town"));
    await settled([a, b]);
    expect(b.version).toBe(3);
    expect(root(b).eGet("name")).toBe("Town");
    const received = (shelf(b).eGet("books") as EList<EObject>).get(0);
    expect(received.eGet("title")).toBe("Dune");
    expect(b.resource.getID(received)).toBe(a.resource.getID(book));
    expect(b.document()).toEqual(a.document());
    expect((await open(a)).document()).toEqual(a.document());
  });

  it("applies concurrent changes to different features on both sides", async () => {
    const [a, b] = await twoClients();
    a.execute(set(() => root(a), "name", "Town"));
    b.execute(set(() => shelf(b), "label", "Novels"));
    b.execute(() => new AddCommand(null, shelf(b), f(shelf(b), "books"), [make("Book", { title: "Emma" })]));
    await settled([a, b]);
    expect(root(a).eGet("name")).toBe("Town");
    expect(shelf(a).eGet("label")).toBe("Novels");
    expect(b.document()).toEqual(a.document());
    expect((await open(a)).document()).toEqual(a.document());
  });

  it("rebases a command rejected as a conflict, so both sides end with the same model", async () => {
    const [a, b] = await twoClients();
    const dropped: DroppedCommand[] = [];
    a.onDropped((each) => dropped.push(each));
    b.onDropped((each) => dropped.push(each));
    a.execute(set(() => root(a), "name", "Town"));
    b.execute(set(() => root(b), "name", "Village"));
    await settled([a, b]);
    expect(dropped).toEqual([]);
    expect(a.version).toBe(3);
    expect(root(a).eGet("name")).toBe(root(b).eGet("name"));
    expect(b.document()).toEqual(a.document());
    expect((await open(a)).document()).toEqual(a.document());
  });

});
