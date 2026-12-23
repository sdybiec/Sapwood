# Releasing Sapwood for TypeScript

The twelve packages are published to npm under the organization `emf-sapwood` (`@emf-sapwood/core` and so on), all at one version. **Merging a pull request that sets a new version publishes it**: the workflow **Publish Sapwood for TypeScript to npm** (`.github/workflows/npm-publish.yml`) runs on every push to `main` and releases the packages' version if it has no tag yet. Sapwood for Java has its own steps in [`java/RELEASING.md`](java/RELEASING.md). See [ADR 0051](docs/decisions/0051-publishing-to-npm.md) and [ADR 0071](docs/decisions/0071-publish-on-merge.md).

## One-time setup

1. **The organization.** `emf-sapwood` on npmjs.com, on the free plan for public packages.
2. **The first publish.** npm sets a trusted publisher up on a package's settings page, so the packages need to exist first. For the first release, and for any release that brings a new package (`signals`, `react` and `modelhub` are new after 0.1.0; `jsonforms` after 0.2.0):
   - On npmjs.com, create a granular access token with read and write access to the `emf-sapwood` organization's packages, with **Bypass two-factor authentication (2FA)** ticked and a short expiry, such as 1 day. Without the bypass, npm refuses the upload with `EOTP` (a one-time password is required), since a workflow can't type one. If the option is missing, the organization's settings may disallow tokens; allow them for the first release.
   - Save it in the repository as an Actions secret named `NPM_TOKEN`.
3. **Trusted publishers.** Once the packages are on npm, open each one's **Settings → Trusted Publisher** and add GitHub Actions with:
   - Organization or user: `sdybiec`
   - Repository: `Sapwood`
   - Workflow filename: `npm-publish.yml`
   - Environment: leave empty

   Do this for every package: `core`, `xmi`, `change`, `storage`, `validation`, `signals`, `edit`, `jsonforms`, `modelhub`, `codegen`, `sync`, `react`. Then delete the `NPM_TOKEN` secret and revoke the token. A trusted publisher must be used for a publish within 2 days of being added, or it expires; the next release does that.

## A release

1. **Open the release pull request.** Set the version on every package and on the dependencies between them, which also turns the changelog's `Unreleased` section into the version's, dated today; then update the lockfile:
   ```bash
   node scripts/release/set-version.mjs 0.6.0
   npm install
   ```
   CI checks what the release needs (`scripts/release/check-release.mjs`): the version's notes are in [`CHANGELOG.md`](CHANGELOG.md), and npm's dry run passes for every package. It also says, as a notice on the run, that merging will publish.
2. **Merge it.** This is the step that can't be undone. The workflow then:
   1. typechecks, tests, builds and checks the packages, and stops here if a package is new and there is no `NPM_TOKEN` (see the one-time setup);
   2. tags the merge commit `typescript-vX.Y.Z`;
   3. publishes the packages in dependency order, with provenance;
   4. creates the GitHub release, with the changelog's section as its notes;
   5. installs every package from npm in an empty project, verifies the signatures and attestations, and imports each one.

There is nothing to record afterwards: no document but the changelog states the current version.

A prerelease such as `1.0.0-rc.1` works the same way; npm gives it the tag `next` rather than `latest`.

### If a run stops partway

- **Before the tag:** nothing was published. Fix the problem in a pull request; merging it runs the release again.
- **After the tag:** the version belongs to the tagged commit, so later merges don't release it. Fix what stopped it (a lapsed trusted publisher, an npm outage), then use **Re-run failed jobs** on that run, or run the workflow from the Actions tab on the tag with `dry_run` unticked. Packages already on npm, an existing tag and an existing release are skipped. If the code itself has to change, release the next version.

Versions before 1.0 may break the API in any minor release (0.2.0 after 0.1.x); fixes go out as patches (0.1.1).

## A bad release

npm versions are permanent. Within 72 hours of publishing, a version that nothing depends on can be unpublished (`npm unpublish @emf-sapwood/core@0.2.0`), but its number can never be used again. After that, deprecate it and release a fix:

```bash
npm deprecate @emf-sapwood/core@0.2.0 "Broken: use 0.2.1"
```

## Checking without publishing

```bash
npm run build
node scripts/release/check-packages.mjs
node scripts/release/check-release.mjs
node scripts/api/report.mjs --check
```

Or run the workflow from the Actions tab on any branch with `dry_run` ticked, its default.
