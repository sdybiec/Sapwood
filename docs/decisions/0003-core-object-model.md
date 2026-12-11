# 0003 — Core object model for the phase 0 spike

Status: accepted (December 2026)

## Context

Phase 0 must settle feature IDs, slot storage, typed notifications, and containment and opposite handling against recorded Java EMF traces before most of the core is written.

## Decision

- **One base class.** `BasicEObject` backs dynamic objects, Ecore's own metaobjects and, later, generated classes. Ecore's metaobjects (`EClass`, `EReference`, ...) are subclasses whose accessors read slots by Ecore's feature IDs.
- **Slots.** Values live in an array indexed by feature ID. `undefined` means unset; `null` is a value. An unsettable feature is set when its slot is not `undefined`; any other single-valued feature is set when its value differs from its default. Many-valued features hold their `EList` in the slot, created on first use.
- **Containers are not slots.** An object stores its container and the container's containment feature. A container-side opposite (such as `Book.shelf`) is derived from them, so the two can never disagree.
- **Feature IDs** follow Java EMF's rule, confirmed by `bootstrap/inheritance-feature-ids`: walk supertypes depth first, keep each class once at its first occurrence, then concatenate their own features and finally the class's own.
- **Ecore bootstrap.** Ecore is built from a data table (ADR 0002) by writing slots directly, then frozen and registered. Accessors on metaobjects hard-code Ecore's own defaults so reading a feature never recurses into the metamodel. Derived features are computed by methods on the class.
- **Freezing.** Registering a package freezes it: its objects reject changes and its classes cache their computed feature tables.
- **Notification order.** Inverse updates notify first, on the other objects, and the operation's own notification comes last. Removal from an old container or opposite comes before the addition to the new one. Batch operations of exactly one element notify as single `ADD` or `REMOVE`.
- **Errors** are `SapwoodError` with a neutral `kind`, the one the conformance suite compares.
- **Derived and volatile features (added in phase 1).** Recorded in `derived/*`: on Java EMF's dynamic objects, `derived` and `volatile` do not change how a feature behaves. It is stored, read, set, unset, contained, listed in contents and cross-references, and its proxies are resolved, like any other feature. Sapwood first refused to read a derived feature unless the class computed it. Now a class computes a derived feature by overriding `eDerivedGet`, as Ecore's metaobjects do, and a derived feature the class does not compute is stored in its slot. A computed feature still refuses writes. Values stay in slots and behavior stays on the class; `derived` alone no longer implies behavior. The specification and `CLAUDE.md` were reworded to say so, at the user's request (2026-12-10).
- **Not changeable.** Setting or unsetting a feature that is not changeable throws `IllegalArgument`, as recorded; it was `Unsupported` before.

## Consequences

- Generated classes can subclass `BasicEObject` and use the same slot accessors; nothing is name-keyed at runtime.
- Unfrozen metamodels recompute their feature tables on each call. That keeps editing simple and only costs while a metamodel is being built.
- Containment cycles are rejected, unlike Java EMF (accepted deviation D1).
- A class can take over setting one of its features through the `eCustomSet` hook when a change has to keep other features in step. `ETypedElement` and `EGenericType` use it: setting `eType` or `eGenericType` changes both, and each change sends its own notification, in the order recorded on Java EMF (`generics/*`). "One notification per state change" therefore means per feature changed, not per call.
- `eSuperTypes` with `eGenericSuperTypes`, and `eExceptions` with `eGenericExceptions`, are pairs of stored lists of equal length. Callers see them through list views (the `eListView` hook) that change both and notify for both. The views reproduce Java EMF's recorded quirks on the classifier list: `ADD` and `REMOVE` report `wasSet` as false, and `REMOVE_MANY` reports each index shifted by its place in the batch. The `REMOVE_MANY` position is a formula fitted to the recorded cases (`first - (count - 2)`, at least -1), not a rule from documentation. If these quirks are not worth keeping, they are candidates for an accepted deviation.
- A generic type keeps its raw type, as Java EMF does, and works it out again only when its classifier or type parameter is set, when the parameter's bounds change, and when a typed element takes it as its generic type. Joining or leaving a super type or exception list, or leaving a typed element, keeps it. With a type parameter, the raw type is the first bound that fits where the type is held (`generics/type-parameter-bounds`, `generics/raw-type-by-holder`, `generics/raw-type-in-type-lists`). A wildcard is `EJavaObject` everywhere.
- A type parameter keeps weak references to the generic types that use it, so that a change to its bounds can be reported by them first; the bounds list holds back its own notification until they have (`holdingNotifications`). Java EMF's order among several such generic types changes from run to run, so `generics/shared-type-parameter` marks those steps `unordered`; Sapwood uses the order in which they took the parameter.
- Because the raw type is kept, resolving a proxy updates it or the classifier, not both, exactly as recorded in `generics/proxy-types`: resolving `eSuperTypes` resolves the raw type and leaves `eClassifier` a proxy, while resolving `eClassifier` leaves the raw type a proxy. Decided on 2026-12-10: Sapwood keeps following Java EMF here; it is not a deviation.
- A package has a factory from the start in Java EMF; Sapwood creates the `EFactory` object when `eFactoryInstance` is first read. It does not create instances yet.
- **Batch adds across opposites (added in phase 1).** Recorded in `notifications/batch-opposites`: when `addAll` takes several elements out of one other list (the many end of an opposite, or another container's containment list), Java EMF reports those removals as a single `REMOVE_MANY` in the place of the first, before the elements' own `SET`s. Its elements are in list order with the indices they had before any was removed, and its position is the lower index of the first two removals, whatever follows. Sapwood holds the notifications of a batch add's inverse updates, merges the removals per list, and then delivers them; a resource's notifications join the same queue so the order holds. One removal stays a `REMOVE`. The position rule is fitted to six recorded cases.
- **Touches and silence (added in phase 1).** Recorded in `notifications/touch-and-no-change` and `notifications/deliver-off`; the existing implementation already matched. Delivery switched off silences that object only: the other end of an opposite and the container still notify.

