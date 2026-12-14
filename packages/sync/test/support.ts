import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { create, globalRegistry, PackageRegistry, ResourceSet, type EClass, type EObject, type EPackage, type JsonValue } from "@sapwood/core";
import { loadTree, type TreeNode } from "../../core/test/conformance/tree.js";
import type { ServerMessage, Transport } from "../src/index.js";

const LIBRARY_JSON = fileURLToPath(new URL("../../../conformance/metamodels/library.json", import.meta.url));
export const LIBRARY_ECORE = fileURLToPath(new URL("../../../conformance/metamodels/library.ecore", import.meta.url));

const registry = new PackageRegistry(globalRegistry);
export const library: EPackage = loadTree(JSON.parse(readFileSync(LIBRARY_JSON, "utf8")) as TreeNode, registry);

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
  closed = false;

  send(text: string): void {
    this.sent.push(JSON.parse(text) as Record<string, JsonValue>);
  }

  onMessage(listener: (text: string) => void): void {
    this.#listener = listener;
  }

  close(): void {
    this.closed = true;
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
