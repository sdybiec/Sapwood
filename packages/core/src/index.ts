/**
 * Sapwood for TypeScript: a clean-room Ecore runtime.
 *
 * Phase 0 (spike): the Ecore bootstrap, dynamic objects with slot storage, notifying lists,
 * containment and opposite references, and typed notifications, checked against traces recorded
 * on Java EMF. See docs/spec/sapwood-spec.md.
 */

/** The version of the Sapwood Protocol this package implements. */
export const PROTOCOL_VERSION = "0.0.0";

export { type EList } from "./elist.js";
export { BasicEObject, type EObject } from "./eobject.js";
export { SapwoodError, type ErrorKind } from "./errors.js";
export { create } from "./factory.js";
export { EventType, eventTypeName, NO_INDEX, type Adapter, type Notification } from "./notification.js";
export { EcorePackage, globalRegistry, PackageRegistry, packageFragment } from "./registry.js";
export {
  EAnnotation,
  EAttribute,
  EClass,
  EClassifier,
  ECORE_NS_URI,
  EDataType,
  EEnum,
  EEnumLiteral,
  EFactory,
  EGenericType,
  EModelElement,
  ENamedElement,
  EOperation,
  EPackage,
  EParameter,
  EReference,
  EStructuralFeature,
  ETypedElement,
  ETypeParameter,
} from "./ecore/metaobjects.js";
