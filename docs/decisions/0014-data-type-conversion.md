# 0014 · Data type conversion and the `Decimal` type

Date: 2026-12-11 · Status: accepted, except the point marked proposed

## Context

Phase 2 starts with `EFactory.createFromString` and `convertToString`, because the XMI reader and writer pass every attribute through them. Java EMF's behavior was recorded in the `datatypes` scenarios: about 400 literals across Ecore's own data types and data types of a dynamic package (`conformance/metamodels/types.ecore`), on Java EMF 2.44.0 and JDK 21.

## Decision

- **A data type converts by its instance class name**, in any package: `int`, `java.lang.Integer`, `double`, `java.math.BigDecimal`, `java.util.Date` and so on. A few of Ecore's own types have their own rules, as recorded: `EBoolean` accepts only `true` and `false` in any letter case (a dynamic boolean reads anything else as false), `EByteArray` is hexadecimal (a dynamic `byte[]` has no conversion), and Ecore's non-serializable types refuse every literal, null included.
- **Integers** follow Java: an optional sign and decimal digits of any script, no whitespace, range-checked. `ELong` and `EBigInteger` are `bigint`.
- **Floating point** follows Java's grammar (surrounding whitespace, `f` and `d` suffixes, hexadecimal) and Java's output: the shortest digits that read back as the same number, at least two, plain between 10^-3 and 10^7 and scientific outside. JDK 19 changed some outputs of `Double.toString`; the traces are from JDK 21.
- **`EFloat` literals are rounded once**, straight to single precision. Rounding through a double goes wrong for a literal next to the point halfway between two single-precision numbers; that case is decided with exact integer arithmetic.
- **`EChar`**: a literal that reads as an `int` is the character with that code, otherwise its first character; it is written as its code. This is what Java EMF does.
- **`EDate`**: Java EMF tries five patterns, fullest first, each allowed to leave text unread: with milliseconds and an offset (`+0000`), with milliseconds, to the second, to the minute, the day alone. Fields roll over (month 13, hour 25), and dates before 15 October 1582 are on the Julian calendar. Sapwood reproduces all of that.
- **Enums** read by literal only, not by name.
- **A data type without an instance class** reads every literal as null, as on Java EMF.
- **Custom data types**: `EFactory.setConversion(dataType, { createFromString, convertToString })` registers a conversion for a type the runtime does not know. Without one, a literal of such a type is refused. `keepUnknownDataTypesAsText(ePackage)` registers the ready-made `textConversion`, which keeps values as their text, on every such type of a package (ADR 0059).

### Confirmed by the user on 2026-12-11

- **`Decimal`** is the in-memory type of `EBigDecimal`: a minimal built-in value (`unscaledValue: bigint`, `scale: number`), immutable, with `parse`, `toString`, `equals` and `toNumber`, and no arithmetic. It keeps the core free of dependencies, and its text is what `java.math.BigDecimal.toString()` documents, so literals round-trip exactly. This answers the specification's open "Decimal type" question, and the specification now says so.
- **Deviation D7**: `EJavaClass` values are class names, `EJavaObject` has no literal form, and a data type whose instance class the runtime does not know is refused instead of read as null.

### Dates

- **Dates are written in UTC by default** (`+0000`). Java EMF writes the JVM's time zone with its offset, so the instant survives either way. A literal without an offset is read as UTC; Java reads it in the JVM's zone. The recorder runs in UTC. Since 2026-12-14 a `timeZone` option writes and reads in another zone, as Java EMF does in it (ADR 0028).

## Consequences

- `EDataType.isInstance` for `EBigDecimal` now wants a `Decimal`.
- Reading an enum's default value literal by its name no longer works; Java EMF does not accept it either.
- A number given to an attribute of a single-precision type, through `eSet`, a list or a feature map member, is rounded to the nearest single-precision number, as Java EMF holds a float (`datatypes/float-values`, added 2026-12-13). Lists of floats, which no metamodel in the suite has, are covered by unit tests.
- emfjson reads and writes `Decimal` with every digit (ADR 0006, added 2026-12-13).
- Not recorded: time zone names in date literals (`PST`, `GMT+02:00`). On Java EMF, reading one changes the time zone of everything written afterwards, so they are left out of the scenarios; Sapwood ignores them like any other unread text. Also not recorded: digits of other scripts beyond the Arabic-Indic three, and `convertToString` for values no literal produces.
