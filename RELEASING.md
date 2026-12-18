# Releasing Sapwood for TypeScript

The eleven packages are published to npm under the organization `emf-sapwood` (`@emf-sapwood/core` and so on), all at one version, by the workflow **Publish Sapwood for TypeScript to npm** (`.github/workflows/npm-publish.yml`). Sapwood for Java has its own steps in [`java/RELEASING.md`](java/RELEASING.md). See [ADR 0051](docs/decisions/0051-publishing-to-npm.md).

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

1. **Set the version** on every package and on the dependencies between them, then update the lockfile:
   ```bash
   node scripts/release/set-version.mjs 0.2.0
   npm install
   ```
   Add the version's section to [`CHANGELOG.md`](CHANGELOG.md). Commit the change and merge it into `main`. CI runs `scripts/release/check-packages.mjs` on every pull request.
2. **Create a GitHub release** on that commit, tagged `typescript-v0.2.0`, with the version's section of [`CHANGELOG.md`](CHANGELOG.md) as its notes.
3. **Run the workflow** from the repository's Actions tab, choosing the tag (not `main`). Tick `dry_run` first to see what would be published. The workflow typechecks, tests, builds and checks the packages, then publishes them in dependency order, skipping any already on npm.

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
node scripts/api/report.mjs --check
```
