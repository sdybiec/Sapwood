import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  create,
  createEmfJsonFormat,
  EcorePackage,
  globalRegistry,
  MemoryURIHandler,
  PackageRegistry,
  ResourceSet,
  SapwoodError,
  URI,
  type EAttribute,
  type EClass,
  type EDataType,
  type EFactory,
} from "../src/index.js";
import { loadTree, type TreeNode } from "./conformance/tree.js";

// What Java EMF writes in each zone is recorded in the `datatypes/dates-*` scenarios, which pass
// their zone as this option. These tests cover the option itself (docs/decisions/0028).

const path = fileURLToPath(new URL("../../../conformance/metamodels/catalog.json", import.meta.url));
const catalog = loadTree(JSON.parse(readFileSync(path, "utf8")) as TreeNode, new PackageRegistry(globalRegistry));
const factory = EcorePackage.eGet("eFactoryInstance") as EFactory;
const date = EcorePackage.getEClassifier("EDate") as EDataType;
const write = (instant: number, timeZone?: string): string | null =>
  factory.convertToString(date, new Date(instant), timeZone === undefined ? {} : { timeZone });
const read = (literal: string, timeZone?: string): number =>
  (factory.createFromString(date, literal, timeZone === undefined ? {} : { timeZone }) as Date).getTime();

const instant = Date.UTC(2026, 6, 15, 10, 0, 0);

describe("the timeZone option", () => {
  it("is UTC by default and under the names UTC, Z and GMT", () => {
    for (const zone of [undefined, "UTC", "Z", "GMT", "+00:00"]) {
      expect(write(instant, zone)).toBe("2026-07-15T10:00:00.000+0000");
      expect(read("2026-07-15T10:00:00", zone)).toBe(instant);
    }
  });

  it("takes a fixed offset in several spellings", () => {
    for (const zone of ["+05:30", "+0530", "GMT+05:30", "UTC+05:30"]) {
      expect(write(instant, zone)).toBe("2026-07-15T15:30:00.000+0530");
      expect(read("2026-07-15T15:30:00", zone)).toBe(instant);
    }
    expect(write(instant, "-03")).toBe("2026-07-15T07:00:00.000-0300");
  });

  it("follows a named zone's daylight saving", () => {
    expect(write(instant, "Europe/Berlin")).toBe("2026-07-15T12:00:00.000+0200");
    expect(write(Date.UTC(2026, 0, 15, 10), "Europe/Berlin")).toBe("2026-01-15T11:00:00.000+0100");
  });

  it("leaves a literal with an offset as the offset says", () => {
    expect(read("2026-07-15T10:00:00.000+0000", "Europe/Berlin")).toBe(instant);
  });

  it("writes literals that read back as the same instant in the same zone", () => {
    for (const zone of ["Europe/Berlin", "Australia/Lord_Howe", "America/Caracas", "+05:30"]) {
      for (let t = Date.UTC(2026, 0, 1); t < Date.UTC(2027, 0, 1); t += 7 * 3_600_000 + 15 * 60_000) {
        expect(read(write(t, zone) as string, zone), `${zone} ${new Date(t).toISOString()}`).toBe(t);
      }
    }
  });

  it("refuses a zone it does not know", () => {
    for (const zone of ["Mars/Olympus_Mons", "+25:00", "+01:60", "1"]) {
      expect(() => write(instant, zone)).toThrow(SapwoodError);
      expect(() => read("2026-07-15", zone)).toThrow(SapwoodError);
    }
  });
});

describe("createEmfJsonFormat", () => {
  it("writes and reads dates in its zone", async () => {
    const sample = catalog.getEClassifier("Sample") as EClass;
    const when = sample.getEStructuralFeature("when") as EAttribute;
    const pkg = catalog;

    const store = new MemoryURIHandler();
    const set = new ResourceSet();
    set.packageRegistry.register(pkg);
    set.uriConverter.handlers.push(store);
    const berlin = createEmfJsonFormat({ timeZone: "Europe/Berlin" });
    set.resourceFormats.register("json", berlin);
    const resource = set.createResource("mem:/a.json");
    const object = create(sample);
    object.eSet(when, new Date(instant));
    resource.contents.add(object);
    await resource.save();

    const text = new TextDecoder().decode((await store.read(URI.createURI("mem:/a.json"))).contents);
    expect(text).toContain('"when":"2026-07-15T12:00:00"');

    const again = new ResourceSet();
    again.packageRegistry.register(pkg);
    again.uriConverter.handlers.push(store);
    // A stored content type finds its format before the extension does.
    again.resourceFormats.registerContentType("application/json", berlin);
    const loaded = again.createResource("mem:/a.json");
    await loaded.load();
    expect((loaded.contents.get(0).eGet(when) as Date).getTime()).toBe(instant);
  });

  it("refuses a zone it does not know when it is made", () => {
    expect(() => createEmfJsonFormat({ timeZone: "Nowhere/Else" })).toThrow(SapwoodError);
  });
});
