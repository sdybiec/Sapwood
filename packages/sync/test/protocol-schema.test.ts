import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { PROTOCOL_VERSION } from "../src/index.js";
import { changeViolation, messageViolation } from "./protocol-schema.js";

const CHANGE = "http://www.eclipse.org/emf/2003/Change#//ChangeDescription";
const TRACES = fileURLToPath(new URL("../../../conformance/traces/", import.meta.url));

/** Every change description in a recorded trace: what Java EMF wrote with saveChange. */
function javaWritten(): { where: string; description: unknown }[] {
  const found: { where: string; description: unknown }[] = [];
  const visit = (value: unknown, where: string): void => {
    if (Array.isArray(value)) {
      value.forEach((each, i) => visit(each, `${where}[${String(i)}]`));
    } else if (value !== null && typeof value === "object") {
      if ((value as { eClass?: unknown }).eClass === CHANGE) {
        found.push({ where, description: value });
        return;
      }
      Object.entries(value).forEach(([key, each]) => visit(each, `${where}.${key}`));
    }
  };
  for (const folder of readdirSync(TRACES)) {
    for (const file of readdirSync(join(TRACES, folder)).filter((name) => name.endsWith(".json"))) {
      visit(JSON.parse(readFileSync(join(TRACES, folder, file), "utf8")), `${folder}/${file}`);
    }
  }
  return found;
}

describe("the protocol's JSON Schema", () => {
  it("accepts every change description Java EMF wrote in the conformance traces", () => {
    const written = javaWritten();
    expect(written.length).toBeGreaterThan(0);
    expect(written.map(({ where, description }) => [where, changeViolation(description)]).filter(([, violation]) => violation !== null)).toEqual([]);
  });

  it("takes an open only with a protocol version", () => {
    expect(messageViolation({ type: "open", uri: "a.json", protocol: PROTOCOL_VERSION })).toBeNull();
    expect(messageViolation({ type: "open", uri: "a.json", protocol: PROTOCOL_VERSION, version: 3, nsURI: "x", hash: "h" })).toBeNull();
    expect(messageViolation({ type: "open", uri: "a.json" })).not.toBeNull();
    expect(messageViolation({ type: "open", uri: "a.json", protocol: "0.1" })).not.toBeNull();
  });

  it("refuses unknown message types and properties", () => {
    expect(messageViolation({ type: "hello", uri: "a.json" })).not.toBeNull();
    expect(messageViolation({ type: "close", uri: "a.json", extra: 1 })).not.toBeNull();
    expect(messageViolation({ type: "reject", uri: "a.json", transaction: "t", reason: "busy", diagnostics: [] })).not.toBeNull();
  });

  it("checks the change description inside a change", () => {
    const change = { eClass: CHANGE, objectChanges: [{ key: { $ref: "a.json#//" }, value: [{ featureName: "name", dataValue: "x" }] }] };
    expect(messageViolation({ type: "change", uri: "a.json", transaction: "t", base: 0, change })).toBeNull();
    const wrong = { ...change, objectChanges: [{ key: { $ref: "a.json#//" }, value: [{ featureName: "name", set: true }] }] };
    expect(messageViolation({ type: "change", uri: "a.json", transaction: "t", base: 0, change: wrong })).not.toBeNull();
    expect(changeViolation({ eClass: "http://example.org#//Other" })).not.toBeNull();
  });
});
