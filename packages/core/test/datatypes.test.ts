import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  create,
  Decimal,
  EcorePackage,
  globalRegistry,
  keepUnknownDataTypesAsText,
  PackageRegistry,
  SapwoodError,
  type EClass,
  type EDataType,
  type EFactory,
  type EList,
  type EObject,
} from "../src/index.js";
import { loadTree, type TreeNode } from "./conformance/tree.js";

// What Java EMF does is recorded in the datatypes scenarios. These tests cover Sapwood's own side
// (docs/decisions/0014): the Decimal type, registered conversions, and cases beyond the recordings.

const path = fileURLToPath(new URL("../../../conformance/metamodels/types.json", import.meta.url));
const types = loadTree(JSON.parse(readFileSync(path, "utf8")) as TreeNode, new PackageRegistry(globalRegistry));
const ecore = EcorePackage;
const ecoreFactory = ecore.eGet("eFactoryInstance") as EFactory;
const type = (name: string): EDataType => ecore.getEClassifier(name) as EDataType;
const read = (name: string, literal: string): unknown => ecoreFactory.createFromString(type(name), literal);
const write = (name: string, value: unknown): string | null => ecoreFactory.convertToString(type(name), value);

describe("Decimal", () => {
  it("keeps the digits a literal states", () => {
    const value = Decimal.parse("1.10");
    expect(value.unscaledValue).toBe(110n);
    expect(value.scale).toBe(2);
    expect(value.toString()).toBe("1.10");
    expect(value.equals(Decimal.parse("1.10"))).toBe(true);
    expect(value.equals(Decimal.parse("1.1"))).toBe(false);
    expect(value.toNumber()).toBe(1.1);
  });

  it("writes scientific notation for a negative scale or a small value", () => {
    expect(new Decimal(1n, -3).toString()).toBe("1E+3");
    expect(new Decimal(-123n, 9).toString()).toBe("-1.23E-7");
    expect(new Decimal(123n, 8).toString()).toBe("0.00000123");
    expect(new Decimal(0n, 0).toString()).toBe("0");
  });

  it("is immutable and refuses what is not a decimal", () => {
    expect(Object.isFrozen(Decimal.parse("1"))).toBe(true);
    for (const literal of ["", ".", "1e", " 1", "abc", "1E-2147483649"]) {
      expect(() => Decimal.parse(literal)).toThrow(SapwoodError);
    }
    expect(() => new Decimal(1n, 1.5)).toThrow(SapwoodError);
  });
});

describe("data type conversion", () => {
  it("reads EBigDecimal as a Decimal and checks instances", () => {
    const value = read("EBigDecimal", "12.50");
    expect(value).toBeInstanceOf(Decimal);
    expect(type("EBigDecimal").isInstance(value)).toBe(true);
    expect(type("EBigDecimal").isInstance(12.5)).toBe(false);
    expect(write("EBigDecimal", value)).toBe("12.50");
  });

  it("writes numbers the way Java does", () => {
    expect(write("EDouble", 1)).toBe("1.0");
    expect(write("EDouble", 1e21)).toBe("1.0E21");
    expect(write("EDouble", 0.001)).toBe("0.001");
    expect(write("EDouble", 0.00099)).toBe("9.9E-4");
    expect(write("EDouble", -0)).toBe("-0.0");
    expect(write("EFloat", Math.fround(0.1))).toBe("0.1");
    expect(write("EInt", 42)).toBe("42");
    expect(write("ELong", 42n)).toBe("42");
  });

  it("rounds a literal to single precision once, not twice", () => {
    // Just above the point halfway between two neighboring single-precision numbers: a double cannot
    // tell it from the halfway point, so rounding through a double would go down to the even neighbor.
    const below = 1 + 2 ** -22;
    const above = 1 + 3 * 2 ** -23;
    expect(read("EFloat", "1.00000029802322387695312501")).toBe(above);
    expect(read("EFloat", "1.000000298023223876953125")).toBe(below);
    expect(read("EFloat", "1.00000029802322387695312499")).toBe(below);
  });

  it("round-trips dates in UTC", () => {
    const date = new Date(Date.UTC(2024, 1, 29, 23, 59, 59, 7));
    expect(write("EDate", date)).toBe("2024-02-29T23:59:59.007+0000");
    expect(read("EDate", "2024-02-29T23:59:59.007+0000")).toEqual(date);
    expect(read("EDate", "2024-02-29T18:59:59.007-0500")).toEqual(date);
    for (const instant of [0, -1, 951782400000, -12219292800001, -62135769600000, 253402300799999]) {
      const literal = write("EDate", new Date(instant)) as string;
      expect((read("EDate", literal) as Date).getTime(), literal).toBe(instant);
    }
    expect(() => write("EDate", new Date(Number.NaN))).toThrow(SapwoodError);
  });

  it("refuses a data type it has no conversion for until one is registered", () => {
    const point = types.getEClassifier("TMissing") as EDataType;
    const factory = types.eGet("eFactoryInstance") as EFactory;

    expect(() => factory.createFromString(point, "1,2")).toThrow(SapwoodError);
    expect(factory.createFromString(point, null)).toBeNull();

    factory.setConversion(point, {
      createFromString: (literal) => literal.split(",").map(Number),
      convertToString: (value) => (value as number[]).join(","),
    });
    expect(factory.createFromString(point, "1,2")).toEqual([1, 2]);
    expect(factory.convertToString(point, [3, 4])).toBe("3,4");
    expect(factory.createFromString(point, null)).toBeNull();
    expect(factory.convertToString(point, null)).toBeNull();
    expect(() => ecoreFactory.setConversion(point, null)).toThrow(SapwoodError);

    factory.setConversion(point, null);
    expect(() => factory.createFromString(point, "1,2")).toThrow(SapwoodError);
  });
});

describe("keeping unknown data types as text (ADR 0059)", () => {
  it("gives only the types without a conversion the text conversion, and is undone like any other", () => {
    const factory = types.eGet("eFactoryInstance") as EFactory;
    const own = types.getEClassifier("TUuid") as EDataType;
    const custom = { createFromString: (l: string): unknown => l.toUpperCase(), convertToString: String };
    factory.setConversion(own, custom);
    const changed = keepUnknownDataTypesAsText(types);
    try {
      expect(changed.map((t) => t.name).sort()).toEqual(["TBytes", "TMissing", "TObject"]);
      const missing = types.getEClassifier("TMissing") as EDataType;
      expect(factory.createFromString(missing, "1,2")).toBe("1,2");
      expect(factory.convertToString(missing, "1,2")).toBe("1,2");
      expect(factory.createFromString(missing, null)).toBeNull();
      expect(factory.createFromString(own, "ab")).toBe("AB");
      expect(factory.createFromString(types.getEClassifier("TNone") as EDataType, "x")).toBeNull();
      expect(keepUnknownDataTypesAsText(types)).toEqual([]);
    } finally {
      for (const dataType of [...changed, own]) {
        factory.setConversion(dataType, null);
      }
    }
    expect(() => factory.createFromString(types.getEClassifier("TMissing") as EDataType, "1,2")).toThrow(SapwoodError);
  });
});

describe("single-precision values", () => {
  // datatypes/float-values records a single-valued EFloat attribute; lists hold their values the same way.
  const metaClass = (name: string): EClass => ecore.getEClassifier(name) as EClass;
  const eClass = create(metaClass("EClass"));
  eClass.eSet("name", "Measures");
  const attribute = (name: string, typeName: string, many: boolean): void => {
    const feature = create(metaClass("EAttribute"));
    feature.eSet("name", name);
    feature.eSet("eType", type(typeName));
    feature.eSet("upperBound", many ? -1 : 1);
    (eClass.eGet("eStructuralFeatures") as EList<EObject>).add(feature);
  };
  attribute("floats", "EFloat", true);
  attribute("boxed", "EFloatObject", false);
  attribute("doubles", "EDouble", true);
  const measures = (): EObject => create(eClass as unknown as EClass);

  it("rounds numbers added to or set in a list of floats", () => {
    const m = measures();
    const floats = m.eGet("floats") as EList<number>;
    floats.add(0.1);
    floats.addAt(0, 16777217);
    floats.addAll([1e40, 0.5]);
    expect(floats.toArray()).toEqual([16777216, Math.fround(0.1), Infinity, 0.5]);
    floats.set(3, 0.2);
    expect(floats.get(3)).toBe(Math.fround(0.2));
    m.eSet("floats", [0.3]);
    expect(floats.toArray()).toEqual([Math.fround(0.3)]);
  });

  it("rounds numbers set on an EFloatObject attribute, and leaves null and doubles alone", () => {
    const m = measures();
    m.eSet("boxed", 0.1);
    expect(m.eGet("boxed")).toBe(Math.fround(0.1));
    m.eSet("boxed", null);
    expect(m.eGet("boxed")).toBeNull();
    (m.eGet("doubles") as EList<number>).add(0.1);
    expect((m.eGet("doubles") as EList<number>).get(0)).toBe(0.1);
  });
});
