import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { ResourceSet, type EPackage } from "@sapwood/core";
import { loadXmi } from "@sapwood/xmi";
import { generate, type GeneratedFile, type GenerateOptions } from "./generator.js";

/** Reads the one package of an `.ecore` file. */
export async function readEcoreFile(ecorePath: string): Promise<EPackage> {
  const resource = new ResourceSet().createResource(pathToFileURL(resolve(ecorePath)).href);
  loadXmi(resource, new Uint8Array(await readFile(ecorePath)));
  if (resource.contents.size !== 1) {
    throw new Error(`'${ecorePath}' must hold exactly one package`);
  }
  return resource.contents.get(0) as EPackage;
}

/**
 * Reads an `.ecore` file, generates TypeScript for its package and writes the files into a
 * folder, which is created if needed. Returns the files written.
 */
export async function generateFromEcore(ecorePath: string, outDir: string, options: GenerateOptions = {}): Promise<GeneratedFile[]> {
  const files = generate(await readEcoreFile(ecorePath), options);
  await writeGenerated(files, outDir);
  return files;
}

/** Writes generated files into a folder, which is created if needed. */
export async function writeGenerated(files: GeneratedFile[], outDir: string): Promise<void> {
  await mkdir(outDir, { recursive: true });
  for (const file of files) {
    const path = join(outDir, file.path);
    await mkdir(dirname(path), { recursive: true });
    // A file of hand-written bodies is written only when it does not exist yet, and any other
    // file only when its contents change, so that watchers see no change where there is none.
    const existing = await readFile(path, "utf8").catch(() => null);
    if (existing === null || (file.keep !== true && existing !== file.contents)) {
      await writeFile(path, file.contents);
    }
  }
}
