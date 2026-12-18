import { Decimal } from "../decimal.js";
import { illegalArgument, indexOutOfBounds } from "../errors.js";
import { type ConversionOptions, offsetLiteral, type Zone, zoneOf } from "../time-zone.js";
import type { EAttribute, EDataType, EEnum, EStructuralFeature } from "./metaobjects.js";

// Conversion between literals and values for the data types the runtime knows, checked against Java
// EMF in the `datatypes` scenarios (ADR 0014). A data type converts by its instance class name; a few
// of Ecore's own data types have rules of their own.

const ECORE_NS_URI = "http://www.eclipse.org/emf/2002/Ecore";

/** How a data type's values are held in memory. */
export type ValueKind =
  | "enum"
  | "integer"
  | "float"
  | "bigint"
  | "decimal"
  | "boolean"
  | "char"
  | "string"
  | "date"
  | "bytes"
  | "other";

interface Range {
  readonly min: bigint;
  readonly max: bigint;
}

const INT: Range = { min: -(2n ** 31n), max: 2n ** 31n - 1n };
const SHORT: Range = { min: -(2n ** 15n), max: 2n ** 15n - 1n };
const BYTE: Range = { min: -(2n ** 7n), max: 2n ** 7n - 1n };
const LONG: Range = { min: -(2n ** 63n), max: 2n ** 63n - 1n };

const INTEGERS = new Map<string, Range>([
  ["int", INT],
  ["java.lang.Integer", INT],
  ["short", SHORT],
  ["java.lang.Short", SHORT],
  ["byte", BYTE],
  ["java.lang.Byte", BYTE],
]);
const LONGS = new Set(["long", "java.lang.Long"]);
const DOUBLES = new Set(["double", "java.lang.Double"]);
const SINGLES = new Set(["float", "java.lang.Float"]);
const BOOLEANS = new Set(["boolean", "java.lang.Boolean"]);
const CHARS = new Set(["char", "java.lang.Character"]);

export function valueKind(dataType: EDataType): ValueKind {
  if (isEnum(dataType)) {
    return "enum";
  }
  const name = dataType.instanceClassName ?? "";
  if (INTEGERS.has(name)) {
    return "integer";
  }
  if (DOUBLES.has(name) || SINGLES.has(name)) {
    return "float";
  }
  if (LONGS.has(name) || name === "java.math.BigInteger") {
    return "bigint";
  }
  if (name === "java.math.BigDecimal") {
    return "decimal";
  }
  if (BOOLEANS.has(name)) {
    return "boolean";
  }
  if (CHARS.has(name)) {
    return "char";
  }
  if (name === "java.lang.String") {
    return "string";
  }
  if (name === "java.util.Date") {
    return "date";
  }
  return name === "byte[]" ? "bytes" : "other";
}

/** True for a data type that holds single-precision numbers. */
export function isSinglePrecision(dataType: EDataType): boolean {
  return SINGLES.has(dataType.instanceClassName ?? "");
}

/**
 * The value an attribute holds when it is given `value`. A number given to an attribute of a
 * single-precision type is rounded to the nearest single-precision number, an infinity when it is
 * too large, as Java EMF holds a float (`datatypes/float-values`). Anything else is kept as given.
 */
export function storedValue<T>(feature: EStructuralFeature, value: T): T {
  if (typeof value !== "number" || feature.isReference) {
    return value;
  }
  const type = (feature as EAttribute).eAttributeType;
  return type !== null && isSinglePrecision(type) ? (Math.fround(value) as T) : value;
}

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

/** A data type's own conversion between literals and values, for types the runtime does not know. */
export interface DataTypeConversion {
  createFromString(literal: string): unknown;
  convertToString(value: unknown): string;
}

const conversions = new WeakMap<EDataType, DataTypeConversion>();

export function setConversion(dataType: EDataType, conversion: DataTypeConversion | null): void {
  if (conversion === null) {
    conversions.delete(dataType);
  } else {
    conversions.set(dataType, conversion);
  }
}

/**
 * A conversion that keeps a value as its literal text, for apps that only carry values of a type the
 * runtime does not know (ADR 0059). Registered only when an app asks; refusal stays the default (D7).
 */
export const textConversion: DataTypeConversion = Object.freeze({
  createFromString: (literal: string): unknown => literal,
  convertToString: (value: unknown): string => String(value),
});

/** True for a data type the runtime refuses to read or write until a conversion is registered. */
export function lacksConversion(dataType: EDataType): boolean {
  if (conversions.has(dataType) || isEnum(dataType) || isEcore(dataType)) {
    return false;
  }
  const name = dataType.instanceClassName;
  // A data type without an instance class reads as null, as on Java EMF; byte[] is known only on Ecore's own type.
  return name !== null && (valueKind(dataType) === "other" || name === "byte[]");
}

/** Reads a literal as a value of the data type. Throws `IllegalArgument` for a literal that is not one. */
export function createFromString(dataType: EDataType, literal: string | null, options: ConversionOptions = {}): unknown {
  const custom = conversions.get(dataType);
  if (custom !== undefined) {
    return literal === null ? null : custom.createFromString(literal);
  }
  const ecore = isEcore(dataType);
  if (ecore && !dataType.serializable) {
    throw illegalArgument(`'${dataType.name}' is not serializable`);
  }
  if (literal === null) {
    return null;
  }
  if (isEnum(dataType)) {
    for (const enumLiteral of dataType.eLiterals) {
      if (enumLiteral.literal === literal) {
        return enumLiteral;
      }
    }
    throw illegalArgument(`'${literal}' is not a literal of '${dataType.name}'`);
  }
  if (ecore) {
    switch (dataType.name) {
      case "EBoolean":
      case "EBooleanObject": {
        const lower = literal.toLowerCase();
        if (lower !== "true" && lower !== "false") {
          throw illegalArgument(`'${literal}' is not a boolean`);
        }
        return lower === "true";
      }
      case "EByteArray":
        return parseHex(literal);
      case "EJavaClass":
        // A Java class cannot be loaded here; its name stands for it (deviation D7).
        return literal;
      case "EJavaObject":
        throw illegalArgument("an 'EJavaObject' has no literal form here");
      default:
    }
  }
  const name = dataType.instanceClassName;
  if (name === null) {
    // As on Java EMF: a data type without an instance class has no values to read.
    return null;
  }
  const range = INTEGERS.get(name);
  if (range !== undefined) {
    return Number(parseInteger(literal, range, dataType));
  }
  if (LONGS.has(name)) {
    return parseInteger(literal, LONG, dataType);
  }
  if (name === "java.math.BigInteger") {
    return parseInteger(literal, null, dataType);
  }
  if (name === "java.math.BigDecimal") {
    return Decimal.parse(asciiDigits(literal));
  }
  if (DOUBLES.has(name)) {
    return parseDouble(literal).value;
  }
  if (SINGLES.has(name)) {
    return parseSingle(literal);
  }
  if (BOOLEANS.has(name)) {
    return literal.toLowerCase() === "true";
  }
  if (CHARS.has(name)) {
    return parseChar(literal);
  }
  if (name === "java.lang.String") {
    return literal;
  }
  if (name === "java.util.Date") {
    return parseDate(literal, zoneOf(options.timeZone));
  }
  throw illegalArgument(`'${dataType.name}' has no conversion from a literal; register one on its factory`);
}

/** Writes a value of the data type as its literal. */
export function convertToString(dataType: EDataType, value: unknown, options: ConversionOptions = {}): string | null {
  const custom = conversions.get(dataType);
  if (custom !== undefined) {
    return value === null || value === undefined ? null : custom.convertToString(value);
  }
  const ecore = isEcore(dataType);
  if (ecore && !dataType.serializable) {
    throw illegalArgument(`'${dataType.name}' is not serializable`);
  }
  if (value === null || value === undefined) {
    return null;
  }
  if (isEnum(dataType)) {
    return (value as { literal: string }).literal;
  }
  if (value instanceof Uint8Array) {
    if (!ecore) {
      throw illegalArgument(`'${dataType.name}' has no conversion to a literal; register one on its factory`);
    }
    return [...value].map((b) => b.toString(16).padStart(2, "0")).join("").toUpperCase();
  }
  if (value instanceof Date) {
    return formatDate(value, zoneOf(options.timeZone));
  }
  const name = dataType.instanceClassName ?? "";
  if (typeof value === "number") {
    if (SINGLES.has(name)) {
      return formatFloating(value, true);
    }
    return DOUBLES.has(name) ? formatFloating(value, false) : String(value);
  }
  if (typeof value === "string" && CHARS.has(name)) {
    return String(value.charCodeAt(0));
  }
  return String(value);
}

function isEnum(dataType: EDataType): dataType is EEnum {
  return "eLiterals" in dataType;
}

function isEcore(dataType: EDataType): boolean {
  return dataType.ePackage?.nsURI === ECORE_NS_URI;
}

// ---------------------------------------------------------------------------------------------------
// Integers

const DECIMAL_DIGIT = /\p{Nd}/u;

/** Replaces every decimal digit of another script (BMP only, as Java reads them) with its ASCII digit. */
function asciiDigits(text: string): string {
  return text.replace(/[^\u0000-\u007f]/g, (char) => {
    if (!DECIMAL_DIGIT.test(char)) {
      return char;
    }
    // Unicode assigns decimal digits in runs of ten, zero first.
    let start = char.charCodeAt(0);
    while (start > 0 && DECIMAL_DIGIT.test(String.fromCharCode(start - 1))) {
      start--;
    }
    return String((char.charCodeAt(0) - start) % 10);
  });
}

function parseInteger(literal: string, range: Range | null, dataType: EDataType): bigint {
  const text = asciiDigits(literal);
  if (!/^[+-]?[0-9]+$/.test(text)) {
    throw illegalArgument(`'${literal}' is not a value of '${dataType.name}'`);
  }
  const value = BigInt(text.startsWith("+") ? text.slice(1) : text);
  if (range !== null && (value < range.min || value > range.max)) {
    throw illegalArgument(`'${literal}' is out of range for '${dataType.name}'`);
  }
  return value;
}

/** A literal that reads as an `int` is the character with that code; otherwise its first character. */
function parseChar(literal: string): string {
  const text = asciiDigits(literal);
  if (/^[+-]?[0-9]+$/.test(text)) {
    const code = BigInt(text.startsWith("+") ? text.slice(1) : text);
    if (code >= INT.min && code <= INT.max) {
      return String.fromCharCode(Number(BigInt.asUintN(16, code)));
    }
  }
  if (literal.length === 0) {
    throw indexOutOfBounds(0, 0);
  }
  return literal.charAt(0);
}

function parseHex(literal: string): Uint8Array {
  if (!/^[0-9a-fA-F]*$/.test(literal)) {
    throw illegalArgument(`'${literal}' is not hexadecimal`);
  }
  // Two digits to a byte; a digit left over at the end is a byte of its own.
  const bytes = new Uint8Array(Math.ceil(literal.length / 2));
  for (let i = 0; i < bytes.length; i++) {
    bytes[i] = Number.parseInt(literal.slice(2 * i, 2 * i + 2), 16);
  }
  return bytes;
}

// ---------------------------------------------------------------------------------------------------
// Floating point

const DECIMAL_FLOAT = /^([+-]?)(?:(NaN)|(Infinity)|((?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?))[fFdD]?$/;
const HEX_FLOAT = /^([+-]?)0[xX]([0-9a-fA-F]*)\.?([0-9a-fA-F]*)[pP]([+-]?\d+)[fFdD]?$/;

interface ParsedDouble {
  readonly value: number;
  /** The decimal digits and power of ten the literal states, when it is a finite decimal. */
  readonly exact: { readonly digits: bigint; readonly exponent: bigint } | null;
}

function parseDouble(literal: string): ParsedDouble {
  // Java trims everything up to U+0020 from both ends.
  const text = literal.replace(/^[\u0000- ]+|[\u0000- ]+$/g, "");
  const decimal = DECIMAL_FLOAT.exec(text);
  if (decimal !== null) {
    const sign = decimal[1] === "-" ? -1 : 1;
    if (decimal[2] !== undefined) {
      return { value: Number.NaN, exact: null };
    }
    if (decimal[3] !== undefined) {
      return { value: sign * Number.POSITIVE_INFINITY, exact: null };
    }
    const body = decimal[4] as string;
    const [mantissa, exponent = "0"] = body.split(/[eE]/) as [string, string?];
    const [whole, fraction = ""] = mantissa.split(".") as [string, string?];
    return {
      value: sign * Number(body),
      exact: { digits: BigInt(whole + fraction), exponent: BigInt(exponent) - BigInt(fraction.length) },
    };
  }
  const hex = HEX_FLOAT.exec(text);
  if (hex !== null && (hex[2] as string).length + (hex[3] as string).length > 0) {
    const fraction = hex[3] as string;
    const mantissa = Number(BigInt(`0x${hex[2] as string}${fraction}`));
    const value = mantissa * 2 ** (Number(hex[4]) - 4 * fraction.length);
    return { value: hex[1] === "-" ? -value : value, exact: null };
  }
  throw illegalArgument(`'${literal}' is not a floating-point number`);
}

const FLOAT_BITS = new DataView(new ArrayBuffer(8));

/** The single-precision number after (step 1) or before (step -1) a finite, positive one. */
function nextSingle(value: number, step: 1 | -1): number {
  if (value === 0 && step === -1) {
    return -Number.MIN_VALUE;
  }
  FLOAT_BITS.setFloat32(0, value);
  const bits = FLOAT_BITS.getUint32(0) + step;
  if (bits === 0x7f800000) {
    return 2 ** 128;
  }
  FLOAT_BITS.setUint32(0, bits);
  return FLOAT_BITS.getFloat32(0);
}

/** The sign of (digits × 10^exponent) - value, for a finite, positive double. Exact. */
function compareDecimal(digits: bigint, exponent: bigint, value: number): number {
  FLOAT_BITS.setFloat64(0, value);
  const bits = FLOAT_BITS.getBigUint64(0);
  const biased = Number((bits >> 52n) & 0x7ffn);
  const fraction = bits & ((1n << 52n) - 1n);
  let left = digits;
  let right = biased === 0 ? fraction : fraction | (1n << 52n);
  const binary = BigInt(biased === 0 ? -1074 : biased - 1075);
  if (binary >= 0n) {
    right <<= binary;
  } else {
    left <<= -binary;
  }
  if (exponent >= 0n) {
    left *= 10n ** exponent;
  } else {
    right *= 10n ** -exponent;
  }
  return left < right ? -1 : left > right ? 1 : 0;
}

/** Rounds a literal straight to single precision, as Java does, not through a double. */
function parseSingle(literal: string): number {
  const parsed = parseDouble(literal);
  const double = parsed.value;
  const single = Math.fround(double);
  if (parsed.exact === null || !Number.isFinite(double) || double === 0) {
    return single;
  }
  // Rounding twice goes wrong only when the double landed exactly halfway between two singles while
  // the literal itself is to one side of it.
  const magnitude = Math.abs(double);
  const sign = double < 0 ? -1 : 1;
  const near = Math.fround(magnitude);
  for (const step of [1, -1] as const) {
    const other = Number.isFinite(near) ? nextSingle(near, step) : step === -1 ? 3.4028234663852886e38 : near;
    const low = Math.min(near, other);
    const high = Math.max(near, other);
    if (Number.isFinite(low) && low + (high - low) / 2 === magnitude) {
      const side = compareDecimal(parsed.exact.digits, parsed.exact.exponent, magnitude);
      const exact = side < 0 ? low : side > 0 ? high : near;
      return sign * Math.fround(exact);
    }
  }
  return single;
}

/**
 * Java's `Double.toString` and `Float.toString`: the shortest digits that read back as the same
 * number, at least two of them, in plain notation from 10^-3 up to 10^7 and scientific outside.
 */
/** A finite single-precision number as Java writes a float, the shortest text that reads back as it. */
export function singleLiteral(value: number): string {
  return formatFloating(value, true);
}

function formatFloating(value: number, single: boolean): string {
  if (Number.isNaN(value)) {
    return "NaN";
  }
  if (!Number.isFinite(value)) {
    return value > 0 ? "Infinity" : "-Infinity";
  }
  const sign = value < 0 || Object.is(value, -0) ? "-" : "";
  const magnitude = Math.abs(value);
  if (magnitude === 0) {
    return `${sign}0.0`;
  }
  let text = magnitude.toExponential();
  if (single) {
    for (let digits = 1; digits <= 9; digits++) {
      text = magnitude.toExponential(digits - 1);
      if (Math.fround(Number(text)) === magnitude) {
        break;
      }
    }
  }
  if (!text.includes(".")) {
    // One digit would do; Java then takes the nearest two-digit decimal.
    text = magnitude.toExponential(1);
  }
  const [mantissa, power] = text.split("e") as [string, string];
  const exponent = Number(power);
  const digits = mantissa.replace(".", "");
  if (exponent >= -3 && exponent < 7) {
    if (exponent < 0) {
      return `${sign}0.${"0".repeat(-exponent - 1)}${trimZeros(digits)}`;
    }
    const whole = digits.slice(0, exponent + 1).padEnd(exponent + 1, "0");
    return `${sign}${whole}.${trimZeros(digits.slice(exponent + 1))}`;
  }
  return `${sign}${digits[0]}.${trimZeros(digits.slice(1))}E${exponent}`;
}

/** Drops trailing zeros, keeping at least one digit. */
function trimZeros(digits: string): string {
  const trimmed = digits.replace(/0+$/, "");
  return trimmed.length > 0 ? trimmed : "0";
}

// ---------------------------------------------------------------------------------------------------
// Dates. Java EMF reads and writes `EDate` on a calendar that is Julian before 15 October 1582 and
// accepts out-of-range fields, rolling them over. Literals are written in a time zone, UTC unless
// another is given, and a literal without an offset is read in it (ADR 0028).

const MS_PER_DAY = 86_400_000;
/** Days from 1 January 1970 to 15 October 1582, the first Gregorian day. */
const CUTOVER = -141_427;

function floorDiv(a: number, b: number): number {
  return Math.floor(a / b);
}

/** Days from 1 January 1970 to a day of the Gregorian (or Julian) calendar; the month is 1 to 12. */
function daysFromCivil(year: number, month: number, julian: boolean): number {
  const y = month <= 2 ? year - 1 : year;
  const m = month <= 2 ? month + 9 : month - 3;
  const beforeMonth = Math.floor((153 * m + 2) / 5);
  if (julian) {
    return 365 * y + floorDiv(y, 4) + beforeMonth - 719_470;
  }
  return 365 * y + floorDiv(y, 4) - floorDiv(y, 100) + floorDiv(y, 400) + beforeMonth - 719_468;
}

function civilFromDays(days: number): { year: number; month: number; day: number } {
  let year: number;
  let dayOfYear: number;
  if (days >= CUTOVER) {
    const z = days + 719_468;
    const era = floorDiv(z, 146_097);
    const dayOfEra = z - era * 146_097;
    const yearOfEra = Math.floor(
      (dayOfEra - Math.floor(dayOfEra / 1460) + Math.floor(dayOfEra / 36_524) - Math.floor(dayOfEra / 146_096)) / 365,
    );
    year = yearOfEra + era * 400;
    dayOfYear = dayOfEra - (365 * yearOfEra + Math.floor(yearOfEra / 4) - Math.floor(yearOfEra / 100));
  } else {
    const z = days + 719_470;
    const cycle = floorDiv(z, 1461);
    const dayOfCycle = z - cycle * 1461;
    const yearOfCycle = Math.min(3, Math.floor(dayOfCycle / 365));
    year = yearOfCycle + cycle * 4;
    dayOfYear = dayOfCycle - 365 * yearOfCycle;
  }
  const m = Math.floor((5 * dayOfYear + 2) / 153);
  const day = dayOfYear - Math.floor((153 * m + 2) / 5) + 1;
  const month = m < 10 ? m + 3 : m - 9;
  return { year: month <= 2 ? year + 1 : year, month, day };
}

/** A reader over a date literal: fields are runs of digits, with whitespace allowed before each. */
class DateScanner {
  #at = 0;
  readonly #text: string;

  constructor(text: string) {
    this.#text = text;
  }

  literal(char: string): boolean {
    if (this.#text[this.#at] !== char) {
      return false;
    }
    this.#at++;
    return true;
  }

  #skipSpace(): void {
    while (this.#at < this.#text.length && /\s/.test(this.#text[this.#at] as string)) {
      this.#at++;
    }
  }

  number(signed = false): number | null {
    this.#skipSpace();
    const match = (signed ? /^-?[0-9]+/ : /^[0-9]+/).exec(this.#text.slice(this.#at));
    if (match === null) {
      return null;
    }
    this.#at += match[0].length;
    return Number(match[0]);
  }

  /** An offset such as `+0000` or `-0530`, in minutes. */
  zone(): number | null {
    this.#skipSpace();
    const match = /^([+-])([0-9]{2})([0-9]{2})/.exec(this.#text.slice(this.#at));
    if (match === null || Number(match[2]) > 23 || Number(match[3]) > 59) {
      return null;
    }
    this.#at += match[0].length;
    return (match[1] === "-" ? -1 : 1) * (Number(match[2]) * 60 + Number(match[3]));
  }
}

/** How many of the fields after the day a pattern reads: 4 with a zone, down to 0 for a bare day. */
const DATE_PATTERNS = [
  { time: 4, zone: true },
  { time: 4, zone: false },
  { time: 3, zone: false },
  { time: 2, zone: false },
  { time: 0, zone: false },
] as const;
const TIME_SEPARATORS = ["T", ":", ":", "."] as const;

function parseDate(literal: string, timeZone: Zone): Date {
  // The patterns are tried from the fullest to the barest; each may leave text unread at the end.
  for (const pattern of DATE_PATTERNS) {
    const scan = new DateScanner(literal);
    const year = scan.number(true);
    const month = year !== null && scan.literal("-") ? scan.number() : null;
    const day = month !== null && scan.literal("-") ? scan.number() : null;
    if (year === null || month === null || day === null) {
      continue;
    }
    const time: number[] = [];
    let complete = true;
    for (let i = 0; i < pattern.time && complete; i++) {
      const field = scan.literal(TIME_SEPARATORS[i] as string) ? scan.number() : null;
      if (field === null) {
        complete = false;
      } else {
        time.push(field);
      }
    }
    const zone = complete && pattern.zone ? scan.zone() : undefined;
    if (!complete || zone === null) {
      continue;
    }
    const monthIndex = month - 1;
    const y = year + floorDiv(monthIndex, 12);
    const m = monthIndex - 12 * floorDiv(monthIndex, 12) + 1;
    let days = daysFromCivil(y, m, false) + day - 1;
    if (days < CUTOVER) {
      days = daysFromCivil(y, m, true) + day - 1;
    }
    const [hour = 0, minute = 0, second = 0, millisecond = 0] = time;
    const local = days * MS_PER_DAY + hour * 3_600_000 + minute * 60_000 + second * 1000 + millisecond;
    const instant = zone === undefined ? timeZone.instantOf(local) : local - zone * 60_000;
    const date = new Date(instant);
    if (Number.isNaN(date.getTime())) {
      break;
    }
    return date;
  }
  throw illegalArgument(`'${literal}' is not a date`);
}

function formatDate(date: Date, timeZone: Zone): string {
  if (Number.isNaN(date.getTime())) {
    throw illegalArgument("an invalid date has no literal");
  }
  const offset = timeZone.offsetAt(date.getTime());
  // The local time, from the whole offset, seconds of a historical offset included.
  const instant = date.getTime() + offset;
  const days = floorDiv(instant, MS_PER_DAY);
  const rest = instant - days * MS_PER_DAY;
  const { year, month, day } = civilFromDays(days);
  const pad = (value: number, width: number): string => String(value).padStart(width, "0");
  // Years before 1 are written as years of the era before it, without a sign, as Java EMF writes them.
  const yearOfEra = year > 0 ? year : 1 - year;
  return (
    `${pad(yearOfEra, 4)}-${pad(month, 2)}-${pad(day, 2)}T${pad(Math.floor(rest / 3_600_000), 2)}:` +
    `${pad(Math.floor(rest / 60_000) % 60, 2)}:${pad(Math.floor(rest / 1000) % 60, 2)}.${pad(rest % 1000, 3)}${offsetLiteral(offset)}`
  );
}
