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
  await mkdir(outDir, { recursive: true });
  for (const file of files) {
    await mkdir(dirname(join(outDir, file.path)), { recursive: true });
    // A file of hand-written bodies is written only when it does not exist yet.
    await writeFile(join(outDir, file.path), file.contents, file.keep === true ? { flag: "wx" } : {}).catch((e: unknown) => {
      if (!(file.keep === true && (e as { code?: string }).code === "EEXIST")) {
        throw e;
      }
    });
  }
  return files;
}
