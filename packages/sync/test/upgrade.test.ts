import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { metamodelHash, type EList, type EObject, type EStructuralFeature, type JsonValue } from "@emf-sapwood/core";
import { SetCommand, type Command } from "@emf-sapwood/edit";
import { PROTOCOL_VERSION, SyncClient, UpgradeRequired, webSocketTransport, type SyncedResource } from "../src/index.js";
import { openSocket, serverAvailable, serverViolations, startServer, type RunningServer } from "./reference-server.js";
import { ScriptedTransport, SHELF_MODELS, SHELF_V1, SHELF_V1_1, SHELF_V2, shelfSet, shelfVersion } from "./support.js";

afterEach(() => {
  // Everything the server sent fits the protocol's schema (ADR 0067).
  expect(serverViolations.splice(0)).toEqual([]);
});

const URI = "shelf.json";
const OLD_DOCUMENT = {
  eClass: `${SHELF_V1}#//Shelf`,
  "@id": "s1",
  name: "Fiction",
  items: [
    { "@id": "i1", title: "Emma" },
    { "@id": "i2", title: "Persuasion" },
  ],
};
const NEW_DOCUMENT = {
  eClass: `${SHELF_V2}#//Shelf`,
  "@id": "s1",
  name: "Fiction",
  items: [
    { "@id": "i1", label: "Emma" },
    { "@id": "i2", label: "Persuasion" },
  ],
};

const root = (synced: SyncedResource): EObject => synced.resource.contents.get(0);
const items = (synced: SyncedResource): EList<EObject> => root(synced).eGet("items") as EList<EObject>;
/** Sets a feature of the shelf, found by name, so the command can be made again on an upgraded model. */
const setName = (synced: SyncedResource, value: string) => (): Command =>
  new SetCommand(null, root(synced), root(synced).eClass().getEStructuralFeature("name") as EStructuralFeature, value);

describe("upgrades, scripted", () => {
  it("rejects an open the server answers with upgrade-required", async () => {
    const transport = new ScriptedTransport();
    const client = new SyncClient(transport, shelfSet(SHELF_V1, SHELF_V2));
    const opening = client.open(URI, { nsURI: SHELF_V1 });
    transport.deliver({ type: "upgrade-required", uri: URI, nsURI: SHELF_V2 });
    const error = await opening.catch((e: unknown) => e);
    expect(error).toBeInstanceOf(UpgradeRequired);
    expect((error as UpgradeRequired).nsURI).toBe(SHELF_V2);
    // The client can open it again, at the newer version.
    const again = client.open(URI, { nsURI: SHELF_V2 });
    // The open carries the hash of the package registered at that nsURI, once it is worked out.
    const hash = await metamodelHash(shelfVersion(SHELF_V2));
    await vi.waitFor(() => expect(transport.sent.at(-1)).toEqual({ type: "open", uri: URI, protocol: PROTOCOL_VERSION, nsURI: SHELF_V2, hash }));
    transport.deliver({ type: "snapshot", uri: URI, version: 1, document: NEW_DOCUMENT });
    expect((await again).version).toBe(1);
  });

  it("sends the hash it is given rather than the registered package's", () => {
    const transport = new ScriptedTransport();
    const client = new SyncClient(transport, shelfSet(SHELF_V1));
    void client.open(URI, { nsURI: SHELF_V1, hash: "sha256:given" });
    expect(transport.sent.at(-1)).toEqual({ type: "open", uri: URI, protocol: PROTOCOL_VERSION, nsURI: SHELF_V1, hash: "sha256:given" });
  });

  it("rejects an open the server answers with an error about it", async () => {
    const transport = new ScriptedTransport();
    const client = new SyncClient(transport, shelfSet(SHELF_V1));
    const opening = client.open(URI, { nsURI: SHELF_V1 });
    transport.deliver({ type: "error", uri: URI, message: "unknown metamodel" });
    await expect(opening).rejects.toThrow("unknown metamodel");
  });

  it("opens again at the upgraded version and re-executes pending commands on it", async () => {
    const transport = new ScriptedTransport();
    const client = new SyncClient(transport, shelfSet(SHELF_V1, SHELF_V2));
    const opening = client.open(URI, { nsURI: SHELF_V1 });
    await vi.waitFor(() => expect(transport.sent.at(-1)).toMatchObject({ type: "open", nsURI: SHELF_V1 }));
    transport.deliver({ type: "snapshot", uri: URI, version: 3, document: OLD_DOCUMENT });
    const synced = await opening;
    const heard: string[] = [];
    synced.onUpgradeRequired((nsURI) => heard.push(nsURI));

    expect(synced.execute(setName(synced, "Novels"))).toBe(true);
    expect(transport.lastChange().base).toBe(3);
    const sentBefore = transport.sent.length;

    // Another client upgraded the document; the change on its way is lost with the subscription.
    transport.deliver({ type: "upgrade-required", uri: URI, nsURI: SHELF_V2 });
    expect(heard).toEqual([SHELF_V2]);
    const hash = await metamodelHash(shelfVersion(SHELF_V2));
    await vi.waitFor(() => expect(transport.sent.at(-1)).toEqual({ type: "open", uri: URI, protocol: PROTOCOL_VERSION, nsURI: SHELF_V2, hash }));
    expect(transport.sent.length).toBe(sentBefore + 1);
    // The server refuses the lost change; the client doesn't drop the command for it.
    transport.deliver({ type: "reject", uri: URI, transaction: "t1", reason: "permission", diagnostics: [] });
    expect(synced.pendingCount).toBe(1);

    transport.deliver({ type: "snapshot", uri: URI, version: 4, document: NEW_DOCUMENT });
    expect(root(synced).eClass().ePackage?.nsURI).toBe(SHELF_V2);
    expect(root(synced).eGet("name")).toBe("Novels");
    expect(items(synced).get(0).eGet("label")).toBe("Emma");
    const resent = transport.lastChange();
    expect(resent.base).toBe(4);
    transport.deliver({ type: "ack", uri: URI, transaction: (transport.sent.at(-1) as { transaction: string }).transaction, version: 5 });
    await synced.whenSynced();
    expect(synced.version).toBe(5);
  });

  it("stops following a resource whose new version it does not know", async () => {
    const transport = new ScriptedTransport();
    const client = new SyncClient(transport, shelfSet(SHELF_V1));
    const opening = client.open(URI, { nsURI: SHELF_V1 });
    transport.deliver({ type: "snapshot", uri: URI, version: 0, document: OLD_DOCUMENT });
    const synced = await opening;
    const heard: string[] = [];
    synced.onUpgradeRequired((nsURI) => heard.push(nsURI));
    const sent = transport.sent.length;
    transport.deliver({ type: "upgrade-required", uri: URI, nsURI: SHELF_V2 });
    expect(heard).toEqual([SHELF_V2]);
    expect(transport.sent.length).toBe(sent);
    expect(() => synced.execute(setName(synced, "x"))).toThrow("not open");
  });
});

describe.skipIf(!serverAvailable)("upgrades against the reference server", () => {
  let server: RunningServer | null = null;
  let port = 0;

  beforeAll(async () => {
    const dir = mkdtempSync(join(tmpdir(), "sapwood-upgrade-"));
    const file = join(dir, "shelf.json");
    writeFileSync(file, JSON.stringify(OLD_DOCUMENT));
    server = await startServer([], ["--evolution", "dev.sapwood.server.ShelfEvolution", SHELF_MODELS, "--document", URI, file]);
    port = server.port;
  }, 60_000);

  afterAll(() => server?.stop());

  async function connect(...versions: string[]): Promise<SyncClient> {
    return new SyncClient(webSocketTransport(await openSocket(port)), shelfSet(...versions));
  }

  it("upgrades a document the client sends, keeping IDs, and leaves the server's alone", async () => {
    const client = await connect();
    const upgraded = await client.upgradeDocument(OLD_DOCUMENT as JsonValue, { target: SHELF_V1_1 });
    expect(upgraded.nsURI).toBe(SHELF_V1_1);
    expect(upgraded.report.steps).toEqual([{ from: SHELF_V1, to: SHELF_V1_1 }]);
    expect((upgraded.document as { items: { "@id": string; title: string }[] }).items[0]).toEqual({ "@id": "i1", title: "Emma" });
    await expect(client.upgradeDocument(OLD_DOCUMENT as JsonValue, { target: "http://sapwood.dev/Shelf/9.0.0" })).rejects.toThrow();
    client.close();
  });

  it("the server refuses an open whose metamodel hash differs from its own", async () => {
    const client = await connect(SHELF_V1);
    await expect(client.open(URI, { nsURI: SHELF_V1, hash: "sha256:altered" })).rejects.toThrow("metamodel hash mismatch");
    client.close();
  });

  it("an older client is told to upgrade; an upgrade by one client reaches the others", async () => {
    // A client at 1.0.0 opens the server's 1.0.0 document.
    const old = await connect(SHELF_V1, SHELF_V2);
    const a = await old.open(URI, { nsURI: SHELF_V1 });
    expect(root(a).eGet("name")).toBe("Fiction");
    const reopened = new Promise<string>((resolve) => a.onUpgradeRequired(resolve));

    // Another client upgrades it to the newest version.
    const upgrader = await connect(SHELF_V2);
    const { resource: b, report } = await upgrader.upgrade(URI);
    expect(report.steps.map((step) => step.to)).toEqual([SHELF_V1_1, SHELF_V2]);
    expect(report.problems).toEqual([]);
    expect(root(b).eClass().ePackage?.nsURI).toBe(SHELF_V2);
    expect(items(b).get(0).eGet("label")).toBe("Emma");
    expect(b.resource.getID(items(b).get(0))).toBe("i1");

    // The first client hears of it and opens the document again at 2.0.0.
    expect(await reopened).toBe(SHELF_V2);
    for (let i = 0; i < 100 && root(a).eClass().ePackage?.nsURI !== SHELF_V2; i++) {
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    expect(root(a).eClass().ePackage?.nsURI).toBe(SHELF_V2);
    expect(a.version).toBe(b.version);

    // Both follow the upgraded document: a change from one reaches the other.
    const remote = new Promise<void>((resolve) => b.onRemote(() => resolve()));
    expect(a.execute(setName(a, "Novels"))).toBe(true);
    await a.whenSynced();
    await remote;
    expect(root(b).eGet("name")).toBe("Novels");
    expect(b.document()).toEqual(a.document());

    // A third client still at 1.0.0 is told the document's version.
    const late = await connect(SHELF_V1);
    const error = await late.open(URI, { nsURI: SHELF_V1 }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(UpgradeRequired);
    expect((error as UpgradeRequired).nsURI).toBe(SHELF_V2);
    for (const client of [old, upgrader, late]) {
      client.close();
    }
  });
});
