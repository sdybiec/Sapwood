import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { metamodelHash, ResourceSet, saveEmfJson, URI, type EPackage, type EStructuralFeature, type Resource } from "@emf-sapwood/core";
import { loadXmi } from "@emf-sapwood/xmi";
import { linkPackages, writeGenerated } from "./ecore-file.js";
import { generateModel, type FeatureProperty, type GeneratedFile, type GenerateOptions } from "./generator.js";
import { readGenModel, type GenModelInput } from "./genmodel.js";

/** The format of evolution manifest that this generator reads (ADR 0042). */
export const MANIFEST_FORMAT = "cambium-evolution-manifest/1";

/** One package of a model version, as an evolution manifest lists it. */
export interface ManifestPackage {
  /** The package's lineage in Cambium, such as `Person`. */
  readonly packageId: string;
  /** The package's own version, which a dependent package keeps across model versions. */
  readonly version: string;
  readonly nsURI: string;
  /** The package's `.ecore` file, relative to the manifest. A package has this or `genmodel`. */
  readonly ecore?: string;
  /**
   * A generated package's `.genmodel`, relative to the manifest: the package is the `.ecore` it
   * names, generated with its prefix, copyright text and feature settings (ADR 0043).
   */
  readonly genmodel?: string;
  /** The package's content hash (ADR 0038). */
  readonly hash: string;
}

/** The documents of a model version: their file extension and content type. */
export interface ManifestResource {
  readonly extension?: string;
  readonly contentType?: string;
}

/** One version of a model: its root package first, then the dependent packages declared for it. */
export interface ManifestModel {
  readonly version: string;
  readonly resource?: ManifestResource;
  readonly packages: readonly ManifestPackage[];
}

/** A model evolution's manifest, as Cambium's evolution writes it out. */
export interface EvolutionManifest {
  readonly format: string;
  readonly name: string;
  /** Oldest first. */
  readonly models: readonly ManifestModel[];
}

/** One package of an evolution, read from its `.ecore` file and checked against the manifest. */
export interface EvolutionPackage {
  readonly entry: ManifestPackage;
  readonly pkg: EPackage;
  /** The settings a `.genmodel` gives the package: its prefix, feature properties and copyright text. */
  readonly options: GenerateOptions;
}

/** One model version: its packages, read, root first. */
export interface EvolutionModel {
  readonly version: string;
  readonly resource?: ManifestResource;
  readonly packages: readonly EvolutionPackage[];
}

/**
 * Reads an evolution manifest and every package it lists, and checks each package's nsURI and
 * hash. A package that several model versions hold, such as a dependent package that did not
 * change, is read once.
 */
export async function readEvolution(manifestPath: string): Promise<{ manifest: EvolutionManifest; models: EvolutionModel[] }> {
  const manifest = JSON.parse(await readFile(manifestPath, "utf8")) as EvolutionManifest;
  if (manifest.format !== MANIFEST_FORMAT || !Array.isArray(manifest.models)) {
    throw new Error(`'${manifestPath}' is not an evolution manifest of the format ${MANIFEST_FORMAT}`);
  }
  if (manifest.models.length === 0) {
    throw new Error(`the manifest of ${manifest.name} lists no model version`);
  }
  // One resource set, so that a reference from one package's file to another's resolves.
  const resourceSet = new ResourceSet();
  const genModels = new Map<string, GenModelInput>();
  /**
   * Each entry's package and settings, by the file the entry names and, for a .genmodel, which can
   * hold several packages, the entry's nsURI as well.
   */
  const read = new Map<string, { pkg: EPackage; options: GenerateOptions }>();
  const fileOf = (entry: ManifestPackage): string => {
    const file = entry.genmodel ?? entry.ecore;
    if (file === undefined || (entry.genmodel !== undefined && entry.ecore !== undefined)) {
      throw new Error(`${manifest.name}: ${entry.packageId} ${entry.version} must name either an .ecore file or a .genmodel`);
    }
    return resolve(dirname(manifestPath), file);
  };
  const keyOf = (entry: ManifestPackage): string =>
    entry.genmodel === undefined ? `ecore:${fileOf(entry)}` : `genmodel:${fileOf(entry)}#${entry.nsURI}`;
  for (const model of manifest.models) {
    if (model.packages.length === 0) {
      throw new Error(`${manifest.name} ${model.version} lists no package`);
    }
    for (const entry of model.packages) {
      const key = keyOf(entry);
      if (read.has(key)) {
        continue;
      }
      const path = fileOf(entry);
      if (entry.genmodel !== undefined) {
        const input = genModels.get(path) ?? (await readGenModel(path, resourceSet));
        genModels.set(path, input);
        read.set(key, genModelPackage(input, entry, path));
        continue;
      }
      const uri = pathToFileURL(path).href;
      let resource = resourceSet.getResource(uri);
      if (resource === null) {
        resource = resourceSet.createResource(uri);
        loadXmi(resource, new Uint8Array(await readFile(path)));
      }
      const pkg = resource.contents.get(0) as EPackage | undefined;
      if (resource.contents.size !== 1 || pkg === undefined) {
        throw new Error(`'${path}' must hold exactly one package`);
      }
      read.set(key, { pkg, options: {} });
    }
  }
  linkPackages([...new Set([...read.values()].map((each) => each.pkg))]);
  const models: EvolutionModel[] = [];
  for (const model of manifest.models) {
    const packages: EvolutionPackage[] = [];
    for (const entry of model.packages) {
      const key = keyOf(entry);
      const path = fileOf(entry);
      const { pkg, options } = read.get(key) as { pkg: EPackage; options: GenerateOptions };
      const label = `${manifest.name} ${model.version}, ${entry.packageId} ${entry.version}`;
      if (pkg.nsURI !== entry.nsURI) {
        throw new Error(`${label}: the manifest says ${entry.nsURI}, but '${path}' is ${String(pkg.nsURI)}`);
      }
      const hash = await metamodelHash(pkg);
      if (hash !== entry.hash) {
        throw new Error(`${label}: '${path}' has the hash ${hash}, not the manifest's ${entry.hash}`);
      }
      packages.push({ entry, pkg, options });
    }
    models.push({ version: model.version, ...(model.resource === undefined ? {} : { resource: model.resource }), packages });
  }
  return { manifest, models };
}

/**
 * Resolves the references from one of the manifest's packages to another, such as a root
 * package's types from its dependent package, which are read as proxies naming the other's file.
 * Other references, such as to Ecore's data types, stay as they were read, so that they keep
 * naming their namespace URIs.
 */
/**
 * The package a `.genmodel` entry names, by its nsURI, with the `.genmodel`'s settings for that
 * package and the packages nested in it: a `.genmodel` can also hold the packages of others, such
 * as Cambium's Library holds Person, whose own entry's `.genmodel` gives theirs.
 */
function genModelPackage(input: GenModelInput, entry: ManifestPackage, path: string): { pkg: EPackage; options: GenerateOptions } {
  const pkg = input.packages.find((p) => p.nsURI === entry.nsURI);
  if (pkg === undefined) {
    throw new Error(`'${path}' has no top-level package ${entry.nsURI}`);
  }
  const inTree = (p: EPackage | null): boolean => {
    for (let at = p; at !== null; at = at.eContainer() as EPackage | null) {
      if (at === pkg) {
        return true;
      }
    }
    return false;
  };
  const prefixes = new Map([...(input.options.prefixes ?? new Map<EPackage, string>())].filter(([p]) => inTree(p)));
  const featureProperties = new Map(
    [...(input.options.featureProperties ?? new Map<EStructuralFeature, FeatureProperty>())].filter(([f]) => inTree(f.eContainingClass?.ePackage ?? null)),
  );
  const copyright = input.options.copyright;
  return { pkg, options: { ...(copyright === undefined ? {} : { copyright }), prefixes, featureProperties } };
}

/**
 * Generates the content of the one npm package for a model evolution (ADR 0042): typed classes
 * for the newest model version, its root package and its dependent packages, as
 * {@link generateModel} writes them, and `versions.ts`, which holds every package of every model
 * version as emfjson with its nsURI and hash, and registers the older ones for version detection.
 * Each package is checked against the manifest's hash first.
 */
export async function generateEvolution(manifestPath: string, outDir: string, options: GenerateOptions = {}): Promise<GeneratedFile[]> {
  const { manifest, models } = await readEvolution(manifestPath);
  const newest = models[models.length - 1] as EvolutionModel;
  // Each package keeps its own .genmodel's prefix and feature settings; the copyright text is the
  // root package's. Options given win over them.
  const prefixes = new Map<EPackage, string>();
  const featureProperties = new Map<EStructuralFeature, FeatureProperty>();
  for (const { options: own } of newest.packages) {
    own.prefixes?.forEach((prefix, p) => prefixes.set(p, prefix));
    own.featureProperties?.forEach((property, f) => featureProperties.set(f, property));
  }
  options.prefixes?.forEach((prefix, p) => prefixes.set(p, prefix));
  options.featureProperties?.forEach((property, f) => featureProperties.set(f, property));
  const copyright = options.copyright ?? newest.packages[0]?.options.copyright;
  const merged: GenerateOptions = { ...options, ...(copyright === undefined ? {} : { copyright }), prefixes, featureProperties };
  const files = [...generateModel(newest.packages.map((p) => p.pkg), merged), versionsFile(manifest, models, options)];
  await writeGenerated(files, outDir);
  return files;
}

function versionsFile(manifest: EvolutionManifest, models: EvolutionModel[], options: GenerateOptions): GeneratedFile {
  const core = options.coreModule ?? "@emf-sapwood/core";
  const packages = new Map<string, EvolutionPackage>();
  for (const model of models) {
    for (const p of model.packages) {
      packages.set(p.entry.nsURI, p);
    }
  }
  const lines: string[] = [];
  lines.push(`// Generated by @emf-sapwood/codegen from the evolution manifest of ${manifest.name}. Do not edit.`);
  lines.push("");
  lines.push(`import { defaultResourceFormats, ETypedElement, globalRegistry, loadEmfJson, Resource, versionOf, type EClassifier, type EPackage, type JsonValue, type PackageRegistry, type ResourceFormat, type ResourceFormatRegistry } from ${JSON.stringify(core)};`);
  lines.push("");
  lines.push("/** One package of the evolution: its lineage and version, nsURI, content hash and metamodel as emfjson. */");
  lines.push("export interface EvolutionPackage {");
  lines.push("  readonly packageId: string;");
  lines.push("  readonly version: string;");
  lines.push("  readonly nsURI: string;");
  lines.push("  readonly hash: string;");
  lines.push("  readonly metamodel: JsonValue;");
  lines.push("}");
  lines.push("");
  lines.push("/** One model version: its documents' file extension and content type, and the nsURIs of its packages, its root package first. */");
  lines.push("export interface ModelVersion {");
  lines.push("  readonly version: string;");
  lines.push("  readonly resource?: { readonly extension?: string; readonly contentType?: string };");
  lines.push("  readonly packages: readonly string[];");
  lines.push("}");
  lines.push("");
  lines.push(`/** The evolution's name, as its manifest gives it. */`);
  lines.push(`export const EVOLUTION = ${JSON.stringify(manifest.name)};`);
  lines.push("");
  lines.push("/** Every package of every model version, each once, by nsURI. */");
  lines.push("export const PACKAGES: ReadonlyMap<string, EvolutionPackage> = new Map([");
  for (const { entry, pkg } of packages.values()) {
    lines.push(`  [${JSON.stringify(entry.nsURI)}, {`);
    lines.push(`    packageId: ${JSON.stringify(entry.packageId)},`);
    lines.push(`    version: ${JSON.stringify(entry.version)},`);
    lines.push(`    nsURI: ${JSON.stringify(entry.nsURI)},`);
    lines.push(`    hash: ${JSON.stringify(entry.hash)},`);
    lines.push(`    metamodel: ${emfjson(pkg).replace(/\n/g, "\n    ")},`);
    lines.push("  }],");
  }
  lines.push("]);");
  lines.push("");
  lines.push("/** Every model version, oldest first. The classes in this package are for the last. */");
  lines.push("export const VERSIONS: readonly ModelVersion[] = [");
  for (const model of models) {
    const resource = model.resource === undefined ? "" : ` resource: ${JSON.stringify(model.resource)},`;
    lines.push(`  { version: ${JSON.stringify(model.version)},${resource} packages: ${JSON.stringify(model.packages.map((p) => p.entry.nsURI))} },`);
  }
  lines.push("];");
  lines.push("");
  lines.push("/**");
  lines.push(" * Registers the packages of every model version but the newest (whose packages this package's own");
  lines.push(" * modules register when they are imported), so that documents made with an older version are");
  lines.push(" * recognized as needing an upgrade. A package already registered is left as it is. A model's");
  lines.push(" * dependent packages are registered before its root package, which refers to them. Returns the");
  lines.push(" * packages registered.");
  lines.push(" */");
  lines.push("export function registerOlderVersions(registry: PackageRegistry = globalRegistry): EPackage[] {");
  lines.push("  const registered: EPackage[] = [];");
  lines.push("  for (const model of VERSIONS.slice(0, -1)) {");
  lines.push("    for (const nsURI of [...model.packages].reverse()) {");
  lines.push("      if (registry.getEPackage(nsURI) !== null) {");
  lines.push("        continue;");
  lines.push("      }");
  lines.push("      const resource = new Resource(nsURI);");
  lines.push("      loadEmfJson(resource, (PACKAGES.get(nsURI) as EvolutionPackage).metamodel);");
  lines.push("      const pkg = resource.contents.get(0) as EPackage;");
  lines.push("      // Types in other packages, such as Ecore's data types, are read as proxies and looked up first.");
  lines.push("      for (const object of pkg.eAllContents()) {");
  lines.push("        const uri = object instanceof ETypedElement ? (object.eType?.eProxyURI() ?? null) : null;");
  lines.push("        const type = uri === null ? null : (registry.getEObject(uri.toString()) as EClassifier | null);");
  lines.push("        if (type !== null) {");
  lines.push("          object.eSet(\"eType\", type);");
  lines.push("        }");
  lines.push("      }");
  lines.push("      registry.register(pkg);");
  lines.push("      registered.push(pkg);");
  lines.push("    }");
  lines.push("  }");
  lines.push("  return registered;");
  lines.push("}");
  lines.push("");
  lines.push("/**");
  lines.push(" * Declares that the application works with documents up to the newest model version, the one");
  lines.push(" * this package's classes are for: each of its packages is allowed up to its own version");
  lines.push(" * (`PackageRegistry.allowUpTo`), so `Resource.load` refuses a newer document, or reads it");
  lines.push(" * read-only with `readOnlyNewerVersions` once its metamodel is registered. With `requireNewest`,");
  lines.push(" * each package is also required at that version (`PackageRegistry.require`), so an older");
  lines.push(" * document is refused too, or read read-only with `readOnlyOlderVersions`. Packages whose");
  lines.push(" * namespace URI names no version are left out.");
  lines.push(" */");
  lines.push("export function allowUpToNewestVersion(registry: PackageRegistry = globalRegistry, options: { readonly requireNewest?: boolean } = {}): void {");
  lines.push("  for (const nsURI of (VERSIONS[VERSIONS.length - 1] as ModelVersion).packages) {");
  lines.push("    if (versionOf(nsURI) === null) {");
  lines.push("      continue;");
  lines.push("    }");
  lines.push("    registry.allowUpTo(nsURI);");
  lines.push("    if (options.requireNewest === true) {");
  lines.push("      registry.require(nsURI);");
  lines.push("    }");
  lines.push("  }");
  lines.push("}");
  lines.push("");
  lines.push("/**");
  lines.push(" * Registers `format` for the documents of every model version, by their file extensions and");
  lines.push(" * content types, so that a resource set reads and writes them with it. The format is the");
  lines.push(" * application's to give, such as `xmiFormat` from `@emf-sapwood/xmi`.");
  lines.push(" */");
  lines.push("export function registerDocuments(format: ResourceFormat, registry: ResourceFormatRegistry = defaultResourceFormats): void {");
  lines.push("  for (const { resource } of VERSIONS) {");
  lines.push("    if (resource?.extension !== undefined) {");
  lines.push("      registry.register(resource.extension, format);");
  lines.push("    }");
  lines.push("    if (resource?.contentType !== undefined) {");
  lines.push("      registry.registerContentType(resource.contentType, format);");
  lines.push("    }");
  lines.push("  }");
  lines.push("}");
  lines.push("");
  return { path: "versions.ts", contents: lines.join("\n") };
}

/** A package's metamodel as emfjson, saved as if every package's resource were at its nsURI. */
function emfjson(pkg: EPackage): string {
  const resource = pkg.eResource();
  if (resource === null) {
    throw new Error(`package '${String(pkg.name)}' is in no resource`);
  }
  const resources = [...(resource.resourceSet?.resources ?? [resource])];
  const uris = resources.map((r) => r.uri);
  for (const r of resources) {
    const root = r.contents.get(0) as EPackage | undefined;
    if (root?.nsURI != null) {
      r.uri = URI.createURI(root.nsURI);
    }
  }
  try {
    return JSON.stringify(saveEmfJson(resource), null, 2);
  } finally {
    resources.forEach((r, i) => {
      r.uri = uris[i] as URI;
    });
  }
}
