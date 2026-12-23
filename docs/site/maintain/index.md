# Maintaining Sapwood

For maintainers of Sapwood itself. Contributors start with the repository's `CLAUDE.md` and `docs/spec/sapwood-spec.md`.

## Releases

| What | Where it goes | How |
|---|---|---|
| Sapwood for TypeScript, twelve packages at one version | npm, `@emf-sapwood/*` | [Releasing to npm](./npm) |
| Sapwood for Java, `sapwood-java` | Maven Central, `com.humanfactor.sapwood` | [Releasing to Maven Central](./maven-central) |

Merging a pull request that sets a new version publishes it. The registry's workflow tests the commit, tags it (`typescript-vX.Y.Z` for npm, `sapwood-java-vX.Y.Z` for Maven Central), publishes, creates the GitHub release from the changelog, and checks what the registry serves. The changelogs are [Sapwood for TypeScript's](/reference/changelog) and [Sapwood for Java's](https://github.com/sdybiec/Sapwood/blob/main/java/CHANGELOG.md).

## Behavior is recorded, not guessed

Sapwood is a clean-room implementation: its behavior comes from Java EMF traces recorded by the [conformance suite](./conformance), never from another implementation's source.

- A new behavior starts as a conformance scenario, recorded on Java EMF by the harness, then implemented until both runtimes produce the same trace.
- The Java EMF release the traces are recorded on is pinned. A weekly **EMF canary** workflow re-records every trace on the newest releases and fails, listing the traces that changed, when behavior differs. Moving the baseline is a pull request that bumps the pins and re-records; Sapwood then follows the new behavior.
- Where Sapwood deliberately differs from Java EMF, the difference is recorded in `conformance/deviations.md`.

## Checks in CI

| Job | What it checks |
|---|---|
| typescript | Type checks, tests, the API reports in `api/`, the core's size budget |
| java | Sapwood for Java's tests, including the reference server's |
| traces | Re-records every conformance trace on Java EMF and fails on any difference |
| end-to-end | The sync client against the reference server, across processes |
| docs | Builds this site |

## API reports

The public API of each package is recorded in `api/`. A change to it shows there in review: run `npm run build && node scripts/api/report.mjs` and commit the report.
