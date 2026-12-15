import { mkdtemp, readdir, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { PackageRegistry, globalRegistry, type EPackage } from "@sapwood/core";
import { describe, expect, it } from "vitest";
import { generate, generateFamily, readFamily } from "../src/index.js";
import { FAMILY, registerOlderVersions, VERSIONS } from "./generated/shelf/versions.js";
import { ShelfFeatures, shelfPackage } from "./generated/shelf/shelf-package.js";

const at = (path: string): string => fileURLToPath(new URL(path, import.meta.url));
// Written by Sapwood for Java (EvolutionManifest), so reading it checks that both runtimes agree on every hash.
const MANIFEST = at("../../../conformance/metamodels/evolution/shelf.evolution.json");
const OUT = at("./generated/shelf");

describe("a family generated from its evolution manifest", () => {
  it("is what the generator writes for the Shelf lineage", async () => {
    if (process.env["SAPWOOD_REGENERATE"] === "1") {
      await generateFamily(MANIFEST, OUT);
    }
    const { versions } = await readFamily(MANIFEST);
    const files = [...generate((versions[versions.length - 1] as { pkg: EPackage }).pkg)];
    const written = (await readdir(OUT)).filter((path) => path.endsWith(".ts"));
    expect(written.sort()).toEqual([...files.map((f) => f.path), "versions.ts"].sort());
    for (const file of files) {
      expect(await readFile(join(OUT, file.path), "utf8"), file.path).toBe(file.contents);
    }
    const scratch = await mkdtemp(join(tmpdir(), "sapwood-family-"));
    await generateFamily(MANIFEST, scratch);
    expect(await readFile(join(OUT, "versions.ts"), "utf8")).toBe(await readFile(join(scratch, "versions.ts"), "utf8"));
  });

  it("generates classes for the newest version only", () => {
    expect(shelfPackage.nsURI).toBe("http://sapwood.dev/Shelf/2.0.0");
    expect(ShelfFeatures.ITEM__LABEL.name).toBe("label");
  });

  it("lists every version, oldest first, with the manifest's hashes", async () => {
    const manifest = JSON.parse(await readFile(MANIFEST, "utf8")) as { versions: { nsURI: string; hash: string }[] };
    expect(FAMILY).toBe("Shelf");
    expect(VERSIONS.map((v) => v.version)).toEqual(["1.0.0", "1.1.0", "2.0.0"]);
    expect(VERSIONS.map((v) => [v.nsURI, v.hash])).toEqual(manifest.versions.map((v) => [v.nsURI, v.hash]));
  });

  it("registers the older versions, so that the registry knows the whole family", () => {
    const registry = new PackageRegistry(globalRegistry);
    const registered = registerOlderVersions(registry);
    expect(registered.map((p) => p.nsURI)).toEqual(["http://sapwood.dev/Shelf/1.0.0", "http://sapwood.dev/Shelf/1.1.0"]);
    expect(registry.versions("http://sapwood.dev/Shelf/2.0.0")).toEqual(VERSIONS.map((v) => v.nsURI));
    const item = registry.getEPackage("http://sapwood.dev/Shelf/1.1.0")?.getEClassifier("Item");
    expect(item?.eClass().name).toBe("EClass");
    expect(registerOlderVersions(registry)).toEqual([]);
  });

  it("refuses a version whose hash is not the manifest's", async () => {
    const dir = await mkdtemp(join(tmpdir(), "sapwood-family-"));
    const manifest = JSON.parse(await readFile(MANIFEST, "utf8")) as { versions: { ecore: string; hash: string }[] };
    for (const version of manifest.versions) {
      version.ecore = join(at("../../../conformance/metamodels/evolution"), version.ecore);
    }
    (manifest.versions[1] as { hash: string }).hash = "sha256:" + "0".repeat(64);
    const altered = join(dir, "shelf.evolution.json");
    await writeFile(altered, JSON.stringify(manifest));
    await expect(generateFamily(altered, join(dir, "out"))).rejects.toThrow(/Shelf 1\.1\.0: .* has the hash sha256:23dfc542/);
  });

  it("refuses a manifest of another format", async () => {
    const dir = await mkdtemp(join(tmpdir(), "sapwood-family-"));
    const path = join(dir, "m.json");
    await writeFile(path, JSON.stringify({ format: "other/1", family: "X", versions: [] }));
    await expect(readFamily(path)).rejects.toThrow(/not an evolution manifest/);
  });
});
