# 0012 · Checking the bootstrap against `Ecore.ecore`

Date: 2026-12-10 · Status: accepted

## Context

The specification says the bootstrap "is verified by loading Java EMF's `Ecore.ecore` and comparing it with the built-in package". Until now the check was a dump of Java EMF's built-in package (`bootstrap/ecore-package`). `Ecore.ecore` is XMI, and the XMI reader is a later package (`xmi`), not part of the phase 1 core.

## Decision

- **The file is read through emfjson**, the format the core has. The Java recorder loads `model/Ecore.ecore` from the EMF jar and saves it with emfjson-jackson as `conformance/fixtures/Ecore.json`. It regenerates the fixture on every run.
- **`bootstrap/ecore-file`** loads that document, compares the loaded package with the built-in one, and saves it again. Both runtimes run the same steps, Java EMF loading the fixture with emfjson-jackson.
- **Sapwood writes the document back as it read it**: the save equals the fixture, member for member.
- **emfjson maps.** emfjson-jackson writes a map feature, such as an annotation's `details`, as one JSON object with a member per entry. Sapwood now reads and writes that form for a many-valued containment of a class that stands for `java.util.Map$Entry` and has `key` and `value` attributes. It writes entries in list order.

## What the recording shows

On Java EMF the loaded file is **not** exactly the built-in package. The scenario records three differences, and that the two are equal once all three are set aside:

1. **GenModel annotations.** The file has eight annotations with source `http://www.eclipse.org/emf/2002/GenModel` (they suppress generated `isSet` and `unset` methods). The built-in package has none of them.
2. **Classifier order.** The built-in package lists `EStringToStringMapEntry`, `EGenericType` and `ETypeParameter` after the other classes; the file lists them among and after the data types. Classifier IDs follow the built-in order.
3. **Order of annotation details.** emfjson-jackson does not keep the order of a map's entries, so eight annotations come back with `name` before `baseType`. This is a property of the emfjson route, not of `Ecore.ecore`, whose XMI has the built-in order.

Sapwood's built-in package follows Java EMF's built-in package, as `bootstrap/ecore-package` checks, so it differs from the file in the same three ways.

## Consequences

- The specification's sentence, and the Bootstrap row of its scenario table, say the file "equals" the built-in package. That holds only with the three differences set aside. The specification was reworded to say so, at the user's decision (2026-12-10).
- A map whose keys or values are objects is refused with `Unsupported`. What emfjson-jackson writes for one is not recorded.
- A document Sapwood writes keeps the order of a map's entries; one that emfjson-jackson has written may not.
- When the `xmi` package arrives, the same scenario can read `Ecore.ecore` itself, and the third difference goes away.
