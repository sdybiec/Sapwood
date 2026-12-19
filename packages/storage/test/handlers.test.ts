import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { IDBFactory } from "fake-indexeddb";
import { create, EcorePackage, ResourceSet, URI, type EClass, type EObject, type URIHandler } from "@emf-sapwood/core";
import { HttpURIHandler, IndexedDBURIHandler, OPFSURIHandler } from "../src/index.js";
import { FakeDirectory } from "./fake-opfs.js";

// Storage is Sapwood's own design (docs/decisions/0007, 0050): Java EMF's input and output is
// synchronous and is not what the conformance suite records, so the handlers are held to one
// contract here. IndexedDB runs on fake-indexeddb and the Origin Private File System on an
// in-memory directory; docs/decisions/0050 records the run in Chromium.

const bytes = (text: string): Uint8Array => new TextEncoder().encode(text);
const text = (contents: Uint8Array): string => new TextDecoder().decode(contents);

/** A web server that keeps what is PUT to it, as a static file server with WebDAV-style writes would. */
function startServer(): Promise<{ server: Server; base: string; requests: string[] }> {
  const files = new Map<string, { body: Buffer; type: string | undefined }>();
  const requests: string[] = [];
  const server = createServer((request, response) => {
    const path = request.url ?? "/";
    requests.push(`${request.method} ${path} ${request.headers.authorization ?? ""}`.trim());
    if (path.startsWith("/forbidden")) {
      response.writeHead(403, "Forbidden").end();
      return;
    }
    const chunks: Buffer[] = [];
    request.on("data", (chunk: Buffer) => chunks.push(chunk));
    request.on("end", () => {
      const file = files.get(path);
      switch (request.method) {
        case "PUT":
          files.set(path, { body: Buffer.concat(chunks), type: request.headers["content-type"] });
          response.writeHead(204).end();
          return;
        case "GET":
        case "HEAD":
          if (file === undefined) {
            response.writeHead(404).end();
          } else {
            response.writeHead(200, file.type === undefined ? {} : { "content-type": file.type });
            response.end(request.method === "GET" ? file.body : undefined);
          }
          return;
        case "DELETE":
          response.writeHead(files.delete(path) ? 204 : 404).end();
          return;
        default:
          response.writeHead(405).end();
      }
    });
  });
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address() as AddressInfo;
      resolve({ server, base: `http://127.0.0.1:${port}`, requests });
    });
  });
}

let http: Awaited<ReturnType<typeof startServer>>;
beforeAll(async () => {
  http = await startServer();
});
afterAll(() => {
  http.server.close();
});

interface Case {
  readonly name: string;
  readonly handler: () => URIHandler;
  readonly uri: (path: string) => string;
  /** Whether the storage keeps the content type it is given. */
  readonly keepsContentType: boolean;
  /** Whether the handler can list a folder: http has no way to. */
  readonly canList: boolean;
}

const cases: Case[] = [
  {
    name: "http",
    handler: () => new HttpURIHandler(),
    uri: (path) => `${http.base}/${path}`,
    keepsContentType: true,
    canList: false,
  },
  {
    name: "IndexedDB",
    handler: () => new IndexedDBURIHandler({ indexedDB: new IDBFactory() }),
    uri: (path) => `idb:/${path}`,
    keepsContentType: true,
    canList: true,
  },
  {
    name: "Origin Private File System",
    handler: () => {
      const root = new FakeDirectory();
      return new OPFSURIHandler({ root: () => Promise.resolve(root as unknown as FileSystemDirectoryHandle) });
    },
    uri: (path) => `opfs:/${path}`,
    keepsContentType: false,
    canList: true,
  },
];

describe.each(cases)("$name handler", ({ handler: make, uri, keepsContentType, canList }) => {
  it("serves its own scheme only", () => {
    const handler = make();
    expect(handler.canHandle(URI.createURI(uri("a.json")))).toBe(true);
    expect(handler.canHandle(URI.createURI("mem:/a.json"))).toBe(false);
  });

  it("writes, reads, checks and deletes", async () => {
    const handler = make();
    const where = URI.createURI(uri("projects/a/library.json"));
    expect(await handler.exists(where)).toBe(false);
    await handler.write(where, bytes('{"a":1}'), "application/json");
    expect(await handler.exists(where)).toBe(true);
    const stored = await handler.read(where);
    expect(text(stored.contents)).toBe('{"a":1}');
    expect(stored.contentType ?? null).toBe(keepsContentType ? "application/json" : null);
    await handler.delete(where);
    expect(await handler.exists(where)).toBe(false);
  });

  it("replaces what is stored, and ignores a URI's fragment", async () => {
    const handler = make();
    await handler.write(URI.createURI(uri("b.json")), bytes("first, and longer"), "application/json");
    await handler.write(URI.createURI(uri("b.json#//@shelves.0")), bytes("second"), "application/json");
    expect(text((await handler.read(URI.createURI(uri("b.json")))).contents)).toBe("second");
  });

  it("keeps bytes as they were, and a copy of them", async () => {
    const handler = make();
    const original = new Uint8Array([0, 255, 128, 10, 13]);
    await handler.write(URI.createURI(uri("c.bin")), original);
    original[0] = 7;
    const first = await handler.read(URI.createURI(uri("c.bin")));
    expect([...first.contents]).toEqual([0, 255, 128, 10, 13]);
    first.contents[1] = 7;
    expect([...(await handler.read(URI.createURI(uri("c.bin")))).contents]).toEqual([0, 255, 128, 10, 13]);
  });

  it("rejects a read of nothing, and deletes nothing quietly", async () => {
    const handler = make();
    await expect(handler.read(URI.createURI(uri("missing/d.json")))).rejects.toThrow(/missing\/d\.json/);
    await expect(handler.delete(URI.createURI(uri("missing/d.json")))).resolves.toBeUndefined();
  });

  it("lists the files directly in a folder, or says it can't", async () => {
    const handler = make();
    if (handler.list === undefined) {
      expect(canList).toBe(false);
      return;
    }
    expect(canList).toBe(true);
    for (const path of ["shelf/b.xmi", "shelf/a.xmi", "shelf/notes/c.xmi", "shelves/d.xmi", "shelf.xmi"]) {
      await handler.write(URI.createURI(uri(path)), bytes(path));
    }
    const names = async (folder: string) => (await handler.list!(URI.createURI(uri(folder)))).map(String);
    expect(await names("shelf")).toEqual([uri("shelf/a.xmi"), uri("shelf/b.xmi")]);
    expect(await names("shelf/")).toEqual([uri("shelf/a.xmi"), uri("shelf/b.xmi")]);
    expect(await names("shelf/notes/")).toEqual([uri("shelf/notes/c.xmi")]);
    expect(await names("missing/")).toEqual([]);
    await handler.delete(URI.createURI(uri("shelf/a.xmi")));
    expect(await names("shelf/")).toEqual([uri("shelf/b.xmi")]);
    const listed = (await handler.list!(URI.createURI(uri("shelf/"))))[0]!;
    expect(text((await handler.read(listed)).contents)).toBe("shelf/b.xmi");
  });

  it("lists file names that need escaping as URIs it can read", async () => {
    const handler = make();
    if (handler.list === undefined) {
      return;
    }
    const where = URI.createURI(uri("odd/cover%20art.png"));
    await handler.write(where, bytes("png"));
    const [listed] = await handler.list(URI.createURI(uri("odd/")));
    expect(listed?.toString()).toBe(where.toString());
    expect(text((await handler.read(listed!)).contents)).toBe("png");
  });

  it("saves and loads a resource through a resource set", async () => {
    const handler = make();
    const eClass = (name: string): EClass => EcorePackage.getEClassifier(name) as EClass;
    const set = new ResourceSet();
    set.uriConverter.handlers.push(handler);
    const resource = set.createResource(uri("models/shop.json"));
    const pkg = create(eClass("EPackage"));
    pkg.eSet("name", "shop");
    pkg.eSet("nsURI", "http://example.com/shop");
    const product = create(eClass("EClass"));
    product.eSet("name", "Product");
    (pkg.eGet("eClassifiers") as { add(value: EObject): void }).add(product);
    resource.contents.add(pkg);
    await resource.save();

    const loaded = new ResourceSet();
    loaded.uriConverter.handlers.push(handler);
    const again = loaded.createResource(uri("models/shop.json"));
    await again.load();
    const root = again.contents.get(0);
    expect(root.eGet("name")).toBe("shop");
    expect((root.eGet("eClassifiers") as { get(index: number): EObject }).get(0).eGet("name")).toBe("Product");
  });
});

describe("http handler", () => {
  it("sends the headers it is given, from a function for each request", async () => {
    let token = 0;
    const handler = new HttpURIHandler({ headers: () => ({ authorization: `Bearer t${++token}` }) });
    await handler.write(URI.createURI(`${http.base}/auth.json`), bytes("{}"), "application/json");
    await handler.read(URI.createURI(`${http.base}/auth.json`));
    expect(http.requests.filter((request) => request.includes("/auth.json"))).toEqual([
      "PUT /auth.json Bearer t1",
      "GET /auth.json Bearer t2",
    ]);
  });

  it("rejects a status that is neither a success nor an absence, naming it", async () => {
    const handler = new HttpURIHandler();
    const where = URI.createURI(`${http.base}/forbidden/e.json`);
    await expect(handler.read(where)).rejects.toThrow("could not read 'http://127.0.0.1:");
    await expect(handler.read(where)).rejects.toThrow("HTTP 403 Forbidden");
    await expect(handler.exists(where)).rejects.toThrow("HTTP 403");
    await expect(handler.write(where, bytes("{}"))).rejects.toThrow("HTTP 403");
    await expect(handler.delete(where)).rejects.toThrow("HTTP 403");
  });

  it("serves the schemes it is given", () => {
    const handler = new HttpURIHandler({ schemes: ["https"] });
    expect(handler.canHandle(URI.createURI("https://example.com/a.json"))).toBe(true);
    expect(handler.canHandle(URI.createURI("http://example.com/a.json"))).toBe(false);
  });
});

describe("IndexedDB handler", () => {
  it("keeps contents across handlers on one database, apart from other stores", async () => {
    const factory = new IDBFactory();
    const first = new IndexedDBURIHandler({ indexedDB: factory });
    await first.write(URI.createURI("idb:/a.json"), bytes("kept"), "application/json");
    await first.close();
    const second = new IndexedDBURIHandler({ indexedDB: factory });
    expect(text((await second.read(URI.createURI("idb:/a.json"))).contents)).toBe("kept");
    const other = new IndexedDBURIHandler({ indexedDB: factory, databaseName: "other" });
    expect(await other.exists(URI.createURI("idb:/a.json"))).toBe(false);
  });

  it("serves URIs without a path, such as idb:library.json", async () => {
    const handler = new IndexedDBURIHandler({ indexedDB: new IDBFactory() });
    await handler.write(URI.createURI("idb:library.json"), bytes("x"));
    expect(await handler.exists(URI.createURI("idb:library.json"))).toBe(true);
    expect(await handler.exists(URI.createURI("idb:/library.json"))).toBe(false);
  });

  it("rejects when IndexedDB is not available", async () => {
    const saved = (globalThis as { indexedDB?: unknown }).indexedDB;
    delete (globalThis as { indexedDB?: unknown }).indexedDB;
    try {
      await expect(new IndexedDBURIHandler().exists(URI.createURI("idb:/a.json"))).rejects.toThrow(
        "IndexedDB is not available here",
      );
    } finally {
      if (saved !== undefined) {
        (globalThis as { indexedDB?: unknown }).indexedDB = saved;
      }
    }
  });
});

describe("Origin Private File System handler", () => {
  const handler = (root = new FakeDirectory()): OPFSURIHandler =>
    new OPFSURIHandler({ root: () => Promise.resolve(root as unknown as FileSystemDirectoryHandle) });

  it("makes directories for a path and decodes its segments", async () => {
    const root = new FakeDirectory();
    await handler(root).write(URI.createURI("opfs:/my%20projects/a/library.xmi"), bytes("<x/>"));
    expect(root.list()).toEqual(["my projects/a/library.xmi"]);
  });

  it("rejects a URI that names no file", async () => {
    for (const where of ["opfs:library.xmi", "opfs:/", "opfs:/a/", "opfs:/a/../b.xmi", "opfs://host/a.xmi", "opfs:/a//b.xmi"]) {
      await expect(handler().write(URI.createURI(where), bytes("x")), where).rejects.toThrow("does not name a file");
    }
  });

  it("finds nothing where a directory stands, or under a file", async () => {
    const files = handler();
    await files.write(URI.createURI("opfs:/a/b.xmi"), bytes("x"));
    expect(await files.exists(URI.createURI("opfs:/a"))).toBe(false);
    expect(await files.exists(URI.createURI("opfs:/a/b.xmi/c.xmi"))).toBe(false);
    await expect(files.delete(URI.createURI("opfs:/a/b.xmi/c.xmi"))).resolves.toBeUndefined();
  });

  it("rejects when the Origin Private File System is not available", async () => {
    await expect(new OPFSURIHandler().exists(URI.createURI("opfs:/a.xmi"))).rejects.toThrow(
      "the Origin Private File System is not available here",
    );
  });
});
