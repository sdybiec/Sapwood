import { illegalArgument } from "./errors.js";

const INT32_MIN = -2147483648;
const INT32_MAX = 2147483647;
const LITERAL = /^([+-]?)(\d*)(?:\.(\d*))?(?:[eE]([+-]?\d+))?$/;

/**
 * An immutable arbitrary-precision decimal: `unscaledValue × 10^-scale`. It is the in-memory value of
 * `EBigDecimal` and holds what a literal says, trailing zeros included, so `1.10` stays `1.10`. It has
 * no arithmetic; convert to a number or hand the parts to a decimal library for that.
 */
export class Decimal {
  readonly unscaledValue: bigint;
  readonly scale: number;

  constructor(unscaledValue: bigint, scale = 0) {
    if (!Number.isInteger(scale) || scale < INT32_MIN || scale > INT32_MAX) {
      throw illegalArgument(`a decimal's scale must be a 32-bit integer, not ${scale}`);
    }
    this.unscaledValue = unscaledValue;
    this.scale = scale;
    Object.freeze(this);
  }

  /** Reads a literal such as `1.10`, `-.5` or `1E+3`. ASCII digits only; no surrounding whitespace. */
  static parse(literal: string): Decimal {
    const match = LITERAL.exec(literal);
    const whole = match?.[2] ?? "";
    const fraction = match?.[3] ?? "";
    if (match === null || whole.length + fraction.length === 0) {
      throw illegalArgument(`'${literal}' is not a decimal`);
    }
    const unscaled = BigInt(whole + fraction);
    const exponent = match[4] === undefined ? 0n : BigInt(match[4]);
    const scale = BigInt(fraction.length) - exponent;
    if (scale < BigInt(INT32_MIN) || scale > BigInt(INT32_MAX)) {
      throw illegalArgument(`'${literal}' is out of range for a decimal`);
    }
    return new Decimal(match[1] === "-" ? -unscaled : unscaled, Number(scale));
  }

  /** True when both the unscaled value and the scale are equal: `1.0` does not equal `1.00`. */
  equals(other: unknown): boolean {
    return other instanceof Decimal && other.unscaledValue === this.unscaledValue && other.scale === this.scale;
  }

  /** The nearest number; precision is lost beyond 17 significant digits. */
  toNumber(): number {
    return Number(this.toString());
  }

  /**
   * The canonical text, as `java.math.BigDecimal.toString()` documents it: plain digits when the scale
   * is not negative and the adjusted exponent is at least -6, scientific notation otherwise.
   */
  toString(): string {
    const negative = this.unscaledValue < 0n;
    const digits = (negative ? -this.unscaledValue : this.unscaledValue).toString();
    const sign = negative ? "-" : "";
    const adjusted = BigInt(digits.length - 1) - BigInt(this.scale);
    if (this.scale >= 0 && adjusted >= -6n) {
      if (this.scale === 0) {
        return sign + digits;
      }
      const padded = digits.padStart(this.scale + 1, "0");
      return `${sign}${padded.slice(0, padded.length - this.scale)}.${padded.slice(padded.length - this.scale)}`;
    }
    const mantissa = digits.length > 1 ? `${digits[0]}.${digits.slice(1)}` : digits;
    return adjusted === 0n ? sign + mantissa : `${sign}${mantissa}E${adjusted > 0n ? "+" : ""}${adjusted}`;
  }
}
