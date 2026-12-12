/**
 * The neutral error kinds the conformance suite compares. Each runtime maps its own errors to
 * these; Java EMF's are mapped by the conformance harness.
 */
export type ErrorKind = "IndexOutOfBounds" | "IllegalArgument" | "WrongType" | "Unsupported" | "IllegalState" | "VersionMismatch";

/** Base class of the errors the runtime throws for invalid model operations. */
export class SapwoodError extends Error {
  readonly kind: ErrorKind;

  constructor(kind: ErrorKind, message: string) {
    super(message);
    this.name = `SapwoodError(${kind})`;
    this.kind = kind;
  }
}

export function indexOutOfBounds(index: number, size: number): SapwoodError {
  return new SapwoodError("IndexOutOfBounds", `index ${index} is out of bounds for size ${size}`);
}

export function illegalArgument(message: string): SapwoodError {
  return new SapwoodError("IllegalArgument", message);
}

export function unsupported(message: string): SapwoodError {
  return new SapwoodError("Unsupported", message);
}

export function wrongType(message: string): SapwoodError {
  return new SapwoodError("WrongType", message);
}
