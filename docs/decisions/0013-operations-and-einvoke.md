# 0013 · Operations and `eInvoke`

Date: 2026-12-10 · Status: accepted

## Context

The specification lists `eInvoke` in the `EObject` contract and says behavior lives on the class, with operation bodies only from generated code. Java EMF's behavior was recorded in `operations/operation-ids`, `operations/invoke-dynamic` and `operations/invoke-ecore`.

## What the recordings show

- **Operation IDs** work like feature IDs: the supertypes' operations in `eAllSuperTypes` order, then the class's own. An overriding operation gets its own ID; the overridden one keeps its ID.
- **`isOverrideOf`**: the same name and parameter types, declared by the other operation's class or a subtype. An operation overrides itself.
- **`getOverride`** gives the most specific other operation of the class that overrides the one asked about, or null.
- **A dynamic object** answers `Unsupported` for every operation of its class, whatever the arguments, and `IllegalArgument` for an operation of another class. `EObject`'s operations (`eClass`, `eGet`, ...) count as another class's.
- **Ecore's own objects** run Ecore's operations: those of `EClass`, `EClassifier`, `EEnum`, `EPackage`, `EFactory`, `EOperation`, `EStructuralFeature`, `EModelElement` and `EGenericType`. Missing arguments are `IndexOutOfBounds`, arguments of the wrong kind `WrongType`, extra arguments are ignored, and a null argument list is an empty one.
- **An operation of another Ecore class** is not refused. Java EMF finds the operation by its number in the class that declares it, so `EObject.eResource` (number 2 in `EObject`) invoked on a class runs `getClassifierID` (number 2 in `EClass`).

## Decision

- **`eInvoke(operation, args)`** on every object. `BasicEObject` finds the operation's ID in the object's class and calls `eDerivedInvoke(id, operation, args)`, which a subclass overrides; without behavior it throws `Unsupported`. This is the hook generated code will use.
- **Errors are not wrapped.** Java EMF wraps what an operation throws in an `InvocationTargetException`; Sapwood throws the error itself. The conformance harness unwraps on the Java side.
- **Ecore's operations** are methods and properties on the metaobjects (`getOperationID`, `operationCount`, `getEOperation`, `getOverride`, `getFeatureType`, `classifierID`, `featureID`, `operationID`, `isOverrideOf`, `getEAnnotation`, `getEEnumLiteral`, `getEEnumLiteralByLiteral`, and `create`, `createFromString` and `convertToString` on `EFactory`), and `eInvoke` reaches them.
- **The by-number lookup is not reproduced.** It was at first; on 2026-12-11 the user chose to record a deviation instead. An operation that is not among the object's class's operations is `IllegalArgument` on Ecore's objects, as on dynamic ones (deviation D5 in `conformance/deviations.md`).
- **`EDataType.isInstance`** now checks the value against how the data type's values are held (number, bigint, boolean, string, `Date`, `Uint8Array`); it accepted anything before.

## Where Sapwood differs from Java EMF

Not recorded in the suite, because Java EMF's answer is a `NullPointerException` or an accident; unit tests cover Sapwood's side:

- A null where an operation needs an object, and an operation number the object's class does not have: `IllegalArgument` (Java EMF: `NullPointerException`).
- A factory creates only classes of its own package: `IllegalArgument` otherwise. Java EMF's Ecore factory, given a class of another package, creates the Ecore class with the same classifier number.
- `EStructuralFeature.getContainerClass` is always null; on Java EMF it is a Java class for generated models.

## Consequences

- `eInvoke` on `EObject`'s own operations does nothing useful on any object, as on Java EMF.
- Invocation delegates (bodies named by annotations, such as OCL) are not built; the specification rules out bodies from model content.
- `convertToString` is recorded only for enums and `EInt`, and `createFromString` for enums, `EInt` and `EString`.
