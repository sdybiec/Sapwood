import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { create, globalRegistry, PackageRegistry, ResourceSet, type EClass, type EObject, type EPackage, type JsonValue } from "@emf-sapwood/core";
import { loadTree, type TreeNode } from "../../core/test/conformance/tree.js";
import { loadXmi } from "../../xmi/src/index.js";
import type { ServerMessage, Transport } from "../src/index.js";
import { checkMessage } from "./protocol-schema.js";

const LIBRARY_JSON = fileURLToPath(new URL("../../../conformance/metamodels/library.json", import.meta.url));
export const LIBRARY_ECORE = fileURLToPath(new URL("../../../conformance/metamodels/library.ecore", import.meta.url));

const registry = new PackageRegistry(globalRegistry);
export const library: EPackage = loadTree(JSON.parse(readFileSync(LIBRARY_JSON, "utf8")) as TreeNode, registry);

const metamodels = new Map<string, EPackage>([["metamodels/library.ecore", library]]);

/** A conformance metamodel by its path in `conformance/`, such as `metamodels/validation.ecore`, loaded once. */
export function conformanceMetamodel(path: string): EPackage {
  let pkg = metamodels.get(path);
  if (pkg === undefined) {
    const json = fileURLToPath(new URL(`../../../conformance/${path.replace(/\.ecore$/, ".json")}`, import.meta.url));
    pkg = loadTree(JSON.parse(readFileSync(json, "utf8")) as TreeNode, registry);
    metamodels.set(path, pkg);
  }
  return pkg;
}

/** The file of a conformance metamodel, as the reference server loads it. */
export function conformanceEcore(path: string): string {
  return fileURLToPath(new URL(`../../../conformance/${path}`, import.meta.url));
}

/** A resource set that knows the library metamodel. */
export function librarySet(): ResourceSet {
  const resourceSet = new ResourceSet();
  resourceSet.packageRegistry.register(library);
  return resourceSet;
}

export function make(className: string, values: Record<string, unknown> = {}): EObject {
  const object = create(library.getEClassifier(className) as EClass);
  for (const [name, value] of Object.entries(values)) {
    object.eSet(name, value);
  }
  return object;
}

/** A transport the test plays the server on: it reads what the client sent and answers by hand. */
export class ScriptedTransport implements Transport {
  readonly sent: Record<string, JsonValue>[] = [];
  #listener: ((text: string) => void) | null = null;
  #closed: (() => void) | null = null;
  closed = false;

  send(text: string): void {
    checkMessage(text);
    this.sent.push(JSON.parse(text) as Record<string, JsonValue>);
  }

  onMessage(listener: (text: string) => void): void {
    this.#listener = listener;
  }

  onClose(listener: () => void): void {
    this.#closed = listener;
  }

  close(): void {
    this.closed = true;
  }

  /** The connection is lost: the client hears that it closed. */
  drop(): void {
    this.closed = true;
    this.#closed?.();
  }

  deliver(message: ServerMessage): void {
    this.#listener?.(JSON.stringify(message));
  }

  /** The last message sent, which must be a change. */
  lastChange(): { transaction: string; base: number; change: JsonValue } {
    const last = this.sent.at(-1) as { type: string; transaction: string; base: number; change: JsonValue };
    if (last.type !== "change") {
      throw new Error(`the last message is ${JSON.stringify(last)}`);
    }
    return last;
  }
}

/** The Shelf lineage the upgrade tests use (conformance/metamodels/evolution, ADR 0036). */
export const SHELF_MODELS = fileURLToPath(new URL("../../../conformance/metamodels/evolution", import.meta.url));
export const SHELF_V1 = "http://sapwood.dev/Shelf/1.0.0";
export const SHELF_V1_1 = "http://sapwood.dev/Shelf/1.1.0";
export const SHELF_V2 = "http://sapwood.dev/Shelf/2.0.0";

/**
 * Each Shelf version's package, read from its .ecore file. Its references to Ecore's data types
 * stay proxies until something needs them, which then resolves them in place.
 */
const shelfPackages = new Map<string, EPackage>();
for (const version of ["1.0.0", "1.1.0", "2.0.0"]) {
  const file = `${SHELF_MODELS}/model/sapwood.dev/Shelf/${version}/shelf.ecore`;
  const resourceSet = new ResourceSet();
  const resource = resourceSet.createResource(`file://${file}`);
  loadXmi(resource, new Uint8Array(readFileSync(file)));
  const pkg = resource.contents.get(0) as EPackage;
  shelfPackages.set(pkg.nsURI as string, pkg);
}

/** The package of one Shelf version, by its nsURI. */
export function shelfVersion(nsURI: string): EPackage {
  const pkg = shelfPackages.get(nsURI);
  if (pkg === undefined) {
    throw new Error(`not a Shelf version: ${nsURI}`);
  }
  return pkg;
}

/** A resource set that knows the given Shelf versions, by nsURI. */
export function shelfSet(...versions: string[]): ResourceSet {
  const resourceSet = new ResourceSet();
  for (const version of versions) {
    resourceSet.packageRegistry.register(shelfVersion(version));
  }
  return resourceSet;
}
