# 0033 · Validation

## Context

The specification asks for "an `EValidator` registry with multiplicity, type, containment and unique-ID checks built in, and TypeScript constraint functions per class. Results are `Diagnostic` trees with severity, message and the objects concerned." Java EMF's `Diagnostician` is the oracle for the built-in checks. Its messages name objects by their Java identities (`DynamicEObjectImpl@68b32e3e`), so they cannot be compared across runtimes; its severities, sources, codes and data can.

## Decision

- **In `@sapwood/edit`**, as the specification's package table places it: `Diagnostician`, `ValidatorRegistry`, `validate`, the `Diagnostic` type and the codes of the built-in checks (`EObjectDiagnosticCode`).
- **Asynchronous.** Java EMF's validation resolves the proxies an object holds, loading resources as needed, and replaces them in place. Sapwood resolves proxies asynchronously, so `validate` returns a promise. An object outside a resource set has nothing to resolve through; its proxies are reported.
- **A diagnosis, as recorded** (`validation/multiplicity`, `validation/references`, `validation/ids-and-keys`, `validation/order`, on Java EMF 2.44.0):
  - The root has the object validated as its data, source `org.eclipse.emf.ecore`, code 0, and the severity of its most serious child. Every problem is a direct child, for the object and everything it contains, in content order.
  - For each object, in this order:
    1. **Multiplicity (code 1)**: a required single-valued feature that is not set, or a many-valued feature with fewer values than its lower bound or more than its upper bound. An empty string counts as set. One child per feature, with the object and the feature.
    2. **Proxies (code 4)**: after resolution, each proxy a cross reference still holds, value by value, with the object, the reference and the proxy.
    3. **References out of any resource (code 3)**: for an object in a resource, each object a cross reference holds that is in no resource. An object in another resource is fine, and an object in no resource may refer to anything.
    4. **IDs (code 12)**: an object whose ID the resource gives to another, earlier object, with the object, that object and the ID.
    5. **Keys (code 13)**: for a many-valued reference with keys, each value whose key an earlier value also has, with the owner, the reference, the value and the last earlier value with that key. A missing key is a key like any other.
- **The same source and codes as Java EMF** for the built-in checks, so a diagnostic from the reference server and one made in TypeScript read alike. The messages are Sapwood's own, naming objects by class and place (`'Node mem:/m.xmi#/'`).
- **Constraints in TypeScript**, per class: `registry.addConstraint(eClass, (object, context) => …, { source, code })`. A constraint for a class applies to its subclasses. They run after the built-in checks, supertypes' before the class's own, each class's in the order added, and report through `context.error`, `warning` and `info`; the object is the first datum. `globalValidators` is the registry `validate` uses.

## Consequences

- The built-in checks the scenarios record are the ones Sapwood has. Java EMF has more that its API cannot easily break (opposites that do not pair, values of the wrong type) or that need its extended metadata (facets of data types, which Sapwood leaves out, ADR 0019); they are not here, and are not recorded.
- Not recorded: derived and container references, feature maps, and an object referring to one in another resource set.
- The reference server does not validate changes yet: a change it cannot read is rejected as `validation`, but nothing checks the model it leaves.
