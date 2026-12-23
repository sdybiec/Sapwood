# 0071. Publish on merge

Date: 2026-12-23

## Context

A release took several steps by hand (ADR 0048, ADR 0051): merge the version, create a tagged GitHub release, run the publishing workflow on the tag, for npm once as a dry run and once for real, for Maven Central click **Publish** in the Portal, then check the registry and merge a second pull request that recorded the release in the README, the ADR, the changelog and the roadmap. Only one of them is a decision: whether to publish.

Vellum's release workflow creates its own tag and draft release when started by hand, which removes some of these steps, but its npm and Maven Central publishes are still started separately.

## Decision

- **Merging a new version into `main` publishes it.** Both publishing workflows run on every push to `main`. Their first job (`scripts/release/plan.mjs`) reads the version the sources state and releases it if it has no tag. The merge is the approval, so the release pull request is the place to review the version and its notes.
- **What counts as a new version:** for npm, the packages' version. For Java, a `revision` without `-SNAPSHOT`; between releases it has one.
- **Order:** check, tag, publish, GitHub release, verify. The tag comes before anything irreversible and names the commit published. A tag held by another commit means the version is taken, so a later merge can't add packages from different sources to a half-published version.
- **Runs can be repeated.** Each step skips what is already done; a run that stopped is finished by re-running its failed jobs or by running the workflow on the tag.
- **CI checks a release before the merge** (`scripts/release/check-release.mjs`): dated notes in the changelog and, for npm, a dry run.
- **The changelog is the only record of a release.** Its section becomes the GitHub release's notes. The README, ADRs and roadmap no longer state the current version. Sapwood for Java gets its own, `java/CHANGELOG.md`.
- **The publishing workflows keep their file names,** since each npm package's trusted publisher names `npm-publish.yml`.
- **Least permission per job:** only the tag and release jobs can write to the repository, and only the npm publish job can request an OIDC token.
- **The logic is in scripts** that run locally and have tests (`scripts/release/release.test.mjs`); the workflows are wiring.

Not chosen: a GitHub environment that asks for approval before publishing, a second approval of the same decision, which can be added to the `publish` jobs later; and release-please or Changesets, which would add a dependency and replace hand-written notes.

## Consequences

- One step per release for a person: approving the merge. The exceptions are npm's: a new package's first publish needs a short-lived `NPM_TOKEN`, then a trusted publisher.
- A pull request that changes a version must be read as a publish. npm and Maven Central versions are permanent.
- A failure after the tag needs someone to re-run the workflow; nothing retries by itself.
