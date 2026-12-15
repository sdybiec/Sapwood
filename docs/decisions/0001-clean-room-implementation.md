# 0001 — Clean-room implementation of Ecore in TypeScript

Status: accepted (December 2026)

## Context

Existing JavaScript and TypeScript Ecore implementations (ecore.js, ecore-ts, soft.ts, CrossEcore) were considered as starting points. A review of ecore.js found its core semantics (containment, opposite references, proxies, notifications, data type conversion) missing or incorrect, and it has been inactive since 2018. Sapwood's runtime is meant to be reused by other projects, so its provenance and design must be clean.

## Decision

Sapwood for TypeScript is written from scratch. Implementers work from the Ecore metamodel, Java EMF's published documentation, the Sapwood specification and behavior recorded from Java EMF through the conformance suite. No code is ported or translated from Java EMF or other Ecore implementations.

## Consequences

- More work up front than adopting an existing library.
- Behavior questions are settled by recording Java EMF traces, which makes the conformance suite the first thing to build.
- The runtime's design (feature IDs, slot storage, typed notifications, async proxies) is free to fit TypeScript and the browser.

## Amendment (December 2026)

The GenModel metamodel (`GenModel.ecore`) joins the allowed sources, so that the code generator can read `.genmodel` files. Like `Ecore.ecore`, it is a model, not implementation code; Java EMF's code generator source stays off limits.
