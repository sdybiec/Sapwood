# 0062. Performance budgets, measured

Status: accepted (December 2026).

## Context

The specification proposes performance budgets "to confirm by benchmark": `core` under 40 KB minified and gzipped; feature access by ID in constant time and by name through a precomputed map; loading emfjson within twice the time of `JSON.parse` plus object creation for the same document; and loading in a Web Worker. None had been measured before 1.0.

## Decision

- **Size**: `scripts/size/check.mjs` bundles each package's built output with esbuild, minified, gzips it at the default level, and reports it; CI fails if the core is over 40 KB. Measured: the core is 127.8 KB minified and 35.3 KB gzipped, inside the budget. The add-ons are reported without the Sapwood packages they import; the largest are `codegen` (15.4 KB, a Node.js tool) and `xmi` (9.9 KB).
- **emfjson loading**: `scripts/bench/emfjson-load.mjs` loads a document of 15,001 or 60,001 objects (a library with books that contain books) and compares it with `JSON.parse` plus creating one plain object per JSON object. It is not run in CI, where timings vary.
  - Measured before this change: 6.6 to 7.5 times the baseline. Two causes: `parseEmfJson` parsed every document in JavaScript to keep long and decimal numbers exact (about 7 times `JSON.parse`), and every add to a containment list searched the list for the object first, which made filling a list quadratic.
  - Now: `parseEmfJson` uses `JSON.parse` when every number in the text is one it reads exactly (a safe integer, or a number whose text a JavaScript number gives back), and its own parser otherwise, with the same results. A containment list answers at once that an object with no container is not in it. Loading takes 3.6 to 4.4 times the baseline.
  - **The 2× budget is not met yet.** What remains is building the objects (setting each feature, notifications, list inserts). The budget stays the target, and the benchmark shows progress; reaching it needs a bulk path in the loader.
- **Feature access** is by slot index for an ID and through the class's precomputed map for a name, by construction; it is not benchmarked. **Loading in a Web Worker** works because loading needs no DOM, but transferring the result is not built.

## Consequences

- A change that pushes the core over 40 KB fails CI; the margin is about 4.7 KB.
- Before 1.0, the emfjson budget is either met with a bulk loading path or restated from these measurements. It is met by direct loading (ADR 0063).
