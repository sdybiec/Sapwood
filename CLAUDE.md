# Sapwood — guidance for Claude Code

Sapwood makes EMF a cross-platform modeling architecture: Ecore defines the model, the Sapwood Protocol defines changes, and Java and TypeScript provide interoperable implementations. The main product here is **Sapwood for TypeScript**, a clean-room Ecore runtime other projects reuse. The Java side exists to test it.

The specification is `docs/spec/sapwood-spec.md`. When code and spec disagree, the spec wins unless the user says otherwise; propose a spec change rather than drifting from it.

## Clean-room rules (non-negotiable)

- Never port, translate or paraphrase source code from Java EMF (`org.eclipse.emf.*`), ecore.js, ecore-ts, soft.ts, CrossEcore or any other Ecore implementation. Do not open their source files to "check how they did it."
- Allowed sources: the Ecore metamodel (`Ecore.ecore`), the GenModel metamodel (`GenModel.ecore`, for reading `.genmodel` files), Java EMF's published Javadoc, the EMF book, the specification in this repo, and **behavior observed through the conformance suite** (recorded Java EMF traces).
- When EMF behavior is unclear, write a conformance scenario, record it on Java EMF via the reference server, and implement to the trace. Do not guess.
- The Java code in `java/` may use Java EMF as a library (it is the oracle); that is not porting.

## How to work

1. **Conformance first.** For any core behavior, add or extend a scenario in `conformance/scenarios/`, then make it pass. A feature without a scenario is not done.
2. **Small, reviewable steps.** One behavior per commit where practical. Run `npm test` and `npm run typecheck` before committing.
3. **Follow the roadmap.** Current phase: **4 (add-ons and release)**. Its scope: storage handlers and the browser cache, UI bindings, the Model Hub adapter, partitioning with Tessera, and the npm release; status is in `docs/roadmap/phase-4.md`. Its gate is version 1.0 published and adopted by a first project (Bindery first, per the spec). Phases 0 to 3 are complete.
4. **Merging a version publishes it** (ADR 0070). A pull request that changes the packages' version, or gives `java/pom.xml` a `revision` without `-SNAPSHOT`, releases to npm or Maven Central when it is merged, permanently. Say so before merging one, and never put a version change in any other pull request.
5. **Record decisions.** Non-obvious design decisions go in `docs/decisions/NNNN-title.md` (short ADRs: context, decision, consequences).

## TypeScript conventions

- Strict mode, ES2022 target, ESM only, no default exports.
- `@emf-sapwood/core` has **no runtime dependencies**. Add-ons depend on the core, never the reverse.
- Anything not exported from a package's `src/index.ts`, or tagged `@internal`, is internal; `@internal` members are stripped from the published types. A change to the public API also changes its report in `api/`: run `npm run build && node scripts/api/report.mjs` and commit the report (ADR 0058).
- Values live in a slot array indexed by feature ID; behavior (computed derived features, operations) lives on the class, never in instance slots. A derived feature the class does not compute is a stored value like any other, as in Java EMF.
- Every change to a feature emits exactly one typed `Notification` (see the spec's notification table). A call that changes several features, such as an opposite update or setting `eType`, emits one per feature changed, in Java EMF's order.
- Tests use Vitest and sit in `packages/<name>/test/`.

## Java conventions

- Java 17, Maven. Modules: `sapwood-java` (protocol adapter over EMF), `sapwood-reference-server`, `sapwood-conformance-harness`.
- Cambium runs here, on the server; the TypeScript runtime never migrates models.

## Writing

- American spelling in code, comments and docs.
- Product names: **Sapwood**, **the Sapwood Protocol**, **Sapwood for TypeScript**, **Sapwood for Java**. Lowercase `sapwood` only in identifiers.
- Tagline, when used: **One model. Every platform.**
- Brand assets and rules: `docs/brand/README.md`.

## Commands

```bash
npm install          # install workspace dependencies
npm run build        # build all packages
npm run typecheck    # tsc --noEmit across packages
npm test             # run Vitest across packages
npm run docs:build   # build the documentation site (after npm run build)
```

## Related projects

- Cambium (model evolution): github.com/sdybiec/EMF-Model-Evolution
- Tessera (model partitioning): github.com/sdybiec/EMF-Model-Partitioning
- Bindery (EMF persistence): github.com/sdybiec/Bindery
