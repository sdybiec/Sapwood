# @emf-sapwood/validation

Validation for **Sapwood for TypeScript**: Java EMF's built-in checks, with its diagnostic codes, and constraints of your own. It needs only `@emf-sapwood/core`. One model. Every platform.

Status: phase 3. The built-in checks are checked against traces recorded on Java EMF (`conformance/scenarios/validation`).

```ts
import { globalValidators, validate } from "@emf-sapwood/validation";

globalValidators.addConstraint(bookClass, (book, context) => {
  if (book.eGet("pages") === 0) {
    context.warning("A book should have pages");
  }
});

const diagnosis = await validate(library); // the library and everything it contains
diagnosis.severity; // "ok", "info", "warning", "error" or "cancel"
diagnosis.children; // one per problem: { severity, source, code, message, data }
```

The built-in checks are Java EMF's, with its codes (`EObjectDiagnosticCode`): multiplicity, proxies that cannot be resolved, references to objects in no resource, opposites that do not pair, IDs and keys. Validation resolves the proxies the objects hold, so it is asynchronous.

A constraint for a class also covers its subclasses. It reports through `context.error`, `context.warning` and `context.info`.

See [ADR 0033](https://github.com/sdybiec/Sapwood/blob/main/docs/decisions/0033-validation.md) and [ADR 0047](https://github.com/sdybiec/Sapwood/blob/main/docs/decisions/0047-validation-package.md).
