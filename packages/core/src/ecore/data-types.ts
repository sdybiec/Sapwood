import type { EDataType, EEnum } from "./metaobjects.js";

// Phase 0 conversions, keyed by the data type's instance class name. Literal formats are checked
// against Java EMF in phase 2 (data type scenarios); until then only what the bootstrap and the
// first scenarios need is here.

const INTEGERS = new Set(["int", "short", "byte", "java.lang.Integer", "java.lang.Short", "java.lang.Byte"]);
const FLOATS = new Set(["float", "double", "java.lang.Float", "java.lang.Double"]);
const BIGINTS = new Set(["long", "java.lang.Long", "java.math.BigInteger"]);
const BOOLEANS = new Set(["boolean", "java.lang.Boolean"]);
const CHARS = new Set(["char", "java.lang.Character"]);

/** The value an unset attribute of this type reads as: Java's default for primitives, else null. */
export function intrinsicDefault(dataType: EDataType): unknown {
  if (isEnum(dataType)) {
    const first = dataType.eLiterals.size > 0 ? dataType.eLiterals.get(0) : null;
    return first;
  }
  switch (dataType.instanceClassName) {
    case "int":
    case "short":
    case "byte":
    case "float":
    case "double":
      return 0;
    case "long":
      return 0n;
    case "boolean":
      return false;
    case "char":
      return "\u0000";
    default:
      return null;
  }
}

/** Converts a literal, such as a default value literal, to a value of the data type. */
export function createFromString(dataType: EDataType, literal: string | null): unknown {
  if (literal === null) {
    return null;
  }
  if (isEnum(dataType)) {
    for (const enumLiteral of dataType.eLiterals) {
      if (enumLiteral.literal === literal || enumLiteral.name === literal) {
        return enumLiteral;
      }
    }
    return null;
  }
  const name = dataType.instanceClassName ?? "";
  if (INTEGERS.has(name) || FLOATS.has(name)) {
    return Number(literal);
  }
  if (BIGINTS.has(name)) {
    return BigInt(literal);
  }
  if (BOOLEANS.has(name)) {
    return literal === "true";
  }
  if (CHARS.has(name)) {
    return literal.charAt(0);
  }
  return literal;
}

/** How a data type's values are held in memory, by its instance class name. */
export type ValueKind = "enum" | "integer" | "float" | "bigint" | "boolean" | "char" | "date" | "bytes" | "other";

export function valueKind(dataType: EDataType): ValueKind {
  if (isEnum(dataType)) {
    return "enum";
  }
  const name = dataType.instanceClassName ?? "";
  if (INTEGERS.has(name)) {
    return "integer";
  }
  if (FLOATS.has(name)) {
    return "float";
  }
  if (BIGINTS.has(name)) {
    return "bigint";
  }
  if (BOOLEANS.has(name)) {
    return "boolean";
  }
  if (CHARS.has(name)) {
    return "char";
  }
  if (name === "java.util.Date") {
    return "date";
  }
  return name === "byte[]" ? "bytes" : "other";
}

function isEnum(dataType: EDataType): dataType is EEnum {
  return "eLiterals" in dataType;
}
