import { internalSetTypeResolver, type EReference, type EStructuralFeature } from "./ecore/metaobjects.js";
import type { EList } from "./elist.js";
import {
  BasicEObject,
  deliver,
  detachFromContainer,
  leavesContainerForResource,
  resolveContainment,
  internalDirectResourceOf,
  internalOnResourceChange,
  internalGroupOf,
  internalListOf,
  internalOnRemoveRoot,
  internalSetDirectResource,
  batchingInverseUpdates,
  deferInBatch,
  internalSetFrozen,
  internalSetProxyURI,
  internalSlotsOf,
  featureOf,
  notify,
  type EObject,
  type FeatureRef,
} from "./eobject.js";
import { isFeatureMapEntry } from "./feature-map.js";
import { illegalArgument, indexOutOfBounds, SapwoodError, unsupported, wrongType } from "./errors.js";
import { AdapterList, EventType, NO_INDEX, type Adapter } from "./notification.js";
import { featureSegment, keyedChild, namedChild, namedSegment } from "./ecore/fragments.js";
import { globalRegistry, PackageRegistry } from "./registry.js";
import {
  defaultResourceFormats,
  ResourceFormatRegistry,
  URIConverter,
  type ResourceFormat,
  type StoredContents,
  type URIHandler,
} from "./storage.js";
import { splitFragment as splitURI, URI } from "./uri.js";
import { compareVersions, versionOf, VersionMismatch } from "./versions.js";

/** Options for {@link Resource.load}. */
export interface LoadOptions {
  /**
   * Reads a document older than the version required as a read-only model of its own version,
   * which must be registered, instead of refusing it.
   */
  readonly readOnlyOlderVersions?: boolean;
  /**
   * Reads a document newer than the newest version allowed ({@link PackageRegistry.allowUpTo})
   * as a read-only model of its own version, instead of refusing it. Its version must be
   * registered, for example after fetching its metamodel from the server by namespace URI;
   * a document at an unregistered newer version is refused all the same.
   */
  readonly readOnlyNewerVersions?: boolean;
}

/** Feature ID of a resource's URI in its notifications, as in Java EMF. */
export const RESOURCE__URI = 1;
/** Feature ID of a resource's contents in its notifications, as in Java EMF. */
export const RESOURCE__CONTENTS = 2;
/** Feature ID of a resource's modified state in its notifications, as in Java EMF. */
export const RESOURCE__IS_MODIFIED = 3;
/** Feature ID of a resource's modification tracking switch in its notifications, as in Java EMF. */
export const RESOURCE__IS_TRACKING_MODIFICATION = 5;
/** Feature ID of a resource's errors in its notifications, as in Java EMF. */
export const RESOURCE__ERRORS = 6;
/** Feature ID of a resource's warnings in its notifications, as in Java EMF. */
export const RESOURCE__WARNINGS = 7;
/** Feature ID of a resource's time stamp in its notifications, as in Java EMF. */
export const RESOURCE__TIME_STAMP = 8;
/** Feature ID of a resource's loaded state in its notifications, as in Java EMF. */
export const RESOURCE__IS_LOADED = 4;

/** A problem found while loading a resource or resolving a reference from it. */
export interface ResourceDiagnostic {
  readonly message: string;
  /** What kind of problem it is, such as `DanglingHREF`, when the format names one. */
  readonly kind?: string;
  /** The URI that could not be loaded or resolved, when there is one. */
  readonly uri?: URI;
}

/** Errors a URI handler raised while reading a resource's document. */
const unreadable = new WeakSet<object>();

let removeRoot: (resource: Resource, root: BasicEObject) => void;
let reportError: (resource: Resource, diagnostic: ResourceDiagnostic) => void;
let markLoaded: (resource: Resource) => void;
let setLoading: (resource: Resource, loading: boolean) => void;
let attached: (resource: Resource, object: BasicEObject) => void;
let detached: (resource: Resource, object: BasicEObject) => void;

/** IDs of objects that left a resource that generates IDs, so they get them back on return. */
const detachedIDs = new WeakMap<EObject, string>();
let trackingIDs = false;

/** Starts following objects in and out of resources. Costs nothing until a resource uses IDs. */
function trackIDs(): void {
  if (!trackingIDs) {
    trackingIDs = true;
    internalOnResourceChange((object, from, to) => {
      if (from !== null) {
        detached(from, object);
      }
      if (to !== null) {
        attached(to, object);
      }
    });
  }
}

/** The object and everything it contains that is not a root of a resource of its own. */
function* held(object: BasicEObject): IterableIterator<BasicEObject> {
  yield object;
  for (const child of object.eContents() as readonly BasicEObject[]) {
    if (internalDirectResourceOf(child) === null) {
      yield* held(child);
    }
  }
}

/**
 * A new ID in the form Java EMF generates: `_` and 22 characters of base64url, here from 128
 * random bits.
 */
export function generateUUID(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
  let text = "_";
  for (let i = 0; i < 16; i += 3) {
    const a = bytes[i] as number;
    const b = bytes[i + 1] ?? 0;
    const c = bytes[i + 2] ?? 0;
    text += alphabet[a >> 2] as string;
    text += alphabet[((a & 3) << 4) | (b >> 4)] as string;
    if (i + 1 < 16) {
      text += alphabet[((b & 15) << 2) | (c >> 6)] as string;
      text += alphabet[c & 63] as string;
    }
  }
  return text;
}

/** Options for a new resource. */
export interface ResourceOptions {
  /**
   * Gives every object an ID when it joins the resource, as Java EMF's `useUUIDs` does. Objects
   * that arrive through a load are left as the document has them.
   */
  readonly useUUIDs?: boolean;
}
let setModified: (resource: Resource, modified: boolean) => void;
let clearDiagnostics: (resource: Resource) => void;

/**
 * Starts a load: until {@link internalEndLoad}, adding roots does not mark the resource loaded.
 * Internal; format readers use it.
 */
export function internalBeginLoad(resource: Resource): void {
  clearDiagnostics(resource);
  setLoading(resource, true);
}

/**
 * Ends a load, whether it succeeded or not: the resource becomes loaded, with a notification,
 * and then counts as not modified, as in Java EMF.
 */
export function internalEndLoad(resource: Resource): void {
  setLoading(resource, false);
  markLoaded(resource);
  setModified(resource, false);
}

/** Adds an error to a resource and notifies, as Java EMF does for a problem found while saving. Internal. */
export function internalReportError(resource: Resource, diagnostic: ResourceDiagnostic): void {
  reportError(resource, diagnostic);
}

/** Starts a save: the resource's errors and warnings are cleared, as in Java EMF. Internal. */
export function internalBeginSave(resource: Resource): void {
  clearDiagnostics(resource);
}

/** A saved resource counts as not modified, as in Java EMF. Internal. */
export function internalSaved(resource: Resource): void {
  setModified(resource, false);
}

/**
 * A document: an ordered list of root objects under a URI, with membership and path fragments.
 * `load` and `save` read and write it through the resource set's URI handlers, in the format
 * registered for its URI.
 */
export class Resource {
  #uri: URI;
  readonly #errors: ResourceDiagnostic[] = [];
  readonly #warnings: ResourceDiagnostic[] = [];
  // Java EMF creates these two lists when they are first asked for, and only clears, and
  // notifies about, a list that exists.
  #errorsUsed = false;
  #warningsUsed = false;
  #timeStamp = 0;

  /**
   * Problems recorded by loading and by resolving references held in this resource. Cleared at
   * the start of a load or save and by {@link unload}.
   */
  get errors(): ResourceDiagnostic[] {
    this.#errorsUsed = true;
    return this.#errors;
  }

  /** Problems that did not stop a load or save. Cleared when {@link errors} is. */
  get warnings(): ResourceDiagnostic[] {
    this.#warningsUsed = true;
    return this.#warnings;
  }

  /**
   * When the stored document was last known to change, in milliseconds: 0 until something sets
   * it, and -1 once the resource has been unloaded.
   */
  get timeStamp(): number {
    return this.#timeStamp;
  }

  #clearDiagnostics(): void {
    // A list of one is cleared with a `REMOVE`, like any list (`xmi/load-errors`).
    const clear = (list: ResourceDiagnostic[], featureID: number): void => {
      const old = list.splice(0);
      if (old.length === 1) {
        this.#notify(EventType.REMOVE, featureID, old[0], null, 0, true, false);
      } else {
        this.#notify(EventType.REMOVE_MANY, featureID, old, null, NO_INDEX, old.length > 0, false);
      }
    };
    if (this.#errorsUsed) {
      clear(this.#errors, RESOURCE__ERRORS);
    }
    if (this.#warningsUsed) {
      clear(this.#warnings, RESOURCE__WARNINGS);
    }
  }

  /**
   * Empties the resource and marks it not loaded, so that it can be loaded again. Every object it
   * held becomes a proxy for the place it had, `uri#fragment`, and loses its adapters; the
   * objects keep their values, containers and contents. An object that is already a proxy keeps
   * its URI. Does nothing when the resource is not loaded.
   */
  unload(): void {
    if (!this.#loaded) {
      return;
    }
    const objects: [BasicEObject, string][] = [];
    for (const root of this.#contents) {
      for (const each of held(root as BasicEObject)) {
        objects.push([each, `${this.uri}#${this.getURIFragment(each) as string}`]);
      }
    }
    this.#contents.removeEverything();
    this.#errorsUsed = true;
    this.#warningsUsed = true;
    this.#clearDiagnostics();
    for (const [object, uri] of objects) {
      // An object that is already a proxy keeps the URI it has, as in Java EMF.
      if (!object.eIsProxy()) {
        internalSetProxyURI(object, uri);
      }
      object.eAdapters().clear();
      // An unloaded object's ID is forgotten for good: it gets a new one if it returns to a
      // resource that generates IDs (`resources/unload-generated-ids`).
      detachedIDs.delete(object);
    }
    this.#loaded = false;
    this.#readOnly = false;
    this.#notify(EventType.SET, RESOURCE__IS_LOADED, true, false, NO_INDEX, false, false);
    const old = this.#timeStamp;
    this.#timeStamp = -1;
    this.#notify(EventType.SET, RESOURCE__TIME_STAMP, old, -1, NO_INDEX, false, old === -1);
  }
  readonly #contents: ResourceContents;
  #resourceSet: ResourceSet | null;
  readonly #adapters = new AdapterList(this);
  #deliver = true;
  #loaded = false;
  #loading = false;
  /** Whether objects get a generated ID when they join the resource. */
  readonly useUUIDs: boolean;
  readonly #ids = new Map<EObject, string>();
  readonly #byID = new Map<string, EObject>();

  /**
   * The ID the resource holds for the object, or null. This is the ID set with {@link setID},
   * read from a document or generated; an ID attribute's value is not one of these.
   */
  getID(object: EObject): string | null {
    return this.#ids.get(object) ?? null;
  }

  /**
   * Gives the object an ID in this resource, or takes it away with null. The object need not be
   * in the resource yet. An ID given to a second object is found as that object from then on.
   */
  setID(object: EObject, id: string | null): void {
    trackIDs();
    const old = this.#ids.get(object);
    if (old !== undefined) {
      this.#byID.delete(old);
    }
    if (id === null) {
      this.#ids.delete(object);
    } else {
      this.#ids.set(object, id);
      this.#byID.set(id, object);
    }
  }

  /** An object joined the resource, with what it contains. */
  #attached(object: BasicEObject): void {
    if (this.#tracking) {
      for (const each of held(object)) {
        this.#track(each);
      }
    }
    if (!this.useUUIDs || this.#loading) {
      return;
    }
    for (const each of held(object)) {
      if (!this.#ids.has(each)) {
        this.setID(each, detachedIDs.get(each) ?? generateUUID());
      }
    }
  }

  /** An object left the resource, with what it contains: the resource forgets their IDs. */
  #detached(object: BasicEObject): void {
    if (this.#tracking) {
      for (const each of held(object)) {
        each.eAdapters().remove(this.#tracker);
      }
    }
    if (this.#ids.size === 0) {
      return;
    }
    for (const each of held(object)) {
      const id = this.#ids.get(each);
      if (id !== undefined) {
        this.setID(each, null);
        if (this.useUUIDs) {
          detachedIDs.set(each, id);
        }
      }
    }
  }

  /**
   * The content type of the stored document: what the handler reported on the last load, or what
   * the application sets. When set, it picks the format on save ahead of the URI's extension.
   */
  contentType: string | null = null;

  static {
    removeRoot = (resource, root) => resource.#contents.remove(root);
    reportError = (resource, diagnostic) => {
      const position = resource.#errors.length;
      resource.#errorsUsed = true;
      resource.#errors.push(diagnostic);
      resource.#notify(EventType.ADD, RESOURCE__ERRORS, null, diagnostic, position, position > 0, false);
    };
    markLoaded = (resource) => resource.#contents.markLoaded();
    setLoading = (resource, loading) => {
      resource.#loading = loading;
      resource.#contents.setLoading(loading);
    };
    attached = (resource, object) => resource.#attached(object);
    detached = (resource, object) => resource.#detached(object);
    clearDiagnostics = (resource) => resource.#clearDiagnostics();
    setModified = (resource, modified) => {
      resource.isModified = modified;
    };
    internalOnRemoveRoot(removeRoot);
  }

  /**
   * Where the resource is stored and what references to its objects start with. Assigning a
   * URI, or its text, notifies as a `SET` (a touch when it is the same URI). It moves nothing in
   * storage and does not mark the resource modified; the resource set finds the resource by its
   * current URI, and references and proxies made afterwards use it (`resources/set-uri`).
   */
  get uri(): URI {
    return this.#uri;
  }

  set uri(value: URI | string) {
    // A resource always has a URI. Java EMF accepts null and then throws NullPointerException
    // from lookups in the resource set and from unload (`resources/no-uri`, deviation D6).
    if (value === null || value === undefined) {
      throw illegalArgument("a resource's URI cannot be null");
    }
    const old = this.#uri;
    this.#uri = toURI(value);
    this.#notify(EventType.SET, RESOURCE__URI, old, this.#uri, NO_INDEX, true, old.equals(this.#uri));
  }

  constructor(uri: URI | string, resourceSet: ResourceSet | null = null, options: ResourceOptions = {}) {
    this.#uri = toURI(uri);
    this.#resourceSet = resourceSet;
    this.useUUIDs = options.useUUIDs ?? false;
    if (this.useUUIDs) {
      trackIDs();
    }
    this.#contents = new ResourceContents(this, (type, featureID, oldValue, newValue, position, wasSet, isTouch = false) => {
      if (featureID === RESOURCE__IS_LOADED) {
        this.#loaded = newValue as boolean;
      }
      this.#notify(type, featureID, oldValue, newValue, position, wasSet, isTouch);
    });
  }

  #notify(
    type: EventType,
    featureID: number,
    oldValue: unknown,
    newValue: unknown,
    position: number,
    wasSet: boolean,
    isTouch: boolean,
  ): void {
    // A batch add elsewhere holds this resource's notifications back and merges the removals of
    // its roots, as for an object's list. The modified state is reported at once
    // (`resources/contents-batch-moves`).
    if (featureID !== RESOURCE__IS_MODIFIED) {
      const send = (): void => this.#notify(type, featureID, oldValue, newValue, position, wasSet, isTouch);
      const removal =
        type === EventType.REMOVE && featureID === RESOURCE__CONTENTS
          ? {
              notifier: this,
              feature: RESOURCE__CONTENTS,
              value: oldValue,
              position,
              wasSet,
              sendMany: (values: unknown[], indices: number[], at: number, set: boolean): void =>
                this.#notify(EventType.REMOVE_MANY, RESOURCE__CONTENTS, values, indices, at, set, false),
            }
          : undefined;
      if (deferInBatch(send, removal)) {
        return;
      }
    }
    if (this.#deliver && this.#adapters.size > 0) {
      deliver(this.#adapters.toArray(), {
        eventType: type,
        notifier: this,
        feature: null,
        featureID,
        oldValue,
        newValue,
        position,
        wasSet,
        isTouch,
      });
    }
  }

  #modified = false;
  #tracking = false;
  /** The adapter the resource puts on its objects while it tracks modification. */
  readonly #tracker: Adapter = {
    notifyChanged: (notification) => {
      if (!notification.isTouch && notification.eventType !== EventType.REMOVING_ADAPTER) {
        this.isModified = true;
      }
    },
  };

  /** The root objects. Adding an object here takes it out of any other resource or container. */
  get contents(): EList<EObject> {
    return this.#contents;
  }

  get resourceSet(): ResourceSet | null {
    return this.#resourceSet;
  }

  /** True once the resource has been given contents or a load has been tried, even one that failed. */
  get isLoaded(): boolean {
    return this.#loaded;
  }

  /**
   * Whether the resource has changed since it was last loaded or saved. Loading and saving set
   * it to false; the application can set it; and with {@link isTrackingModification} on, changes
   * to the resource's objects and roots set it to true. Every assignment notifies, as a touch
   * when the value stays the same.
   */
  get isModified(): boolean {
    return this.#modified;
  }

  set isModified(modified: boolean) {
    const old = this.#modified;
    this.#modified = modified;
    this.#notify(EventType.SET, RESOURCE__IS_MODIFIED, old, modified, NO_INDEX, false, old === modified);
  }

  /**
   * Whether changes set {@link isModified}. While on, every object in the resource carries an
   * adapter of the resource's, visible in the object's `eAdapters()` as it is in Java EMF; any
   * notification the object delivers that is not a touch marks the resource modified. An object
   * whose delivery is switched off does not.
   */
  get isTrackingModification(): boolean {
    return this.#tracking;
  }

  set isTrackingModification(tracking: boolean) {
    const old = this.#tracking;
    this.#tracking = tracking;
    if (old !== tracking) {
      if (tracking) {
        trackIDs();
      }
      for (const root of this.#contents) {
        for (const each of held(root as BasicEObject)) {
          if (tracking) {
            this.#track(each);
          } else {
            each.eAdapters().remove(this.#tracker);
          }
        }
      }
    }
    this.#notify(EventType.SET, RESOURCE__IS_TRACKING_MODIFICATION, old, tracking, NO_INDEX, false, old === tracking);
  }

  #track(object: BasicEObject): void {
    const adapters = object.eAdapters();
    if (!adapters.includes(this.#tracker)) {
      adapters.add(this.#tracker);
    }
  }

  /**
   * Reads the resource from where its URI is stored, through the resource set's URI handlers and
   * the format registered for the content type the handler reports, else for the URI. Does nothing when the resource is already loaded. Rejects
   * when nothing serves or holds the URI, leaving the resource as it was, or when the format
   * refuses the stored document, in which case the resource counts as loaded.
   *
   * Before reading, the version of the document's root package is checked against the package
   * registry, and a mismatch leaves the resource not loaded:
   * - a document older than the version required for its family ({@link PackageRegistry.require})
   *   is refused with a `VersionMismatch`, or, with `readOnlyOlderVersions`, read against its own
   *   version and made read-only;
   * - a document newer than the newest version allowed ({@link PackageRegistry.allowUpTo}) is
   *   refused, or, with `readOnlyNewerVersions` and its version registered, read read-only;
   * - a document newer than every registered version of its family is refused, as there is no
   *   metamodel to read it with.
   */
  async load(options: LoadOptions = {}): Promise<void> {
    if (this.#loaded) {
      return;
    }
    const handler = this.#handler();
    let stored: StoredContents;
    try {
      stored = await handler.read(this.uri);
    } catch (e) {
      // As recorded on Java EMF: a resource whose document cannot be read is loaded, and empty.
      if (!this.#loaded) {
        internalBeginLoad(this);
        internalEndLoad(this);
      }
      if (typeof e === "object" && e !== null) {
        unreadable.add(e);
      }
      throw e;
    }
    if (this.#loaded) {
      return;
    }
    const contentType = stored.contentType ?? null;
    const format = this.#format(contentType);
    const mismatch = this.#versionMismatch(format, stored.contents);
    if (mismatch !== null && !mismatch.readOnly(options)) {
      throw mismatch.error;
    }
    this.contentType = contentType;
    format.read(this, stored.contents);
    if (mismatch !== null) {
      this.#readOnly = true;
      for (const root of this.#contents) {
        internalSetFrozen(root as BasicEObject);
        for (const each of root.eAllContents()) {
          internalSetFrozen(each as BasicEObject);
        }
      }
    }
  }

  /**
   * A resource read from a document at a version the application does not work with, with the
   * `readOnlyOlderVersions` or `readOnlyNewerVersions` load option. Its contents and objects
   * cannot be changed.
   */
  get isReadOnly(): boolean {
    return this.#readOnly;
  }

  #readOnly = false;

  /**
   * The mismatch, if any, between the stored document's version and the versions the package
   * registry requires, allows and holds for its family, with whether a load option lets it be
   * read read-only.
   */
  #versionMismatch(
    format: ResourceFormat,
    contents: Uint8Array,
  ): { error: VersionMismatch; readOnly: (options: LoadOptions) => boolean } | null {
    const found = format.rootNsURI?.(contents) ?? null;
    const at = found === null ? null : versionOf(found);
    if (found === null || at === null) {
      return null;
    }
    const registry = this.#resourceSet?.packageRegistry ?? globalRegistry;
    const compare = (other: string): number | null => {
      const version = versionOf(other)?.version;
      return version === undefined ? null : compareVersions(at.version, version);
    };
    const required = registry.requiredVersion(found);
    if (required !== null && (compare(required) ?? 0) < 0) {
      return { error: new VersionMismatch(found, required), readOnly: (o) => o.readOnlyOlderVersions === true };
    }
    const known = registry.versions(found);
    const newest = known.length === 0 ? null : (known[known.length - 1] as string);
    if (newest !== null && registry.getEPackage(found) === null && (compare(newest) ?? 0) > 0) {
      // No metamodel to read it with, whatever the options.
      return { error: new VersionMismatch(found, newest, "newer"), readOnly: () => false };
    }
    const allowed = registry.newestAllowed(found);
    if (allowed !== null && (compare(allowed) ?? 0) > 0) {
      return { error: new VersionMismatch(found, allowed, "newer"), readOnly: (o) => o.readOnlyNewerVersions === true };
    }
    return null;
  }

  /**
   * Writes the resource to where its URI is stored, in the format registered for its
   * {@link contentType}, else for the URI. The handler is given the format's content type.
   */
  async save(): Promise<void> {
    const handler = this.#handler();
    const format = this.#format(this.contentType);
    await handler.write(this.uri, format.write(this), format.contentType ?? this.contentType);
  }

  #handler(): URIHandler {
    const handler = this.#resourceSet?.uriConverter.getURIHandler(this.uri) ?? null;
    if (handler === null) {
      throw unsupported(`no URI handler serves '${this.uri}'`);
    }
    return handler;
  }

  #format(contentType: string | null): ResourceFormat {
    const formats = this.#resourceSet?.resourceFormats ?? defaultResourceFormats;
    const format = formats.getFormat(this.uri, contentType);
    if (format === null) {
      throw unsupported(`no format is registered for '${this.uri}'`);
    }
    return format;
  }

  eAdapters(): AdapterList {
    return this.#adapters;
  }

  eDeliver(): boolean {
    return this.#deliver;
  }

  eSetDeliver(deliver: boolean): void {
    this.#deliver = deliver;
  }

  /**
   * The object's fragment in this resource, or null when the object is not in it: the ID the
   * resource holds for it, else the value of its ID attribute when that is set, else its path, such as
   * `//@shelves.0/@books.1`. Where a reference has `eKeys`, a path names its objects by them
   * instead of by position, such as `//@departments[name='Sales']`. In a path a root is `/` when it
   * is the only one, otherwise `/index`.
   */
  getURIFragment(object: EObject): string | null {
    const segments: string[] = [];
    let current = object as BasicEObject;
    while (internalDirectResourceOf(current) !== this) {
      const container = current.eContainer() as BasicEObject | null;
      const feature = current.eContainmentFeature();
      if (container === null || feature === null) {
        return null;
      }
      segments.unshift(namedSegment(container, current) ?? (featureSegment(container, current) as string));
      current = container;
    }
    const id = this.#ids.get(object) ?? idOf(object);
    if (id !== null) {
      return id;
    }
    const root = this.#contents.size === 1 ? "" : String(this.#contents.indexOf(current));
    return ["", root, ...segments].join("/");
  }

  /**
   * The object at a fragment, or null. A fragment that starts with `/` is a path; it throws
   * `IllegalArgument` when a segment names a feature the object's class does not have or its keys
   * can't be read, and `WrongType` when it selects from a single value or not from a list. Any other
   * fragment is an ID: the object the resource holds that ID for, else the first object in the
   * resource, roots first and then depth first, whose ID attribute is set to it.
   */
  getEObject(fragment: string): EObject | null {
    if (!fragment.startsWith("/")) {
      const known = this.#byID.get(fragment);
      if (known !== undefined) {
        return known;
      }
      for (const root of this.#contents) {
        if (idOf(root) === fragment) {
          return root;
        }
        for (const object of root.eAllContents()) {
          if (idOf(object) === fragment) {
            return object;
          }
        }
      }
      return null;
    }
    const [, rootSegment = "", ...segments] = fragment.split("/");
    const rootIndex = rootSegment === "" ? 0 : Number(rootSegment);
    if (!Number.isInteger(rootIndex) || rootIndex < 0 || rootIndex >= this.#contents.size) {
      return null;
    }
    let current: EObject = this.#contents.get(rootIndex);
    for (const segment of segments) {
      if (!segment.startsWith("@")) {
        // Metamodel objects are addressed by name.
        const named = namedChild(current, segment);
        if (named === null) {
          return null;
        }
        current = named;
        continue;
      }
      const keyed = segment.endsWith("]") ? segment.indexOf("[") : -1;
      const end = keyed < 0 ? segment.lastIndexOf(".") : keyed;
      const name = end < 0 ? segment.slice(1) : segment.slice(1, end);
      const feature = current.eClass().getEStructuralFeature(name);
      if (feature === null) {
        throw illegalArgument(`class '${current.eClass().name}' has no feature '${name}'`);
      }
      if (feature.many !== end >= 0) {
        throw wrongType(feature.many ? `'${name}' holds many values, and the path selects none` : `'${name}' holds one value, and the path selects from it`);
      }
      let next: unknown;
      if (keyed >= 0) {
        if (!feature.isReference) {
          throw illegalArgument(`'${name}' is not a reference, so its values have no keys`);
        }
        next = keyedChild(current, feature as EReference, segment.slice(keyed + 1, -1));
      } else if (feature.many) {
        const list = current.eGet(feature) as EList<unknown>;
        const index = Number(segment.slice(end + 1));
        next = Number.isInteger(index) && index >= 0 && index < list.size ? list.get(index) : null;
        if (isFeatureMapEntry(next)) {
          // A feature map addressed directly gives the object its entry holds (`xmi/save-groups`).
          next = next.value;
        }
      } else {
        next = current.eGet(feature);
      }
      if (!(next instanceof BasicEObject)) {
        return null;
      }
      current = next;
    }
    return current;
  }
}

type ResourceNotify = (
  type: EventType,
  featureID: number,
  oldValue: unknown,
  newValue: unknown,
  position: number,
  wasSet: boolean,
  isTouch?: boolean,
) => void;

/** A resource's root list. Unique; an object is a root of at most one resource. */
class ResourceContents implements EList<EObject> {
  readonly #resource: Resource;
  readonly #notify: ResourceNotify;
  #items: BasicEObject[] = [];
  #loading = false;

  constructor(resource: Resource, notify: ResourceNotify) {
    this.#resource = resource;
    this.#notify = notify;
  }

  get size(): number {
    return this.#items.length;
  }

  get(index: number): EObject {
    this.#checkIndex(index, this.#items.length - 1);
    return this.#items[index] as EObject;
  }

  contains(value: EObject): boolean {
    return this.indexOf(value) >= 0;
  }

  indexOf(value: EObject): number {
    return this.#items.indexOf(value as BasicEObject);
  }

  toArray(): EObject[] {
    return [...this.#items];
  }

  [Symbol.iterator](): Iterator<EObject> {
    return this.toArray()[Symbol.iterator]();
  }

  add(value: EObject): boolean {
    if (this.contains(value)) {
      return false;
    }
    this.addAt(this.#items.length, value);
    return true;
  }

  addAt(index: number, value: EObject): void {
    this.#checkWritable();
    this.#checkIndex(index, this.#items.length);
    if (!(value instanceof BasicEObject)) {
      throw wrongType("resource contents take model objects");
    }
    if (this.contains(value)) {
      throw illegalArgument("the resource already contains the object");
    }
    const wasSet = this.#items.length > 0;
    this.markLoaded();
    this.#markModified();
    this.#takeOver(value);
    internalSetDirectResource(value, this.#resource);
    this.#items.splice(index, 0, value);
    this.#notify(EventType.ADD, RESOURCE__CONTENTS, null, value, index, wasSet);
  }

  remove(value: EObject): boolean {
    const index = this.indexOf(value);
    if (index < 0) {
      return false;
    }
    this.removeAt(index);
    return true;
  }

  removeAt(index: number): EObject {
    this.#checkWritable();
    this.#checkIndex(index, this.#items.length - 1);
    this.#markModified();
    const [value] = this.#items.splice(index, 1) as [BasicEObject];
    internalSetDirectResource(value, null);
    this.#notify(EventType.REMOVE, RESOURCE__CONTENTS, value, null, index, true);
    return value;
  }

  #checkWritable(): void {
    if (this.#resource.isReadOnly) {
      throw unsupported("the resource is read-only");
    }
  }

  setLoading(loading: boolean): void {
    this.#loading = loading;
  }

  /** Removes every root, for an unload: one notification for all of them. */
  removeEverything(): void {
    const removed = this.#items;
    for (const value of removed) {
      this.#markModified();
      internalSetDirectResource(value, null);
    }
    this.#items = [];
    if (removed.length === 1) {
      this.#notify(EventType.REMOVE, RESOURCE__CONTENTS, removed[0], null, 0, true);
    } else if (removed.length > 1) {
      this.#notify(EventType.REMOVE_MANY, RESOURCE__CONTENTS, removed, null, NO_INDEX, true);
    }
  }

  /** A change to the roots of a resource that tracks modification marks it, before it notifies. */
  #markModified(): void {
    if (this.#resource.isTrackingModification) {
      this.#resource.isModified = true;
    }
  }

  markLoaded(): void {
    if (!this.#loading && !this.#resource.isLoaded) {
      this.#notify(EventType.SET, RESOURCE__IS_LOADED, false, true, NO_INDEX, false);
    }
  }

  // Batch and reordering operations, as recorded in `resources/contents-batch` and
  // `resources/contents-batch-moves`. A resource that tracks modification is marked once for each
  // root that joins or leaves, before anything else is reported; a move does not mark it.

  addAll(values: Iterable<EObject>): boolean {
    return this.addAllAt(this.#items.length, values);
  }

  addAllAt(index: number, values: Iterable<EObject>): boolean {
    this.#checkWritable();
    this.#checkIndex(index, this.#items.length);
    const added: BasicEObject[] = [];
    for (const value of values) {
      if (!(value instanceof BasicEObject)) {
        throw wrongType("resource contents take model objects");
      }
      if (!this.contains(value) && !added.includes(value)) {
        added.push(value);
      }
    }
    if (added.length === 0) {
      return false;
    }
    if (added.length === 1) {
      this.addAt(index, added[0] as BasicEObject);
      return true;
    }
    const wasSet = this.#items.length > 0;
    this.markLoaded();
    added.forEach(() => this.#markModified());
    // Roots taken from one other resource leave it with a single REMOVE_MANY.
    batchingInverseUpdates(() => {
      for (const value of added) {
        this.#takeOver(value);
      }
    });
    for (const value of added) {
      internalSetDirectResource(value, this.#resource);
    }
    this.#items.splice(index, 0, ...added);
    this.#notify(EventType.ADD_MANY, RESOURCE__CONTENTS, null, added, index, wasSet);
    return true;
  }

  set(index: number, value: EObject): EObject {
    this.#checkWritable();
    this.#checkIndex(index, this.#items.length - 1);
    if (!(value instanceof BasicEObject)) {
      throw wrongType("resource contents take model objects");
    }
    const old = this.#items[index] as BasicEObject;
    if (old === value) {
      this.#notify(EventType.SET, RESOURCE__CONTENTS, old, value, index, true, true);
      return old;
    }
    if (this.contains(value)) {
      throw illegalArgument("the resource already contains the object");
    }
    this.#markModified();
    this.#takeOver(value);
    internalSetDirectResource(old, null);
    internalSetDirectResource(value, this.#resource);
    this.#items[index] = value;
    this.#notify(EventType.SET, RESOURCE__CONTENTS, old, value, index, true);
    return old;
  }

  removeAll(values: Iterable<EObject>): boolean {
    this.#checkWritable();
    const targets = new Set<EObject>(values);
    const indices = [...this.#items.keys()].filter((i) => targets.has(this.#items[i] as EObject));
    if (indices.length === 0) {
      return false;
    }
    if (indices.length === 1) {
      this.removeAt(indices[0] as number);
      return true;
    }
    const removed = indices.map((i) => this.#items[i] as BasicEObject);
    for (const value of removed) {
      this.#markModified();
      internalSetDirectResource(value, null);
    }
    this.#items = this.#items.filter((item) => !targets.has(item));
    this.#notify(EventType.REMOVE_MANY, RESOURCE__CONTENTS, removed, indices, indices[0] as number, true);
    return true;
  }

  move(newPosition: number, oldPosition: number): EObject {
    this.#checkWritable();
    const last = this.#items.length - 1;
    this.#checkIndex(oldPosition, last);
    this.#checkIndex(newPosition, last);
    const [value] = this.#items.splice(oldPosition, 1) as [BasicEObject];
    this.#items.splice(newPosition, 0, value);
    this.#notify(EventType.MOVE, RESOURCE__CONTENTS, oldPosition, value, newPosition, true, oldPosition === newPosition);
    return value;
  }

  clear(): void {
    this.#checkWritable();
    if (this.#items.length === 0) {
      this.#notify(EventType.REMOVE_MANY, RESOURCE__CONTENTS, [], null, NO_INDEX, false);
      return;
    }
    this.removeEverything();
  }

  /** Takes an object that is about to become a root here out of its old resource and, where containment says so, its container. */
  #takeOver(value: BasicEObject): void {
    const old = internalDirectResourceOf(value);
    if (old !== null) {
      removeRoot(old, value);
    }
    if (leavesContainerForResource(value)) {
      detachFromContainer(value);
    }
  }

  #checkIndex(index: number, max: number): void {
    if (!Number.isInteger(index) || index < 0 || index > max) {
      throw indexOutOfBounds(index, this.#items.length);
    }
  }
}

// -----------------------------------------------------------------------------------------------
// Resource sets and proxy resolution

/**
 * Fills a resource that is not loaded yet, by adding its roots to `resource.contents`; rejecting
 * means the resource cannot be loaded. A resource set's `loader` replaces loading through URI
 * handlers and formats during resolution.
 */
export type ResourceLoader = (resource: Resource) => Promise<void>;

/**
 * A group of resources whose objects can refer to each other.
 *
 * Reads never perform input or output: `eGet` returns a proxy as it is. Resolution is an explicit
 * asynchronous step, and it works in two parts: first every resource that is needed is loaded,
 * then the proxies are replaced in one synchronous pass, so no other code runs between
 * replacements. See docs/decisions/0004.
 */
export class ResourceSet {
  readonly packageRegistry = new PackageRegistry(globalRegistry);
  /** Where resources are stored: the URI handlers `load`, `save` and resolution use. */
  readonly uriConverter = new URIConverter();
  /** The formats resources are read and written in, by file extension. */
  readonly resourceFormats = new ResourceFormatRegistry(defaultResourceFormats);
  /**
   * Loads resources on demand during resolution, in place of `resource.load()`. Without one,
   * resolution loads a resource when a URI handler serves its URI.
   */
  loader: ResourceLoader | null = null;
  readonly #resources: Resource[] = [];
  readonly #loading = new Map<string, Promise<void>>();

  get resources(): readonly Resource[] {
    return this.#resources;
  }

  createResource(uri: URI | string, options: ResourceOptions = {}): Resource {
    if (this.getResource(uri) !== null) {
      throw illegalArgument(`the resource set already has a resource '${uri}'`);
    }
    const resource = new Resource(uri, this, options);
    this.#resources.push(resource);
    return resource;
  }

  /** The resource with this URI, if the set has it. Never loads. */
  getResource(uri: URI | string): Resource | null {
    const text = uri.toString();
    return this.#resources.find((r) => r.uri.toString() === text) ?? null;
  }

  /**
   * The object a URI (`resource#fragment`) points to, if its resource is loaded. Never loads. When
   * the set has no resource with that URI but its package registry has a package with that
   * namespace URI, the fragment is found in the package, as recorded on Java EMF
   * (`proxies/registered-package`): a metamodel read from a file refers to Ecore's own classifiers
   * this way.
   */
  getEObject(uri: URI | string): EObject | null {
    const [resourceURI, fragment] = splitURI(uri.toString());
    const resource = this.getResource(resourceURI);
    if (resource === null) {
      return this.packageRegistry.getEPackage(resourceURI) === null ? null : this.packageRegistry.getEObject(uri.toString());
    }
    if (!resource.isLoaded) {
      return null;
    }
    try {
      return resource.getEObject(fragment);
    } catch (e) {
      if (e instanceof SapwoodError) {
        return null;
      }
      throw e;
    }
  }

  /**
   * Loads the proxy's resource if needed and returns the object it stands for, or the proxy
   * itself when that cannot be found. Replaces nothing: a proxy does not know who refers to it.
   * Use {@link resolveFeature} or {@link resolveAll} to replace proxies in place.
   */
  async resolve(proxy: EObject): Promise<EObject> {
    const uri = proxy.eProxyURI();
    if (uri === null) {
      return proxy;
    }
    await this.#ensureLoaded(uri.trimFragment().toString());
    return this.getEObject(uri) ?? proxy;
  }

  /**
   * Resolves the proxies one reference of one object holds, replaces them in place with `RESOLVE`
   * notifications, and returns the feature's value. The asynchronous counterpart of Java EMF's
   * resolving `eGet`.
   */
  async resolveFeature(object: EObject, featureOrName: FeatureRef): Promise<unknown> {
    const feature = featureOf(object, featureOrName);
    if (feature === null) {
      throw illegalArgument(`class '${object.eClass().name}' has no feature '${String(featureOrName)}'`);
    }
    if (resolvable(feature)) {
      await this.#loadTargets([[object as BasicEObject, feature]]);
      this.#replace(object as BasicEObject, feature);
    }
    return object.eGet(feature);
  }

  /**
   * Replaces the proxies one reference of one object holds with their targets, as
   * {@link ResourceSet.resolveFeature} does, but only those whose resources are already loaded:
   * nothing is loaded, so it returns at once. Each replacement sends a `RESOLVE` notification.
   */
  resolveLoaded(object: EObject, featureOrName: FeatureRef): void {
    const feature = featureOf(object, featureOrName);
    if (feature === null) {
      throw illegalArgument(`class '${object.eClass().name}' has no feature '${String(featureOrName)}'`);
    }
    if (resolvable(feature)) {
      this.#replace(object as BasicEObject, feature);
    }
  }

  /**
   * Resolves every proxy held by the objects in scope: a resource, an object and its contents, or
   * by default the whole set, including resources loaded along the way. Proxies are replaced in
   * content order, then feature order. References with `resolveProxies=false` are left alone.
   */
  async resolveAll(scope?: Resource | EObject): Promise<void> {
    if (scope !== undefined) {
      await this.#resolveObjects(scope instanceof Resource ? scope.contents.toArray() : [scope]);
      return;
    }
    const done = new Set<Resource>();
    for (;;) {
      const next = this.#resources.filter((r) => !done.has(r));
      if (next.length === 0) {
        return;
      }
      for (const resource of next) {
        done.add(resource);
        await this.#resolveObjects(resource.contents.toArray());
      }
    }
  }

  async #resolveObjects(roots: readonly EObject[]): Promise<void> {
    // Each round loads what its proxies need, then replaces them in one synchronous pass.
    // Objects that resolved containment proxies brought in are visited in the next round.
    let pending: readonly EObject[] = roots;
    while (pending.length > 0) {
      const holders: [BasicEObject, EReference][] = [];
      const visit = (object: EObject): void => {
        // As recorded on Java EMF: an object's cross-references first, then its containments.
        const features = object.eClass().eAllStructuralFeatures.filter(resolvable);
        for (const feature of [...features.filter((f) => !f.containment), ...features.filter((f) => f.containment)]) {
          holders.push([object as BasicEObject, feature]);
        }
        object.eContents().forEach(visit);
      };
      pending.forEach(visit);
      await this.#loadTargets(holders);
      const brought: BasicEObject[] = [];
      for (const [object, feature] of holders) {
        this.#replace(object, feature, brought);
      }
      pending = brought;
    }
  }

  /** Loads, concurrently, every resource the given references' proxies point into. */
  async #loadTargets(holders: readonly [BasicEObject, EStructuralFeature][]): Promise<void> {
    const uris = new Set<string>();
    for (const [object, feature] of holders) {
      for (const value of heldValues(object, feature)) {
        const uri = value.eProxyURI();
        if (uri !== null) {
          uris.add(uri.trimFragment().toString());
        }
      }
    }
    await Promise.all([...uris].map((uri) => this.#ensureLoaded(uri)));
  }

  /** Replaces the proxies one reference holds with their targets. Synchronous. */
  #replace(object: BasicEObject, feature: EStructuralFeature, brought?: BasicEObject[]): void {
    const id = object.eClass().getFeatureID(feature);
    const target = (proxy: BasicEObject): BasicEObject | null => {
      const uri = proxy.eProxyURI() as URI;
      const found = this.getEObject(uri);
      if (found === null || found === proxy) {
        // As recorded on Java EMF, the proxy stays and nothing is reported.
        return null;
      }
      const type = (feature as EReference).eReferenceType;
      if (type !== null && !type.isInstance(found)) {
        throw wrongType(`'${uri}' is a ${found.eClass().name}, not a ${type.name}`);
      }
      return found as BasicEObject;
    };
    // As recorded (`xmi/load-groups`), the target of a containment proxy held in a feature map
    // gains no container.
    const map = internalGroupOf(object, feature);
    const adopt = (proxy: BasicEObject, found: BasicEObject): void => {
      if ((feature as EReference).containment && map === null) {
        resolveContainment(object, feature as EReference, proxy, found);
        brought?.push(found);
      }
    };
    if (feature.many) {
      const list = internalListOf(object, id, feature);
      list.toArray().forEach((value, index) => {
        if (value instanceof BasicEObject && value.eIsProxy()) {
          const found = target(value);
          if (found !== null) {
            adopt(value, found);
            object.eResolving(id, index, value, found);
            list.basicResolve(index, found);
            object.eResolved(id, index, value, found);
          }
        }
      });
      return;
    }
    if (map !== null) {
      const value = map.singleGet(feature);
      if (value instanceof BasicEObject && value.eIsProxy()) {
        const found = target(value);
        if (found !== null) {
          map.memberBasicResolve(feature, 0, found);
        }
      }
      return;
    }
    const slots = internalSlotsOf(object);
    const value = slots[id];
    if (value instanceof BasicEObject && value.eIsProxy()) {
      const found = target(value);
      if (found !== null) {
        adopt(value, found);
        object.eResolving(id, NO_INDEX, value, found);
        slots[id] = found;
        notify(object, EventType.RESOLVE, feature, value, found, NO_INDEX, false, true);
        object.eResolved(id, NO_INDEX, value, found);
      }
    }
  }

  async #ensureLoaded(uri: string): Promise<void> {
    const existing = this.getResource(uri);
    if (existing === null && this.packageRegistry.getEPackage(uri) !== null) {
      // A registered package is found, never loaded: no resource is created for it.
      return;
    }
    const load =
      this.loader ?? (this.uriConverter.getURIHandler(uri) !== null ? (r: Resource): Promise<void> => r.load() : null);
    if (existing?.isLoaded === true || load === null) {
      return;
    }
    let loading = this.#loading.get(uri);
    if (loading === undefined) {
      const resource = existing ?? this.createResource(uri);
      loading = load(resource)
        .then(() => markLoaded(resource))
        .catch((e: unknown) => {
          // As recorded on Java EMF: the resource is loaded whatever happened, so it is not tried
          // again until it is unloaded. A reader has reported its own errors; a document that
          // could not be read at all is reported here.
          if (!resource.isLoaded) {
            internalBeginLoad(resource);
            internalEndLoad(resource);
          }
          const io = typeof e === "object" && e !== null && unreadable.has(e);
          if (io || resource.errors.length === 0) {
            reportError(resource, {
              message: e instanceof Error ? e.message : String(e),
              ...(io ? { kind: "IO" } : {}),
              uri: URI.createURI(uri),
            });
          }
        })
        .finally(() => this.#loading.delete(uri));
      this.#loading.set(uri, loading);
    }
    await loading;
  }
}

/** The object's ID: the value of its class's ID attribute as text, when that attribute is set. */
function idOf(object: EObject): string | null {
  const attribute = object.eClass().eIDAttribute;
  return attribute !== null && object.eIsSet(attribute) ? String(object.eGet(attribute)) : null;
}

/** Whether proxies in this feature are resolved: references with `resolveProxies`, except container references. */
function resolvable(feature: EStructuralFeature): feature is EReference {
  if (!feature.isReference) {
    return false;
  }
  const reference = feature as EReference;
  return reference.resolveProxies && !reference.container;
}

function heldValues(object: BasicEObject, feature: EStructuralFeature): BasicEObject[] {
  const map = internalGroupOf(object, feature);
  if (map !== null) {
    return map.memberValues(feature).filter((value): value is BasicEObject => value instanceof BasicEObject);
  }
  const id = object.eClass().getFeatureID(feature);
  const value = internalSlotsOf(object)[id];
  if (feature.many) {
    return value === undefined ? [] : (internalListOf(object, id, feature).toArray() as BasicEObject[]);
  }
  return value instanceof BasicEObject ? [value] : [];
}


function toURI(uri: URI | string): URI {
  return typeof uri === "string" ? URI.createURI(uri) : uri;
}

// A typed element's proxy type is resolved, without loading, in the resource set that holds the
// element: there, a registered package is found by its namespace URI as resolution finds it.
internalSetTypeResolver((element) => {
  const set = element.eResource()?.resourceSet ?? null;
  const feature = element.eClass().getEStructuralFeature("eType");
  if (set !== null && feature !== null) {
    set.resolveLoaded(element, feature);
  }
});
