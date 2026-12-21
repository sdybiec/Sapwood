# 0069. Documentation site

Date: 2026-12-21

## Context

Sapwood's documentation was its READMEs, the specification, the ADRs and a one-page landing page from phase 0 (`docs/site/index.html`). That serves contributors, not the people who use Sapwood: developers building applications on Sapwood for TypeScript, and operators who publish models with Cambium, run a Sapwood Protocol server, or release Sapwood itself. The API was visible only in the API reports in `api/`.

## Decision

- **A VitePress site in `docs/site`**, built with the workspace's own toolchain (Vite, already used by Vitest), with local search, light and dark themes, and the brand's colors and marks. It replaces the phase 0 landing page.
- **Sections by reader:** Guide (developers), Packages, Operate (model publishers and server operators), Maintain (release maintainers), and Reference.
- **One source for each text.** Pages that already exist as files in the repository, the package READMEs, `java/README.md`, the protocol and architecture specifications, the changelog, `RELEASING.md`, `java/RELEASING.md` and `conformance/README.md`, are copied into the site at build time by `scripts/docs/import.mjs`, with their links rewritten, and are not committed there. Only pages written for the site live in `docs/site`.
- **The API reference is generated** by API Documenter from API Extractor's doc model (`scripts/docs/api.mjs`), the same tool that writes the API reports, so it shows exactly the published types, without `@internal` members.
- **GitHub Pages**, deployed by the `Docs` workflow on every push to `main`; pull requests build the site, so a broken link or page fails review. The site lives at `https://sdybiec.github.io/Sapwood/`.
- The getting-started example is a file (`docs/site/guide/examples/getting-started.ts`) included in its page, so it can be run and type-checked.

## Consequences

- `npm run docs:dev` serves the site and `npm run docs:build` builds it, both after `npm run build`.
- VitePress's markdown attributes plugin is off: API Documenter writes object types such as `{ begin?(): void; }` as text, which the plugin would read as attributes.
- The repository's Pages settings must have GitHub Actions as their source.
- Imported pages are edited in their source files; the site marks them as generated and links to the source.
