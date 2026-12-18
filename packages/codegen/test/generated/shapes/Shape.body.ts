// The behavior of the class 'Shape' of the package 'shapes' (http://sapwood.example/conformance/shapes/1.0.0).
// Written once by @emf-sapwood/codegen and never overwritten: replace the stubs with the bodies.

import { SapwoodError } from "@emf-sapwood/core";
import type { Shape } from "./Shape.js";

/** The body of 'area'. */
export function area(self: Shape): number {
  throw new SapwoodError("Unsupported", "'Shape.area' has no body yet");
}

/** The body of 'scale'. */
export function scale(self: Shape, factor: number): void {
  throw new SapwoodError("Unsupported", "'Shape.scale' has no body yet");
}

/** The body of 'describe'. */
export function describe(self: Shape, prefix: string | null, times: number): string | null {
  throw new SapwoodError("Unsupported", "'Shape.describe' has no body yet");
}
