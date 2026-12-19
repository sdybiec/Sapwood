import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { Ajv2020 } from "ajv/dist/2020.js";

/*
 * The Sapwood Protocol's JSON Schema (docs/spec/protocol, ADR 0067). Tests check every message the
 * client sends, and every message the Java reference server sends and reads in end-to-end tests,
 * against it, so the schema cannot drift from either runtime.
 */
const folder = new URL("../../../docs/spec/protocol/", import.meta.url);
const load = (name: string): object => JSON.parse(readFileSync(fileURLToPath(new URL(name, folder)), "utf8")) as object;

const ajv = new Ajv2020({ allErrors: true, strict: true, allowUnionTypes: true });
ajv.addSchema(load("change-description.schema.json"));
const messages = ajv.compile(load("sapwood-protocol.schema.json"));
const change = ajv.getSchema("https://sapwood.dev/protocol/0.1/change-description.schema.json");

/** Why a message breaks the schema, or null when it fits. */
export function messageViolation(message: unknown): string | null {
  return messages(message) ? null : `${JSON.stringify(message).slice(0, 300)}: ${ajv.errorsText(messages.errors)}`;
}

/** Why a change description breaks the schema, or null when it fits. */
export function changeViolation(description: unknown): string | null {
  if (change === undefined) {
    throw new Error("the change description schema is missing");
  }
  return change(description) ? null : ajv.errorsText(change.errors);
}

/** Throws when a message breaks the schema. */
export function checkMessage(text: string): void {
  const violation = messageViolation(JSON.parse(text));
  if (violation !== null) {
    throw new Error(`not a Sapwood Protocol message: ${violation}`);
  }
}
