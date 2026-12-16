# 0046. The Java EMF baseline and how its changes are tracked

## Context

Every trace is recorded on one Java EMF release, which the trace names (`"oracle": "Java EMF ecore 2.44.0, xmi 2.41.0"`), and Sapwood implements to the traces. Java EMF keeps releasing. A later release can change behavior Sapwood copied, fix something Sapwood reproduces as an accident (deviations D4 and D5), or change nothing a scenario sees. The specification left open which release is the oracle and how its changes are tracked.

Re-recording on Ecore 2.43.0 in place of 2.44.0 changes four traces beyond the line naming the oracle (`containment/wrong-type`, `contents/contents-and-cross-references`, `emfjson/load-types`, `xmi/load-errors`), so releases do differ in what the suite sees.

## Decision

- **The baseline is pinned.** `java/pom.xml` pins Ecore, XMI, Change, Edit and now Common (`emf.common.version`, 2.47.0, which Ecore 2.44.0 itself names), the newest releases on Maven Central in December 2026. Traces change only when the pins do.
- **A weekly canary watches the newest releases.** `java/emf-canary.sh`, run each Monday by the `EMF canary` workflow and by hand from its button, re-records every trace on the newest release of each artifact without touching the pins. It fails, listing the traces, when any trace changes beyond its `oracle` line, and keeps the diff as an artifact. Releases that change nothing it sees pass quietly.
- **A newer behavior becomes the baseline.** When the canary fails, the baseline is bumped in a pull request: the pins move, the traces are re-recorded (the traces job shows the same changes), Sapwood is changed to match, and the bump is noted in the log below. A deviation that a release makes unnecessary is closed. Keeping old behavior is an exception that needs a deviation of its own.

## Consequences

- The oracle stays reproducible: the same pins give the same traces on every machine and in CI.
- A behavior change in Java EMF is seen within a week of its release, as a list of scenarios, before anyone depends on it.
- Bumping is deliberate work: each changed trace is a change to Sapwood, reviewed like any other.

## Baseline log

| Date | Baseline | Note |
| --- | --- | --- |
| December 2026 | Ecore 2.44.0, XMI 2.41.0, Change 2.18.0, Edit 2.25.0, Common 2.47.0 | The baseline when tracking began. |
