import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  ETypedElement,
  globalRegistry,
  loadEmfJson,
  PackageRegistry,
  Resource,
  ResourceSet,
  type EClassifier,
  type EObject,
  type EPackage,
  type EStructuralFeature,
} from "@emf-sapwood/core";
import { loadXmi } from "@emf-sapwood/xmi";
import { writeGenerated } from "./ecore-file.js";
import { generate, type FeatureProperty, type GeneratedFile, type GenerateOptions } from "./generator.js";
import { GENMODEL_METAMODEL } from "./genmodel-metamodel.js";

/** The namespace URI of the GenModel metamodel. */
export const GENMODEL_NS_URI = "http://www.eclipse.org/emf/2002/GenModel";

let genModelRegistry: PackageRegistry | null = null;

/** A registry that holds the GenModel metamodel, read once from its embedded emfjson. */
function registryWithGenModel(): PackageRegistry {
  if (genModelRegistry === null) {
    const resource = new Resource(GENMODEL_NS_URI);
    loadEmfJson(resource, GENMODEL_METAMODEL);
    const pkg = resource.contents.get(0) as EPackage;
    // Its references to Ecore are read as proxies, and looked up before the package is frozen.
    for (const object of pkg.eAllContents()) {
      const uri = object instanceof ETypedElement ? (object.eType?.eProxyURI() ?? null) : null;
      const type = uri === null ? null : (globalRegistry.getEObject(uri.toString()) as EClassifier | null);
      if (type !== null) {
        object.eSet("eType", type);
      }
    }
    genModelRegistry = new PackageRegistry(globalRegistry);
    genModelRegistry.register(pkg);
  }
  return genModelRegistry;
}

/** What the generator takes from a genmodel: the packages to generate and the options for them. */
export interface GenModelInput {
  /** The genmodel's root object. */
  readonly genModel: EObject;
  /** The Ecore packages of the genmodel's top-level packages, in its order. */
  readonly packages: readonly EPackage[];
  /** The options the genmodel's settings give: `copyright`, `prefixes` and `featureProperties`. */
  readonly options: GenerateOptions;
}

/**
 * Reads a `.genmodel` file with the GenModel metamodel, and the `.ecore` files its packages are
 * for. Takes the model's `copyrightText`, each package's `prefix`, and each feature's `property`.
 * Into `resourceSet` when given, where an `.ecore` file already read is used as it is.
 */
export async function readGenModel(genModelPath: string, resourceSet: ResourceSet = new ResourceSet()): Promise<GenModelInput> {
  // In a resource set given, an .ecore file already read there is shared, not read again.
  if (resourceSet.packageRegistry.getEPackage(GENMODEL_NS_URI) === null) {
    resourceSet.packageRegistry.register(registryWithGenModel().getEPackage(GENMODEL_NS_URI) as EPackage);
  }
  const resource = resourceSet.createResource(pathToFileURL(resolve(genModelPath)).href);
  loadXmi(resource, new Uint8Array(await readFile(genModelPath)));
  const genModel = resource.contents.get(0);
  if (resource.contents.size !== 1 || genModel === undefined || genModel.eClass().name !== "GenModel") {
    throw new Error(`'${genModelPath}' must hold exactly one GenModel`);
  }
  const all = (g: EObject): EObject[] => [g, ...list(g, "nestedGenPackages").flatMap(all)];
  const genPackages = list(genModel, "genPackages");
  // The .ecore files the packages are in are read into the same resource set, so that every
  // reference from the genmodel into them resolves.
  for (const genPackage of genPackages.flatMap(all)) {
    const proxy = (genPackage.eGet("ecorePackage") as EObject | null)?.eProxyURI() ?? null;
    if (proxy === null) {
      continue;
    }
    const fileURI = proxy.trimFragment().toString();
    if (resourceSet.getResource(fileURI) === null) {
      const ecore = resourceSet.createResource(fileURI);
      loadXmi(ecore, new Uint8Array(await readFile(fileURLToPath(fileURI))));
    }
  }
  await resourceSet.resolveAll(resource);

  const prefixes = new Map<EPackage, string>();
  const featureProperties = new Map<EStructuralFeature, FeatureProperty>();
  const packages: EPackage[] = [];
  for (const genPackage of genPackages.flatMap(all)) {
    const pkg = genPackage.eGet("ecorePackage") as EPackage | null;
    if (pkg === null || pkg.eIsProxy()) {
      throw new Error(`a package of '${genModelPath}' names no .ecore package that could be read`);
    }
    if (genPackages.includes(genPackage)) {
      packages.push(pkg);
    }
    const prefix = genPackage.eGet("prefix") as string | null;
    if (prefix !== null && prefix !== "") {
      prefixes.set(pkg, prefix);
    }
    for (const genClass of list(genPackage, "genClasses")) {
      for (const genFeature of list(genClass, "genFeatures")) {
        const feature = genFeature.eGet("ecoreFeature") as EStructuralFeature | null;
        const property = genFeature.eGet("property") as { name: string | null } | null;
        if (feature !== null && !feature.eIsProxy() && property !== null) {
          featureProperties.set(feature, property.name as FeatureProperty);
        }
      }
    }
  }
  const copyright = genModel.eGet("copyrightText") as string | null;
  return {
    genModel,
    packages,
    options: { ...(copyright === null ? {} : { copyright }), prefixes, featureProperties },
  };
}

/**
 * Reads a `.genmodel` file and the `.ecore` files it names, generates TypeScript for each of its
 * top-level packages with the genmodel's settings, and writes the files into `outDir`. With more
 * than one top-level package, each goes into a folder of its name. `options` add to, and win
 * over, the genmodel's.
 */
export async function generateFromGenModel(genModelPath: string, outDir: string, options: GenerateOptions = {}): Promise<GeneratedFile[]> {
  const input = await readGenModel(genModelPath);
  const merged = { ...input.options, ...options };
  const all: GeneratedFile[] = [];
  for (const pkg of input.packages) {
    const files = generate(pkg, merged);
    const dir = input.packages.length === 1 ? outDir : resolve(outDir, pkg.name as string);
    await writeGenerated(files, dir);
    all.push(...files);
  }
  return all;
}

function list(object: EObject, feature: string): EObject[] {
  return [...(object.eGet(feature) as Iterable<EObject>)];
}
