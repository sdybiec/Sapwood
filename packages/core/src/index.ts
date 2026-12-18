/**
 * Sapwood for TypeScript: a clean-room Ecore runtime.
 *
 * Phase 1 (core runtime), in progress: the Ecore bootstrap, dynamic objects with slot storage,
 * notifying lists, containment and opposite references, typed notifications, adapters, resources
 * and asynchronous proxy resolution, checked against traces recorded on Java EMF. See
 * docs/spec/sapwood-spec.md.
 */

/** The version of the Sapwood Protocol this package implements. */
export const PROTOCOL_VERSION = "0.0.0";

export { type EList } from "./elist.js";
export { createFeatureMapEntry, isFeatureMapEntry, type FeatureMap, type FeatureMapEntry } from "./feature-map.js";
export { createCDATAEntry, createCommentEntry, createTextEntry, MixedContent } from "./mixed.js";
export { BasicEObject, type EObject, type FeatureRef } from "./eobject.js";
export { SapwoodError, type ErrorKind } from "./errors.js";
export {
  compareVersions,
  formatVersion,
  parseVersion,
  versionOf,
  VersionMismatch,
  type Version,
  type VersionedNsURI,
} from "./versions.js";
export { create, createProxy, setInstanceConstructor, type InstanceConstructor } from "./factory.js";
export { EContentAdapter } from "./content-adapter.js";
export {
  AdapterList,
  EventType,
  eventTypeName,
  NO_FEATURE,
  NO_INDEX,
  type Adapter,
  type Notification,
  type Notifier,
} from "./notification.js";
export {
  Resource,
  RESOURCE__CONTENTS,
  RESOURCE__IS_LOADED,
  RESOURCE__IS_MODIFIED,
  ResourceSet,
  generateUUID,
  type ResourceDiagnostic,
  type ResourceOptions,
  type ResourceLoader,
  type LoadOptions,
} from "./resource.js";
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
export {
  createEmfJsonFormat,
  emfJsonFormat,
  loadEmfJson,
  parseEmfJson,
  saveEmfJson,
  stringifyEmfJson,
  type EmfJsonFormatOptions,
  type EmfJsonLoadOptions,
  type EmfJsonSaveOptions,
  type JsonValue,
} from "./emfjson.js";
export {
  defaultResourceFormats,
  MemoryURIHandler,
  ResourceFormatRegistry,
  URIConverter,
  type ResourceFormat,
  type StoredContents,
  type URIHandler,
} from "./storage.js";
export { URI } from "./uri.js";
export { Decimal } from "./decimal.js";
export { formatSupport } from "./format-support.js";
export { textConversion, type DataTypeConversion } from "./ecore/data-types.js";
export { keepUnknownDataTypesAsText } from "./ecore/text-conversion.js";
export type { ConversionOptions } from "./time-zone.js";
export { canonicalMetamodel, metamodelHash } from "./metamodel-hash.js";
