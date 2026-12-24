# 0072. Paths with keys

Date: 2026-12-24 · Status: accepted

## Context

A reference can declare `eKeys`: attributes that tell its objects apart. Java EMF then names an object of the reference in a path by its keys instead of its position, as in `//@departments[name='Sales']`. Sapwood neither wrote nor read such paths. A document Java EMF saved with a reference to such an object lost that reference with an `UnresolvedReference` error, and Sapwood saved the same reference by position, so the two runtimes wrote different documents.

The scenarios `resources/keyed-fragments`, `resources/keyed-fragment-types`, `resources/keyed-fragments-in-groups`, `resources/keyed-lookup`, `xmi/save-keyed-references`, `xmi/load-keyed-references`, `emfjson/save-keyed-references` and `emfjson/load-keyed-references` record what Java EMF does.

## Decision

Follow the recorded behavior:

- **Writing**: a many-valued reference with `eKeys` gives `@feature[key='value',…]`, in the order the keys are declared. The value is the attribute's literal, a key without a value is `null`, and a many-valued key is a list in brackets. Control characters, the space and `" # % & ' , / : < >` are escaped; everything else, non-ASCII characters included, is written as it is. A single-valued reference is written as before, with or without keys.
- **Reading**: the names may be in any order, and may be any attributes of the reference's type, not only its keys. The first object with all the values given is the one. Values are read by their type and compared by their literals, so `'1.50'` finds a double of 1.5, and `'12.5'` doesn't find a decimal of 12.50. Positions still work on a reference with keys.
- **Errors**: malformed text, an unknown name and a value its type can't read are `IllegalArgument`. A path that selects from a single value, or doesn't select from a list, is `WrongType`; before, the first gave the value and the second null. A name with nothing after its `=` is `IndexOutOfBounds`, as recorded. The XMI reader reports any of these as an unresolved reference.

One case is not in the scenarios: selecting from a single-valued reference that is empty. Java EMF fails with a `NullPointerException`; Sapwood answers `WrongType`, as when it holds an object.

## Consequences

- Documents with such references are read as Java EMF wrote them, and written the same way.
- A path with keys breaks when a key changes, and finds the first of several objects with the same keys. That is Java EMF's behavior. Resources used for synchronization carry IDs, which come before paths, so they aren't affected.
- `EReference.eKeys` is part of the public API.
