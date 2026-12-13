import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { sapwoodCodegen } from "../src/index.js";

const library = fileURLToPath(new URL("../../../conformance/metamodels/library.ecore", import.meta.url));

describe("the build plugin", () => {
  let out = "";
  beforeEach(async () => {
    out = await mkdtemp(join(tmpdir(), "sapwood-plugin-"));
  });
  afterEach(async () => {
    await rm(out, { recursive: true, force: true });
  });

  it("generates each model when a build starts, and watches its .ecore file", async () => {
    const watched: string[] = [];
    const plugin = sapwoodCodegen({ models: [{ ecore: library, out }] });
    await plugin.buildStart.call({ addWatchFile: (id) => watched.push(id) });
    expect(await readFile(join(out, "Book.ts"), "utf8")).toContain("export class BookImpl");
    expect(watched).toEqual([library]);
  });

  it("leaves unchanged files alone, and rewrites changed ones", async () => {
    const plugin = sapwoodCodegen({ models: [{ ecore: library, out }] });
    await plugin.buildStart.call({});
    const before = (await stat(join(out, "Book.ts"))).mtimeMs;
    await writeFile(join(out, "Shelf.ts"), "// stale\n");
    await new Promise((done) => setTimeout(done, 20));
    await plugin.buildStart.call({});
    expect((await stat(join(out, "Book.ts"))).mtimeMs).toBe(before);
    expect(await readFile(join(out, "Shelf.ts"), "utf8")).toContain("export class ShelfImpl");
  });

  it("regenerates a model when the dev server sees its .ecore file change", async () => {
    const listeners: ((path: string) => void)[] = [];
    const added: string[] = [];
    const plugin = sapwoodCodegen({ models: [{ ecore: library, out }] });
    plugin.configureServer({
      watcher: {
        add: (paths) => added.push(...(typeof paths === "string" ? [paths] : paths)),
        on: (_event, listener) => listeners.push(listener),
      },
    });
    expect(added).toEqual([library]);
    listeners.forEach((listener) => listener("/elsewhere/other.ecore"));
    listeners.forEach((listener) => listener(library));
    await expect.poll(async () => readFile(join(out, "index.ts"), "utf8").catch(() => "")).toContain("LibraryFactory");
  });
});
