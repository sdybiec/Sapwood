# 0037. Feature types are resolved where they are needed

## Context

A metamodel read from an `.ecore` file refers to Ecore's own data types by namespace URI (`http://www.eclipse.org/emf/2002/Ecore#//EInt`). Reading leaves each such `eType` a proxy (`proxies/registered-package`), and Sapwood resolves proxies only when asked (ADR 0004). Used as it was read, such a metamodel was quietly wrong:

- a default value read as `null` instead of `0` or `false`;
- the change format wrote a set value as missing, so a server read the feature as unset;
- the XMI writer failed with a `TypeError`.

The upgrade tests (ADR 0036) hit the change format case and worked around it with `resolveAll`.

Java EMF resolves such a type in place, with a `RESOLVE` notification, wherever it needs the type. Recorded in `proxies/registered-package-types`:

- reading a default value;
- reading an unset value;
- setting a value;
- saving an object, which resolves the type of every feature of its class, set or not.

Reading `eType`, or the derived `eAttributeType` and `eReferenceType`, with `eGet` leaves the proxy.

## Decision

- `ETypedElement.eResolvedType()` (internal) resolves `eType` in place when its target can be found without loading: in a resource of the element's resource set, or in a registered package, as `ResourceSet.getEObject` finds it. It sends `RESOLVE` as `resolveFeature` does. A proxy that can't be found that way stays a proxy, and nothing is loaded.
- The `eAttributeType` and `eReferenceType` accessors go through it. Both are used wherever the runtime needs a feature's type, so default values, unset values, value conversion and type checks resolve as Java EMF does. Reading the derived features with `eGet` still doesn't resolve.
- The XMI writer resolves the type of each feature of an object's class before writing it, as Java EMF's save does.
- A data type that is still a proxy after that can't convert values. The change format and the XMI writer now fail with `IllegalState`, naming the proxy, instead of writing the value as missing.

## Consequences

- A metamodel read from a file can be used without `resolveAll`. The upgrade tests no longer call it.
- The scenario doesn't pin every place Java EMF resolves a type. Java EMF also resolves the types of all attributes when an object is added to a resource. And once read, it keeps returning the first value of the derived `eAttributeType` and `eReferenceType` after `eType` is resolved. Both are details of its implementation, so the scenario reads the types it needs before those points.
- Resolution that would need loading is still explicit and asynchronous (ADR 0004).
