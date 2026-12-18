import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { ResourceSet, type EList, type EObject, type EPackage, type Resource } from "@emf-sapwood/core";
import { loadXmi } from "@emf-sapwood/xmi";
import { generate, generateModel, type GeneratedFile, type GenerateOptions } from "./generator.js";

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
 * Reads the packages of several `.ecore` files that refer to each other, such as a model whose
 * classes extend classes of another file, into one resource set. References between the files
 * are resolved; references to anything else, Ecore's own types included, are left as read.
 */
export async function readEcoreFiles(ecorePaths: readonly string[]): Promise<EPackage[]> {
  const resourceSet = new ResourceSet();
  const packages: EPackage[] = [];
  for (const ecorePath of ecorePaths) {
    const resource = resourceSet.createResource(pathToFileURL(resolve(ecorePath)).href);
    loadXmi(resource, new Uint8Array(await readFile(ecorePath)));
    if (resource.contents.size !== 1) {
      throw new Error(`'${ecorePath}' must hold exactly one package`);
    }
    packages.push(resource.contents.get(0) as EPackage);
  }
  linkPackages(packages);
  return packages;
}

/**
 * Reads several `.ecore` files, the first the model's root package, generates TypeScript for
 * their packages as {@link generateModel} does and writes the files into a folder.
 */
export async function generateFromEcoreFiles(ecorePaths: readonly string[], outDir: string, options: GenerateOptions = {}): Promise<GeneratedFile[]> {
  const files = generateModel(await readEcoreFiles(ecorePaths), options);
  await writeGenerated(files, outDir);
  return files;
}

/** Resolves the references between the given packages' files that name a type or a supertype. */
export function linkPackages(packages: readonly EPackage[]): void {
  const byFile = new Map<string, EPackage>();
  for (const pkg of packages) {
    byFile.set((pkg.eResource() as Resource).uri.toString(), pkg);
  }
  for (const pkg of packages) {
    for (const object of pkg.eAllContents()) {
      for (const feature of ["eType", "eSuperTypes"] as const) {
        if (!object.eClass().getEStructuralFeature(feature)) {
          continue;
        }
        const value = object.eGet(feature) as EObject | EList<EObject> | null;
        const targets = value === null ? [] : "eProxyURI" in value ? [value] : [...value];
        for (const target of targets) {
          const uri = target.eProxyURI();
          const other = uri === null ? undefined : byFile.get(uri.trimFragment().toString());
          if (uri === null || other === undefined) {
            continue;
          }
          const resolved = (other.eResource() as Resource).getEObject(uri.fragment ?? "");
          if (resolved === null) {
            throw new Error(`'${uri.toString()}' names nothing in '${uri.trimFragment().toString()}'`);
          }
          if (feature === "eType") {
            object.eSet(feature, resolved);
          } else {
            const list = value as EList<EObject>;
            list.set(list.indexOf(target), resolved);
          }
        }
      }
    }
  }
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
