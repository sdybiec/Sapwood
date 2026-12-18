// The behavior of the class 'Disc' of the package 'shapes' (http://sapwood.example/conformance/shapes/1.0.0).
// Written once by @emf-sapwood/codegen and never overwritten: replace the stubs with the bodies.
//
// Hand-written for the tests, which check that bodies run through eInvoke and the methods.

import type { Disc } from "./Disc.js";

/** The body of 'area'. */
export function area(self: Disc): number {
  return Math.PI * self.size * self.size;
}

/** The body of 'grow'. */
export function grow_2(self: Disc, by: number): void {
  self.size += by;
}
