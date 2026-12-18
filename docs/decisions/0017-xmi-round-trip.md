# 0017 · The XMI round trip and the Ecore format

Date: 2026-12-11 · Status: accepted

## Context

Phase 2's gate is a byte-for-byte XMI round trip with Java EMF: a file Java EMF wrote, loaded by Sapwood and saved again, must be the same bytes. The save and load scenarios record documents line by line; the gate needs whole files, written by Java EMF and not by hand.

## Decision

- **Fixture files written by Java EMF.** The recorder writes `conformance/fixtures/xmi/` on every run (`XmiFixtures.java`):
  - `Ecore.ecore`, read from the EMF jar and saved again by Java EMF;
  - the suite's five metamodels, read and saved again;
  - `catalog-a.xmi` and `catalog-b.xmi`, two documents that refer to each other, with subclasses, `xmi:id`s, ID attributes and text that needs escaping;
  - `samples.xmi`, every built-in data type and an enum, in UTF-8;
  - `library.xmi`, references with opposites, a null value and many-valued attributes.
- **Scenarios compare bytes.** `loadXmi` and `saveXmi` take `"file"`; `saveXmi` then answers `{ "sameAsFile": boolean }`. Java EMF is recorded round-tripping its own files, so a fixture it cannot give back itself would show in the trace. `xmi/round-trip-ecore`, `round-trip-catalog` and `round-trip-library` hold the ten files; the catalog pair is saved again after `resolveAll`.
- **`ecoreFormat`.** Java EMF stores `.ecore` files with its Ecore resource factory, which the files show to be XMI in UTF-8, lines wrapped at 80 characters, and references written as URIs in attributes (`eType="#//Item"`, `eType="ecore:EDataType http://www.eclipse.org/emf/2002/Ecore#//EString"`). `@emf-sapwood/xmi` exports that as `ecoreFormat`: `createXmiFormat({ encoding: "UTF-8", lineWidth: 80, useEncodedAttributeStyle: true })`. Nothing else differs from `xmiFormat`.
- **Computed lists keep their checks.** `formatSupport.insertUnchecked` adds through the list's own `addAt` when the list is one the class computes, such as Ecore's `eSuperTypes` and `eExceptions`.

## What passes

All ten files come back byte for byte, `Ecore.ecore` included, with its annotations, generic types and type parameters. Reading `Ecore.ecore` builds a second Ecore package out of Ecore's own metaobjects, which exercises the coupling of `eType` with `eGenericType` and of `eSuperTypes` with `eGenericSuperTypes` (ADR 0003) in both directions.

## Not covered

- Mixed content and wildcards, `xmi:Extension` and annotations that hold contents or references. A group feature map was added afterwards: `groups.ecore` and `groups.xmi` (`xmi/round-trip-groups`, ADR 0018). Nested packages were added afterwards: `nested.ecore` and `nested.xmi` (`xmi/round-trip-nested`).
- Files written by real projects, with other save options or older EMF versions.
- A document saved after it was changed; only load, resolve and save are compared.

The gate is therefore not declared passed here; that is the user's call.

## Consequences

- The recorder regenerates the fixtures on every run, so a change in Java EMF's output shows as a changed file.
- A resource set that works with metamodels registers `ecoreFormat` for the `ecore` extension.
