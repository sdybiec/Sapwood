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
3. **Follow the roadmap.** Current phase: **3 (editing and the reference server)**. Its scope: the editing domain (commands, command stack, validation), the Java reference server with the Sapwood Protocol's messages and Cambium upgrades, and the sync add-on (pending queue, rebase); status is in `docs/roadmap/phase-3.md`. Its gate is that end-to-end and rebase scenarios pass against the server. Phases 0, 1 and 2 are complete. Don't start later-phase packages (UI bindings, browser storage, Model Hub adapter) until phase 3's gate passes.
4. **Record decisions.** Non-obvious design decisions go in `docs/decisions/NNNN-title.md` (short ADRs: context, decision, consequences).

## TypeScript conventions

- Strict mode, ES2022 target, ESM only, no default exports.
- `@sapwood/core` has **no runtime dependencies**. Add-ons depend on the core, never the reverse.
- Anything not exported from a package's `src/index.ts` is internal.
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
```

## Related projects

- Cambium (model evolution): github.com/sdybiec/EMF-Model-Evolution
- Tessera (model partitioning): github.com/sdybiec/EMF-Model-Partitioning
- Bindery (EMF persistence): github.com/sdybiec/Bindery
