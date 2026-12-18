// The packages of Sapwood for TypeScript, in the order they are published: each one after the
// packages it depends on. check-packages.mjs fails if this list and the workspace disagree.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

export const root = fileURLToPath(new URL("../../", import.meta.url));

export const publishOrder = [
  "core",
  "xmi",
  "change",
  "storage",
  "validation",
  "signals",
  "edit",
  "jsonforms",
  "modelhub",
  "codegen",
  "sync",
  "react",
];

export const scope = "@emf-sapwood";

export function manifestPath(folder) {
  return `${root}packages/${folder}/package.json`;
}

export function readManifest(folder) {
  return JSON.parse(readFileSync(manifestPath(folder), "utf8"));
}
