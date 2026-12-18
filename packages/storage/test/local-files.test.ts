import { describe, expect, it } from "vitest";
import { create, EcorePackage, ResourceSet, URI, type EClass, type EObject } from "@emf-sapwood/core";
import { acceptAttribute, LocalFileHandler, type LocalFileHandle, type LocalFilePlatform } from "../src/index.js";

// Local files are Sapwood's own design (docs/decisions/0057). The browser's pickers, file
// handles, upload and download are stood in for here; docs/decisions/0057 records the run in
// Chromium with real file handles.

const bytes = (text: string): Uint8Array => new TextEncoder().encode(text);
const text = (contents: Uint8Array): string => new TextDecoder().decode(contents);

/** A file handle kept in memory, with the browser's permission states. */
class FakeHandle implements LocalFileHandle {
  readonly kind = "file";
  contents: Uint8Array;
  permission: PermissionState;
  answer: PermissionState;
  readonly asked: string[] = [];

  constructor(
    readonly name: string,
    contents = "",
    options: { permission?: PermissionState; answer?: PermissionState } = {},
  ) {
    this.contents = bytes(contents);
    this.permission = options.permission ?? "granted";
    this.answer = options.answer ?? "granted";
  }

  getFile(): Promise<Blob> {
    return Promise.resolve(new File([this.contents.slice()], this.name));
  }

  createWritable(): Promise<{
    write(data: Uint8Array): Promise<void>;
    close(): Promise<void>;
    abort(): Promise<void>;
  }> {
    let pending: Uint8Array | null = null;
    return Promise.resolve({
      write: (data: Uint8Array) => {
        pending = data.slice();
        return Promise.resolve();
      },
      close: () => {
        if (pending !== null) {
          this.contents = pending;
        }
        return Promise.resolve();
      },
      abort: () => Promise.resolve(),
    });
  }

  queryPermission(): Promise<PermissionState> {
    return Promise.resolve(this.permission);
  }

  requestPermission(descriptor: { mode: "read" | "readwrite" }): Promise<PermissionState> {
    this.asked.push(descriptor.mode);
    this.permission = this.answer;
    return Promise.resolve(this.answer);
  }
}

interface Downloaded {
  name: string;
  contents: string;
  contentType: string | null;
}

function platform(parts: Partial<LocalFilePlatform> = {}): {
  platform: Partial<LocalFilePlatform>;
  downloads: Downloaded[];
} {
  const downloads: Downloaded[] = [];
  return {
    downloads,
    platform: {
      upload: () => Promise.resolve(null),
      download: (name, contents, contentType) => downloads.push({ name, contents: text(contents), contentType }),
      ...parts,
    },
  };
}

const abort = (): Promise<never> => Promise.reject(new DOMException("cancelled", "AbortError"));

function shop(): EObject {
  const eClass = (name: string): EClass => EcorePackage.getEClassifier(name) as EClass;
  const pkg = create(eClass("EPackage"));
  pkg.eSet("name", "shop");
  pkg.eSet("nsURI", "http://example.com/shop");
  return pkg;
}

describe("local files with File System Access", () => {
  it("opens a picked file, saves it in place, and loads it again", async () => {
    const file = new FakeHandle("shop.json");
    const options: unknown[] = [];
    const { platform: parts } = platform({
      showOpenFilePicker: (given) => {
        options.push(given);
        return Promise.resolve([file]);
      },
      showSaveFilePicker: () => Promise.resolve(file),
    });
    const handler = new LocalFileHandler({ platform: parts });
    expect(handler.canSaveInPlace).toBe(true);

    const saved = await handler.saveAs({ suggestedName: "shop.json" });
    expect(saved?.toString()).toBe("local:/1/shop.json");
    const set = new ResourceSet();
    set.uriConverter.handlers.push(handler);
    const resource = set.createResource(saved!);
    resource.contents.add(shop());
    await resource.save();
    expect(text(file.contents)).toContain('"name":"shop"');

    const types = [{ description: "Shop", accept: { "application/json": [".json"] } }];
    const opened = await handler.open({ types });
    expect(opened?.toString()).toBe("local:/2/shop.json");
    expect(options).toEqual([{ multiple: false, types, excludeAcceptAllOption: false }]);
    const again = new ResourceSet();
    again.uriConverter.handlers.push(handler);
    const loaded = again.createResource(opened!);
    await loaded.load();
    expect(loaded.contents.get(0).eGet("name")).toBe("shop");
    expect(handler.handle(opened!)).toBe(file);
  });

  it("returns null when the user cancels a picker", async () => {
    const { platform: parts } = platform({ showOpenFilePicker: abort, showSaveFilePicker: abort });
    const handler = new LocalFileHandler({ platform: parts });
    expect(await handler.open()).toBeNull();
    expect(await handler.saveAs({ suggestedName: "a.xmi" })).toBeNull();
  });

  it("passes on a picker's other failures", async () => {
    const { platform: parts } = platform({
      showOpenFilePicker: () => Promise.reject(new DOMException("blocked", "SecurityError")),
    });
    await expect(new LocalFileHandler({ platform: parts }).open()).rejects.toThrow("blocked");
  });

  it("asks for permission when the browser has not given it, and rejects when it is refused", async () => {
    const { platform: parts } = platform();
    const handler = new LocalFileHandler({ platform: parts });
    const asked = new FakeHandle("a.json", "{}", { permission: "prompt" });
    const uri = handler.add(asked);
    await handler.write(uri, bytes("[1]"));
    expect(asked.asked).toEqual(["readwrite"]);
    expect(text(asked.contents)).toBe("[1]");

    const refused = new FakeHandle("b.json", "{}", { permission: "prompt", answer: "denied" });
    const other = handler.add(refused);
    await expect(handler.read(other)).rejects.toThrow(/permission to read 'b\.json' was not given/);
    await expect(handler.write(other, bytes("[2]"))).rejects.toThrow(/permission to write/);
    expect(text(refused.contents)).toBe("{}");
  });

  it("forgets a file on delete and leaves it as it is", async () => {
    const { platform: parts } = platform();
    const handler = new LocalFileHandler({ platform: parts });
    const file = new FakeHandle("a.json", "{}");
    const uri = handler.add(file);
    expect(await handler.exists(uri)).toBe(true);
    await handler.delete(uri);
    expect(await handler.exists(uri)).toBe(false);
    expect(text(file.contents)).toBe("{}");
    await expect(handler.read(uri)).rejects.toThrow(/names no file/);
  });
});

describe("local files with upload and download", () => {
  it("opens an uploaded file and saves it by downloading", async () => {
    const accepts: string[] = [];
    const { platform: parts, downloads } = platform({
      upload: (accept) => {
        accepts.push(accept);
        return Promise.resolve(new File(['{"eClass":"x"}'], "my shop.json", { type: "application/json" }));
      },
    });
    const handler = new LocalFileHandler({ platform: parts });
    expect(handler.canSaveInPlace).toBe(false);
    const uri = await handler.open({
      types: [{ accept: { "application/json": [".json"], "application/xmi": [".xmi", ".ecore"] } }],
    });
    expect(accepts).toEqual(["application/json,.json,application/xmi,.xmi,.ecore"]);
    expect(uri?.toString()).toBe("local:/1/my%20shop.json");
    expect(uri?.lastSegment && URI.decode(uri.lastSegment)).toBe("my shop.json");
    const stored = await handler.read(uri!);
    expect(text(stored.contents)).toBe('{"eClass":"x"}');
    expect(stored.contentType).toBe("application/json");
    expect(handler.handle(uri!)).toBeNull();

    await handler.write(uri!, bytes("[]"), "application/json");
    expect(downloads).toEqual([{ name: "my shop.json", contents: "[]", contentType: "application/json" }]);
  });

  it("returns null when the user cancels the upload", async () => {
    const { platform: parts } = platform();
    expect(await new LocalFileHandler({ platform: parts }).open()).toBeNull();
  });

  it("saves a new file by downloading it under the suggested name", async () => {
    const { platform: parts, downloads } = platform();
    const handler = new LocalFileHandler({ platform: parts });
    const uri = (await handler.saveAs({ suggestedName: "shop.json" }))!;
    expect(await handler.exists(uri)).toBe(false);
    await expect(handler.read(uri)).rejects.toThrow(/nothing is stored/);

    const set = new ResourceSet();
    set.uriConverter.handlers.push(handler);
    const resource = set.createResource(uri);
    resource.contents.add(shop());
    await resource.save();
    expect(await handler.exists(uri)).toBe(true);
    expect(downloads).toHaveLength(1);
    expect(downloads[0]!.name).toBe("shop.json");
    expect(downloads[0]!.contents).toContain('"name":"shop"');
  });

  it("names files by a scheme of its own, and refuses names that name no file", () => {
    const { platform: parts } = platform();
    const handler = new LocalFileHandler({ scheme: "Device", platform: parts });
    const uri = handler.add(new File([], "a.xmi"));
    expect(uri.toString()).toBe("device:/1/a.xmi");
    expect(handler.canHandle(URI.createURI("DEVICE:/1/a.xmi"))).toBe(true);
    expect(handler.canHandle(URI.createURI("local:/1/a.xmi"))).toBe(false);
    expect(() => handler.add(new File([], ".."))).toThrow(/not a file name/);
  });

  it("builds an empty accept attribute for no types", () => {
    expect(acceptAttribute(undefined)).toBe("");
  });
});
