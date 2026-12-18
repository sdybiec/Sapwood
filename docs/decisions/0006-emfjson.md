# 0006 · emfjson: oracle, format and where Sapwood is stricter

Date: 2026-12-10 · Status: accepted

## Context

The specification makes emfjson the default format for sync and local persistence, and defines it as what emfjson-jackson writes. Phase 1 needs a reader and a writer in `@emf-sapwood/core`, implemented to recorded behavior like the rest of the core.

## Decision

**Oracle.** The Java conformance harness uses `org.eclipse.emfcloud:emfjson-jackson` 2.3.0 as a library. A scenario resource whose URI ends in `.json` is an emfjson-jackson resource. Two scenario steps use it: `save` returns the document it writes, and `load` reads a document and names objects in it by fragment. Only traces of scenarios with these steps name emfjson-jackson in their `oracle` line, so the other traces did not change. As with Java EMF, its source is not read; only its behavior through the suite.

**API.** `saveEmfJson(resource, options?)` returns a JSON value and `loadEmfJson(resource, document)` fills a resource. Both are synchronous and do no input or output. `Resource.load` and `save` call them through the emfjson resource format (ADR 0007).

**Format, as recorded.**

- The document is `[]` for no roots, one object for one root, and an array otherwise.
- An object writes its features in feature order, attributes and references interleaved. A feature is written when it is set; transient features and container references never are. An unsettable attribute set to null is written as `null`.
- `eClass` (`nsURI#//Name`) is written on roots and on a contained object whose class differs from the type of the reference holding it. `serializeTypes: false` drops both.
- A reference is `{ "eClass": ..., "$ref": ... }`, always with `eClass`. `$ref` is a bare fragment inside the resource, otherwise the target's URI made relative to the resource (`dir/b.json#/0`, `../a.json#/1`), or absolute when scheme or authority differ. A proxy is written the same way from its proxy URI. A target in no resource is `#/` followed by its path from its root.
- A contained object that is also the root of a resource, and a containment proxy, are written as references.
- `serializeDefaultValues: true` also writes unset single attributes that have a default.
- Saving sends a touch notification for the resource's modified state (feature ID 3). Loading sends `ADD` for each root after the whole tree is built, then the loaded state (4), then the same touch. A rejected document still marks the resource loaded. Loading a loaded resource does nothing.
- On load, `eClass` may come anywhere in an object. A bare-fragment `$ref` becomes the object it names. A `$ref` with a resource part becomes a proxy with an absolute URI, even when it names the resource being loaded. `null` for a single feature is skipped, so an unsettable null does not survive a round trip. Values go in through the ordinary `add` and `set`, so opposites are set, duplicates in unique lists collapse, and an object of the wrong class is refused with `WrongType`.

**Sapwood never resolves while saving.** emfjson-jackson resolves a proxy it meets while saving when the target is loaded, and sends `RESOLVE`. Sapwood writes the proxy's URI and resolves nothing (ADR 0004). The scenarios avoid the case; the written document is the same.

**Where Sapwood is stricter.** emfjson-jackson's handling of malformed documents is not something to reproduce: several cases drop data silently, and a document with `null` in place of a list, or `null` inside one, sent it into an endless loop during recording. These cases are not in the suite. This is accepted as deviation D3 in `conformance/deviations.md` (December 2026). Sapwood's own behavior, covered by `packages/core/test/emfjson.test.ts`:

| Document | emfjson-jackson 2.3.0 (observed once) | Sapwood |
| --- | --- | --- |
| Root without `eClass`, or with an unknown class | Root dropped silently; unknown package fails | `IllegalArgument` |
| Contained object of an abstract type without `eClass` | Dropped silently | `IllegalArgument` |
| Document that is a string or number | Empty resource | `IllegalArgument` |
| One object or `null` where a list is expected; `null` in a list | Endless loop in at least one of these | `IllegalArgument` |
| Property with no persisted feature (unknown, transient) | Skipped; an entry in the resource's errors, with a notification | Skipped; an entry in `resource.errors`, no notification |
| Bare fragment that names nothing | Proxy with a relative URI (`//@items.9`) | Proxy with an absolute URI |
| `$ref` with a resource part and no `eClass` | Dropped silently | Proxy of the reference's type |
| Containment `$ref` | Proxy with a relative URI | Proxy with an absolute URI |

## Attribute values

Recorded in `emfjson/save-values` and `emfjson/load-values`:

| Data type | In memory (specification) | In the document |
| --- | --- | --- |
| `EBoolean`, `EInt`, `EShort`, `EByte`, `EDouble`, `EFloat` and their object forms | boolean, number | JSON boolean or number; `NaN` and the infinities as the strings `"NaN"`, `"Infinity"`, `"-Infinity"` |
| `ELong`, `EBigInteger` | bigint | JSON number of any size |
| `EBigDecimal` | `Decimal` | JSON number with every digit, scale included (`emfjson/load-decimals`, `emfjson/save-decimals`; added 2026-12-13) |
| `EChar` | one-character string | string |
| `EDate` | `Date` | `"yyyy-MM-ddTHH:mm:ss"`: seconds precision, no zone |
| `EByteArray` | `Uint8Array` | hex text in upper case |
| An enum | `EEnumLiteral` | the literal (not the name) |

The reader also takes what emfjson-jackson was recorded taking: a number as text (`"12"`), an integral number for a float and the reverse (`3.0` for an `EInt`), a date as epoch milliseconds or with a fraction or a `Z` (the fraction is ignored), and an enum list as literals. An unknown enum literal, an enum's name where its literal differs, a string of two characters for an `EChar` and a date without a time are refused with `IllegalArgument`.

**Big integers.** A JSON number above 2^53 does not survive `JSON.parse` or `JSON.stringify`. `saveEmfJson` therefore returns `bigint` for `ELong` and `EBigInteger`, `stringifyEmfJson` writes the document as text with them as plain numbers, and the reader takes a `bigint`, a number or digits in a string. `parseEmfJson` reads text with large integers kept exact (ADR 0007); a document read with `JSON.parse` is exact only up to 2^53. The suite's traces are plain JSON, so its scenarios stay within that range; the unit tests cover the rest.

**Exact decimals and floats** (added 2026-12-13). emfjson-jackson reads an `EBigDecimal` with every digit as written, `1.10` as `1.10`, and writes it back the same way. `parseEmfJson` therefore keeps a number whose text a JavaScript number would not give back (`1.10`, `1E+400`, `1.0E10`) as a `Decimal`, the reader takes it as it is for an `EBigDecimal` and as a number for any other type, and `saveEmfJson` returns a `Decimal` for an `EBigDecimal`, which `stringifyEmfJson` writes with its digits. An `EFloat` is held at single precision and written as the shortest number that reads back as the same float, `1.1` and not `1.100000023841858`, as Java writes a float; where that text differs from the double's, the writer returns it as a `Decimal` too. As for big integers, the traces hold plain JSON, so unit tests check the digits.

**Dates are UTC by default.** emfjson-jackson writes and reads dates in the JVM's time zone with no zone in the text, so the same document means different instants on machines in different zones. Sapwood uses UTC, which is what emfjson-jackson does on a machine set to UTC, unless a `timeZone` option names another zone (ADR 0028). The recorder pins the JVM to UTC so traces do not depend on where they are recorded. Milliseconds are lost on save, as in emfjson-jackson.

**Where emfjson-jackson does not read back what it writes.**

- *Enum lists.* It writes each element as a reference to the `EEnumLiteral` and then fails to load that document; it loads a list of literals. Sapwood writes literals, which both sides read, and also reads the reference form. This is the one place Sapwood's output differs from the recorded output, so enum lists are loaded but not saved in the suite.
- *Byte arrays.* It writes hex text and fails to load it. Sapwood writes the same text and reads it.

## Consequences

- Until 2026-12-13, `EFloat` values were held without rounding to single precision and `EBigDecimal` passed through unconverted. Both are now as Java EMF has them; see "Exact decimals and floats" above.
- With `serializeDefaultValues`, emfjson-jackson's date format was not recorded: the harness builds a plain mapper for options, which writes dates as epoch milliseconds.

- Derived and volatile features (`emfjson/derived-features`): a derived attribute is never written, also not under `serializeDefaultValues`, and is an unknown property on load. A derived reference is written and read like any other. Whether a feature is volatile plays no part. Transient features are not written.
- Not recorded, so not decided: an unsettable attribute with a default under `serializeDefaultValues`.
- An object contained in one resource and reached through a container that is a root of another got the fragment `/-1` from Java EMF. That is not reproduced or recorded.
- `uri.ts` holds the resolve and relativize helpers the format needs. They are internal until the `URI` class is designed.
- The resource's modified state is tracked since ADR 0010; loading and saving set it to false.
