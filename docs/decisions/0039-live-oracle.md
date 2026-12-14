# 0039. The live oracle

## Context

The specification asks for a live oracle: "any scenario can run against Java EMF on demand, so new scenarios get expected results without a separate recording step." Until now every trace came from the recorder (`RecordTraces`), which rewrites all of `conformance/traces/**` in one Maven run and has to be committed before the TypeScript suite can check a new scenario.

## Decision

- **Harness:** `dev.sapwood.conformance.Oracle` runs one scenario on Java EMF and returns its trace, with the same `ScenarioRunner` the recorder uses. Each run loads its metamodels afresh, so a metamodel or fixture edited since the last run is read as it is now. Runs are one at a time.
- **Time zones and assertions:** a scenario runs in the oracle's own JVM when that JVM's default zone is the scenario's (`timeZone`, or UTC) and Java EMF's own `assert`s are off, as in the recorder. Otherwise it runs in a JVM of its own, started in that zone without assertions. With `-ea`, some of Java EMF's asserts reject operations that the recorder, run without them, records.
- **Server:** `--conformance <dir>` turns the oracle on, over the HTTP fallback (ADR 0035). `POST /oracle` with a scenario answers `{"type": "trace", "trace": ...}`. A body that isn't a scenario, a metamodel path outside the conformance directory, an unknown zone, or a scenario that fails on Java EMF answers with an `error` and status 400. Without `--conformance` the route answers 404. It isn't a Sapwood Protocol message: it is test infrastructure that runs beside the protocol on the same port.
- **TypeScript harness:** with `SAPWOOD_ORACLE` set to that HTTP address, every conformance test gets its trace from the oracle as it runs, with the accepted deviations applied as usual, and may take up to a minute. Without it, traces are read from the recorded files as before, and a scenario that has none fails with a message naming both ways to get one.
- **Versions in traces:** the versions of Java EMF and emfjson-jackson that a trace names now come from a resource file Maven fills at build time, not from system properties set by the exec plugin. The child JVMs that record zoned scenarios never got those properties, so their 12 traces said `Java EMF unknown`; re-recorded, they name the versions, with no other change.

## Consequences

- A new scenario can be written and checked against Java EMF in one step: start the server with `--conformance`, then run the TypeScript tests with `SAPWOOD_ORACLE`. Recorded traces stay the source of truth for CI and for anyone without a JVM, so a new scenario's trace is still recorded and committed before it's merged.
- The server's tests run every scenario through `POST /oracle` and check that it answers with the trace the recorder wrote. Some traces depend on the Java release that records them: dates in named zones on its zone data, and `datatypes/floats` on Java 19's change to the digits `Double.toString` and `Float.toString` pick (JDK-4511638; Sapwood for TypeScript matches the newer rule, which is also JavaScript's). On a release other than 21, which recorded the traces, those scenarios are checked for their shape only.
- CI's `traces` job, on Java 21, runs that test in full, and also runs the whole TypeScript suite against the live oracle.
- The server reads any file under the conformance directory a scenario names. It listens on localhost only and is not hardened, like the rest of the reference server.
