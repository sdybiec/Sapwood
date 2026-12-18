# 0047 · Validation is a package of its own

## Context

Validation (ADR 0033) was built in `@emf-sapwood/edit`, where the specification's package table placed it, and the specification left open whether it should stay there, move into the core, or become a package of its own. It is one module that imports only `@emf-sapwood/core`: nothing else in `@emf-sapwood/edit` uses it, and neither does `@emf-sapwood/sync`. An application that only reads and checks models had to take the editing package, and with it `@emf-sapwood/change`, to validate.

## Decision

- **A new package, `@emf-sapwood/validation`**, holds `Diagnostician`, `ValidatorRegistry`, `globalValidators`, `validate`, the `Diagnostic` type and `EObjectDiagnosticCode`, unchanged. It depends only on the core, so it runs wherever the core does, workers included.
- **`@emf-sapwood/edit` no longer exports validation.** Nothing in it validates today; if commands come to validate, the editing package can depend on `@emf-sapwood/validation`, never the reverse.
- **The validation scenarios now say `"requires": "validation"`**, and the new package's test runs them with the validate step and the XMI steps. Their traces are unchanged: a trace does not record what a scenario requires.
- **Not in the core**: the core stays the model runtime with no extra weight for applications that never validate, as `@emf-sapwood/xmi` and `@emf-sapwood/change` are kept out of it.

## Consequences

- One more package to publish. Importing validation from `@emf-sapwood/edit` stops working; the package is unreleased (0.0.0), so there is nobody to migrate.
- `@emf-sapwood/edit` lost its development dependency on `@emf-sapwood/xmi`, which only its validation scenarios needed.
- The Java reference server's `--validate` (ADR 0040) uses Java EMF's own validation and does not change.
