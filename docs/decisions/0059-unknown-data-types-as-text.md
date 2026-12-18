# 0059. Keeping values of unknown data types as text

Status: accepted (December 2026).

## Context

A data type whose instance class the runtime has no conversion for, such as Bindery's `Attachment` (`com.humanfactor.emf.bindery.core.EDocumentAttachment`), is refused when an XMI document gives it a value: Java EMF reads such a value as null when it cannot load the class, and Sapwood refuses it instead, so data is not dropped silently (deviation D7, ADR 0014). An app can register its own conversion with `EFactory.setConversion`, but many apps only carry such values from load to save and have no use for anything but the literal. Each had to write the same identity conversion, for each type, and Bindery's browser engine did.

emfjson is not affected: a value of such a type is kept as the JSON gives it.

## Decision

- **`textConversion`**, exported from `@emf-sapwood/core`, is a ready-made conversion that keeps a value as its literal text and writes a value back with `String(value)`.
- **`keepUnknownDataTypesAsText(ePackage)`** registers it on every data type of the package and its subpackages that the runtime would refuse, and returns those types. Enums, Ecore's own data types, the types the runtime knows by instance class name, data types without an instance class (read as null, as on Java EMF) and types that already have a conversion are left alone. `setConversion(type, null)` undoes it for a type.
- **Opt-in only**: refusal stays the default, and deviation D7 is unchanged. A package is opted in by the app, explicitly, after it is registered.

## Consequences

- An app that only carries values of an unknown type through load and save needs one call per package, and the values round-trip byte for byte in XMI.
- Such a value is a string in memory, not an object of the Java class: an app that needs structure still registers a conversion of its own.
- Conversions are kept per data type, so opting a package in affects every resource set that uses that package object.
