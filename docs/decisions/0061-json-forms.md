# 0061. JSON Forms over Sapwood models

Status: accepted (December 2026).

## Context

The specification lists a JSON Forms integration among the UI add-ons: "a generator derives JSON Schema and UI Schema from an `EClass`, so JSON Forms renders property editors. Writes go through commands." Whether it is in 1.0 was open, with GLSP, other frameworks and Langium; it was decided to ship JSON Forms in 1.0. JSON Forms renders a form from a JSON Schema, an optional UI schema and a plain JSON data object, and reports each change as a new data object, with the errors its validator found. It has renderers for React, Angular and Vue.

## Decision

- **A package of its own, `@emf-sapwood/jsonforms`**, on the core and `@emf-sapwood/edit`. It does not depend on JSON Forms: it writes the plain objects JSON Forms reads, so it works with every JSON Forms renderer set.
- **`jsonSchema(eClass)`** describes one property per feature the form shows, named as the feature, in the class's order. Strings, `int`-sized integers (with their range), floating-point numbers and booleans are JSON values. An enum is the string of one of its literals. Every other data type is its literal as the type's factory writes it, so `long`, `BigInteger` and `BigDecimal` values round-trip exactly, which a JSON number would not; whole-number types carry a pattern. A contained object is a nested object; a class that contains itself, directly or not, is described once under `definitions` and referred to by `$ref`. A single-valued feature with a lower bound of 1 is required (a boolean always has a value). A feature that is not changeable is `readOnly`. GenModel documentation becomes the description.
- **Left out of a form**: derived and volatile features, non-containment references (a form has no way to pick a target), containment of an abstract class or an interface (a form cannot choose which class to create), and feature maps.
- **`uiSchema(eClass)`** is a vertical layout of one control per property, in the class's order.
- **`formData(object)`** gives the values in that shape: the features that are set, and every list.
- **`applyFormData(object, data, domain?)`** makes the object match the data JSON Forms reports. Only what differs changes; a property the data leaves out unsets its feature. Contained objects are updated in place, and list elements are matched by position: extra ones are created, missing ones removed. Read-only features are never changed. With an editing domain, every change runs as one `CompoundCommand`, so one Undo takes back the edit; without one the changes are made directly. A value the model cannot hold throws `IllegalArgument` before anything changes, so an app applies only data JSON Forms reports no errors for.

## Consequences

- An app renders a property editor for any object with three calls and applies its edits with one, through the command stack it already has.
- Matching list elements by position means reordering in a form is a change of values, not a move; an app that needs moves uses commands of its own.
- References to objects outside the containment tree need a picker of the app's own, as do containments of abstract classes.
- GLSP is not in 1.0; other frameworks use `featureSignal` from `@emf-sapwood/signals`; Langium stays a later phase.
