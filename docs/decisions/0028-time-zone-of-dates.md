# 0028 · The time zone of dates

Date: 2026-12-14 · Status: accepted

## Context

Java EMF writes an `EDate` in the time zone of the machine it runs on, as a literal with that zone's offset (`2026-07-15T12:00:00.000+0200`), and reads a literal without an offset in that zone. emfjson-jackson does the same with local times that carry no offset. Sapwood wrote and read UTC only (ADRs 0006 and 0014), so a file Java EMF wrote outside UTC kept its instants but did not come back byte for byte. The user chose to add a time zone option, UTC by default.

## Decision

- **A `timeZone` option** names the zone dates are written in and the zone a literal without an offset is read in. It takes `UTC` (the default; also `Z` and `GMT`), a fixed offset (`+01:00`, `-0330`, `+05`, or Java's own spelling `GMT+05:30`), or an IANA name such as `Europe/Berlin`. An unknown name is refused with `IllegalArgument`.
  - `EFactory.createFromString` and `convertToString` take it as a third argument, `ConversionOptions`.
  - `saveXmi`, `createXmiFormat` and the new `XmiLoadOptions` of `loadXmi` take it. A format made by `createXmiFormat` also reads in its zone.
  - `saveEmfJson`, `loadEmfJson` and the new `createEmfJsonFormat` take it.
  - Change descriptions stay in UTC.
- **Named zones come from the platform.** `Intl.DateTimeFormat` gives a zone's offset at an instant, so the core still has no runtime dependency. Java and the platform each carry their own copy of the IANA database; Node 22 (tzdata 2026e) and the recorder's JVM agree on every instant recorded.
- **Java's rules, as recorded in ten zones** (`datatypes/dates-*`, `xmi/dates-time-zones`, `emfjson/dates-time-zones`):
  - From 1900-01-01T00:00Z on, the zone's history applies, local mean time included. An offset with seconds, such as St. John's −3:30:52 before 1935 or Dublin's −0:25:21 before 1916, gives the local time to the second, but the literal shows the offset to the minute (`-0330`). Such a literal does not read back as the same instant, in Java EMF or in Sapwood.
  - Before 1900, every zone is at its standard offset, without daylight saving. Sapwood takes the smaller of the zone's offsets on 1 January and 1 July 2100 as that offset. This rule is fitted: it matches Berlin, St. John's, Sydney, Moscow, Caracas, Apia, Dublin, Casablanca and Lord Howe as recorded, but it is not documented.
  - A local time that clocks skip, when they go forward, is read at the offset from before the change, so `02:30` in Berlin on 29 March 2026 is `03:30+0200`. A local time that occurs twice, when clocks go back, is the later instant. This held for daylight saving in both hemispheres, Lord Howe's half hour, Moscow's and Caracas's changes of standard offset, and the day Apia skipped in 2011.
- **The recorder runs each zone in its own JVM.** A scenario names its zone in a `timeZone` field. `RecordTraces` records scenarios without one in UTC, as before, then starts itself again in a new JVM for each zone named, since Java EMF and emfjson-jackson read the JVM's default zone. The TypeScript runner passes the field on as the `timeZone` option.

## Consequences

- With the zone Java EMF ran in, a file it wrote comes back byte for byte, daylight saving included (`xmi/dates-time-zones`).
- The default is unchanged: UTC, the same on every machine, which suits documents that travel between clients.
- Named zones depend on the platform's time zone data. A browser or Node with older data than the JVM's can give other offsets for the instants that the newer data changed.
- Not recorded: a zone whose standard offset changed recently enough that the January and July 2100 rule does not match Java's standard offset; time zone names inside literals (`PST`), which ADR 0014 already leaves out; and the `defaultValueLiteral` of an `EDate` attribute, which Sapwood still reads in UTC.
- Formats are found by a stored content type before the extension, so an application that uses a zoned format registers it for the content type (`application/json`, `application/xmi+xml`) as well as the extension.
