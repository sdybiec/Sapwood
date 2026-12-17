// Runs one conformance scenario on Sapwood for TypeScript and produces a trace in the format the
// Java harness records (conformance/README.md).

import {
  metamodelHash,
  BasicEObject,
  create,
  EContentAdapter,
  EPackage,
  createFeatureMapEntry,
  MixedContent,
  isFeatureMapEntry,
  createProxy,
  loadEmfJson,
  MemoryURIHandler,
  saveEmfJson,
  stringifyEmfJson,
  type JsonValue,
  eventTypeName,
  PackageRegistry,
  Resource,
  ResourceSet,
  SapwoodError,
  URI,
  Decimal,
  type Adapter,
  type EDataType,
  type EFactory,
  type EAttribute,
  type EClass,
  type EOperation,
  type EList,
  type EObject,
  type EStructuralFeature,
  type Notification,
  type Notifier,
} from "../../src/index.js";
import { dumpTree, fragmentOf, rootOf } from "./tree.js";

/** The names scenarios give the features for text, comments and CDATA of mixed content. */
const MIXED: Record<string, EStructuralFeature> = {
  "#text": MixedContent.text,
  "#comment": MixedContent.comment,
  "#cdata": MixedContent.cDATA,
};

export interface Step {
  readonly op: string;
  readonly [field: string]: unknown;
}

export interface Scenario {
  readonly id: string;
  /** The add-on package the scenario needs, such as `xmi`; absent for the core's own scenarios. */
  readonly requires?: string;
  readonly metamodel?: string;
  /** False leaves the metamodel's nested packages out of the resource set's registry. */
  readonly nestedPackages?: boolean;
  /**
   * The time zone the scenario is recorded in, as a Java time zone ID: Java EMF writes and reads
   * dates in it. Sapwood is given it as the `timeZone` option. UTC when absent.
   */
  readonly timeZone?: string;
  readonly steps: readonly Step[];
}

export interface StepTrace {
  result?: unknown;
  error?: { kind: string };
  notifications: unknown[];
}

export interface Trace {
  steps: StepTrace[];
  final: Record<string, unknown>;
  resources?: Record<string, unknown>;
}

/** What a step of an add-on package can use from the runner. */
export interface StepContext {
  resource(name: string): Resource;
  /** A text with every generated ID in it replaced by its stand-in. */
  standInAll(text: string): string;
  /** Names the objects at these fragments of a resource, as a `load` step's `names` do. */
  bind(resource: Resource, names: Record<string, string> | undefined): void;
  /** The object a scenario named. */
  object(name: string): EObject;
  /** A value as traces hold it: objects by their names. */
  encode(value: unknown): unknown;
  /** A value as scenarios write it, for a feature: objects by their names, data by their literals. */
  decode(value: unknown, feature?: EStructuralFeature): unknown;
  /** The name a scenario gave a resource, or null. */
  resourceName(resource: Resource): string | null;
  readonly resourceSet: ResourceSet;
  /** Whatever an add-on's steps keep between the steps of one scenario run, by key. */
  readonly state: Map<string, unknown>;
  /** The options that give the scenario's time zone, if it names one; to spread into others. */
  readonly timeZone: { timeZone?: string };
}

/** Steps an add-on package brings to the runner, by `op`. */
export type StepExtensions = Readonly<Record<string, (step: Step, context: StepContext) => unknown>>;

export class ScenarioRunner {
  readonly #registry: PackageRegistry;
  readonly #metamodel: EPackage | null;
  readonly #objects = new Map<string, EObject>();
  readonly #names = new Map<EObject, string>();
  readonly #resources = new Map<string, Resource>();
  readonly #resourceNames = new Map<Resource, string>();
  readonly #resourceSet = new ResourceSet();
  /** The resource a `setMetamodelUri` step put the metamodel in. */
  #metamodelResource: Resource | null = null;
  /** Where `store` steps keep documents; null until the first such step. */
  #store: MemoryURIHandler | null = null;
  /** The names `store` steps gave to resources that loading on demand creates, by URI. */
  readonly #demandNames = new Map<string, string>();
  #notifications: unknown[] = [];
  readonly #adapters = new Map<string, Adapter>();
  readonly #adapterNames = new Map<Adapter, string>();

  readonly #readFixture: (path: string) => unknown;
  readonly #extensions: StepExtensions;
  readonly #extensionState = new Map<string, unknown>();
  /** The scenario's time zone as an option; empty for UTC. */
  #timeZone: { timeZone?: string } = {};

  /** `readFixture` reads a JSON file by its path in the conformance directory. */
  constructor(
    registry: PackageRegistry,
    metamodel: EPackage | null,
    readFixture: (path: string) => unknown = (path) => {
      throw new Error(`no fixture reader for ${path}`);
    },
    extensions: StepExtensions = {},
    known: readonly EPackage[] = metamodel === null ? [] : [metamodel],
  ) {
    this.#extensions = extensions;
    this.#readFixture = readFixture;
    this.#registry = registry;
    // Loading a document finds its classes through the resource set's package registry.
    for (const pkg of known) {
      this.#resourceSet.packageRegistry.register(pkg);
    }
    this.#metamodel = metamodel;
  }

  /** Where the last save that was compared with a fixture file differed from it; for debugging. */
  lastDifferences: string[] = [];

  async run(scenario: Scenario): Promise<Trace> {
    const steps: StepTrace[] = [];
    this.#timeZone = scenario.timeZone === undefined ? {} : { timeZone: scenario.timeZone };
    for (const step of scenario.steps) {
      this.#notifications = [];
      const recorded: StepTrace = { notifications: [] };
      try {
        const result = await this.#step(step);
        if (result !== undefined) {
          recorded.result = result;
        }
      } catch (e) {
        if (!(e instanceof SapwoodError)) {
          throw e;
        }
        recorded.error = { kind: e.kind };
      }
      recorded.notifications = step.unordered === true ? sortedNotifications(this.#notifications) : this.#notifications;
      steps.push(recorded);
    }
    this.#unplaceMetamodel();
    const trace: Trace = { steps, final: this.#finalState() };
    if (this.#resources.size > 0) {
      trace.resources = {};
      for (const [name, resource] of this.#resources) {
        trace.resources[name] = { uri: resource.uri.toString(), contents: this.#encode(resource.contents) };
      }
    }
    return trace;
  }

  /** The adapter that records what named objects and resources notify. */
  readonly #recorder = { notifyChanged: (n: Notification) => this.#notifications.push(this.#notification(n)) };

  async #step(step: Step): Promise<unknown> {
    const recorder = this.#recorder;
    switch (step.op) {
      case "create":
      case "createProxy": {
        const eClass = this.#eClass(step);
        const object = step.op === "create" ? create(eClass) : createProxy(eClass, step["uri"] as string);
        const name = step["as"] as string;
        this.#objects.set(name, object);
        this.#names.set(object, name);
        object.eAdapters().add(recorder);
        return undefined;
      }
      case "isProxy":
        return this.#target(step).eIsProxy();
      case "mixedFeatures":
        return Object.entries(MIXED).map(([entry, feature]) => ({
          entry,
          name: feature.name,
          lowerBound: feature.lowerBound,
          upperBound: feature.upperBound,
          many: feature.many,
          changeable: feature.changeable,
          derived: feature.derived,
          transient: feature.transient,
          volatile: feature.volatile,
          unique: feature.unique,
          featureID: this.#target(step).eClass().getFeatureID(feature),
        }));
      case "proxyUri":
        return this.#standIns(this.#target(step).eProxyURI()?.toString() ?? null);
      case "contents":
        return this.#encode(this.#target(step).eContents());
      case "allContents":
        return this.#encode([...this.#target(step).eAllContents()]);
      case "crossReferences":
        return this.#encode(this.#target(step).eCrossReferences());
      case "addAdapter":
      case "addContentAdapter": {
        const name = step["as"] as string;
        let adapter = this.#adapters.get(name);
        if (adapter === undefined) {
          // Objects whose container this adapter reads while each notification is delivered.
          const observe = (step["observe"] as string[] | undefined) ?? [];
          // With observeIndex, also where each observed object is in its containing list at that moment.
          const withIndex = step["observeIndex"] === true;
          const look = (o: string): unknown =>
            withIndex ? { ...(this.#containerOf(this.#object(o)) as object), index: this.#indexInContainer(this.#object(o)) } : this.#containerOf(this.#object(o));
          const record = (n: Notification): void => {
            const observed = observe.length === 0 ? {} : { observed: Object.fromEntries(observe.map((o) => [o, look(o)])) };
            this.#notifications.push({ adapter: name, ...(this.#notification(n) as object), ...observed });
          };
          adapter =
            step.op === "addAdapter"
              ? { notifyChanged: record }
              : new (class extends EContentAdapter {
                  override notifyChanged(n: Notification): void {
                    super.notifyChanged(n);
                    record(n);
                  }
                })();
          this.#adapters.set(name, adapter);
          this.#adapterNames.set(adapter, name);
        }
        this.#notifier(step).eAdapters().add(adapter);
        return undefined;
      }
      case "removeAdapter":
        return this.#notifier(step).eAdapters().remove(this.#adapter(step));
      case "adapterTargets": {
        const adapter = this.#adapter(step);
        const notifiers: Notifier[] = [...this.#objects.values(), ...this.#resources.values()];
        return this.#encode(notifiers.filter((n) => n.eAdapters().includes(adapter)));
      }
      case "setDeliver":
        this.#notifier(step).eSetDeliver(step["value"] as boolean);
        return undefined;
      case "deliver":
        return this.#notifier(step).eDeliver();
      case "resolve":
        return this.#encode(await this.#resourceSet.resolveFeature(this.#target(step), this.#feature(step)));
      case "resolveAll":
        await this.#resourceSet.resolveAll(step["resource"] !== undefined ? this.#resource(step) : undefined);
        return undefined;
      case "uri":
        return uriCall(step);
      case "convert": {
        const dataType = this.#decode({ uri: step["dataType"] }) as EDataType;
        const factory = dataType.ePackage?.eGet("eFactoryInstance") as EFactory;
        const value = factory.createFromString(dataType, (step["literal"] as string | null | undefined) ?? null, this.#timeZone);
        return { value: this.#encode(value), literal: factory.convertToString(dataType, value, this.#timeZone) };
      }
      case "createResource": {
        const resource = this.#resourceSet.createResource(step["uri"] as string, { useUUIDs: step["uuids"] === true });
        const name = step["as"] as string;
        this.#resources.set(name, resource);
        this.#resourceNames.set(resource, name);
        resource.eAdapters().add(recorder);
        return undefined;
      }
      case "save": {
        const options = step["options"] as Record<string, boolean> | undefined;
        // The trace holds the document as plain JSON, where a long is a number.
        const plain = (document: JsonValue): unknown =>
          JSON.parse(stringifyEmfJson(document));
        const saved = this.#standIns(plain(saveEmfJson(this.#resource(step), {
            ...this.#timeZone,
            ...(options?.["OPTION_USE_ID"] !== undefined ? { useIds: options["OPTION_USE_ID"] } : {}),
            ...(options?.["OPTION_SERIALIZE_TYPE"] !== undefined ? { serializeTypes: options["OPTION_SERIALIZE_TYPE"] } : {}),
            ...(options?.["OPTION_SERIALIZE_DEFAULT_VALUE"] !== undefined
              ? { serializeDefaultValues: options["OPTION_SERIALIZE_DEFAULT_VALUE"] }
              : {}),
          })));
        if (step["file"] !== undefined) {
          // A large document is compared with a fixture file in place of being recorded.
          this.lastDifferences = differences(this.#readFixture(step["file"] as string), saved);
          return { sameAsFile: this.lastDifferences.length === 0 };
        }
        return { json: saved };
      }
      case "comparePackage": {
        // Whether the package a resource holds has the same canonical tree as a registered one.
        const registered = this.#registry.getEPackage(step["nsURI"] as string);
        if (registered === null) {
          throw new Error(`unknown package ${String(step["nsURI"])}`);
        }
        const found = differences(
          comparable(dumpTree(registered), step),
          comparable(dumpTree(this.#resource(step).contents.get(0)), step),
        );
        return { equal: found.length === 0, differences: found };
      }
      case "load": {
        const resource = this.#resource(step);
        const options = step["options"] as Record<string, boolean> | undefined;
        const document = step["file"] !== undefined ? this.#readFixture(step["file"] as string) : step["json"];
        loadEmfJson(resource, document as JsonValue, {
          ...this.#timeZone,
          ...(options?.["OPTION_USE_ID"] !== undefined ? { useIds: options["OPTION_USE_ID"] } : {}),
        });
        this.#bind(resource, step["names"] as Record<string, string> | undefined);
        return undefined;
      }
      case "diagnostics": {
        const resource = this.#resource(step);
        return { errors: this.#encode(resource.errors), warnings: this.#encode(resource.warnings) };
      }
      case "resourceAdd": {
        const contents = this.#resource(step).contents;
        const value = this.#decode(step["value"]) as EObject;
        if (step["index"] !== undefined) {
          contents.addAt(step["index"] as number, value);
          return undefined;
        }
        return contents.add(value);
      }
      case "adapterCount":
        return this.#target(step).eAdapters().size;
      case "unload":
        this.#resource(step).unload();
        return undefined;
      case "setMetamodelUri": {
        // Where the scenario's metamodel is stored. On Java EMF it always has a resource, under its
        // namespace URI unless this step moves it; here it has one only while this step says so.
        const pkg = this.#metamodel as EPackage;
        const uri = step["uri"] as string | null;
        if (uri === null) {
          this.#unplaceMetamodel();
        } else if (this.#metamodelResource === null) {
          this.#metamodelResource = new ResourceSet().createResource(uri);
          this.#metamodelResource.contents.add(pkg);
        } else {
          this.#metamodelResource.uri = uri;
        }
        return undefined;
      }
      case "setUri":
        // A null URI reaches the resource as it is: deviation D6 refuses it.
        this.#resource(step).uri = step["uri"] as string;
        return undefined;
      case "resourceUri":
        return this.#resource(step).uri.toString();
      case "store": {
        // Puts a document where the resource set reads from. A resource that resolution creates
        // for a URI is named, and recorded, when its document is first asked for.
        if (this.#store === null) {
          const store = new MemoryURIHandler();
          this.#store = store;
          this.#resourceSet.uriConverter.handlers.unshift({
            canHandle: (uri) => store.canHandle(uri),
            read: (uri) => {
              const resource = this.#resourceSet.getResource(uri);
              const name = this.#demandNames.get(uri.toString());
              if (resource !== null && name !== undefined && !this.#resourceNames.has(resource)) {
                this.#resources.set(name, resource);
                this.#resourceNames.set(resource, name);
                resource.eAdapters().add(this.#recorder);
              }
              return store.read(uri);
            },
            write: (uri, contents, contentType) => store.write(uri, contents, contentType),
            exists: (uri) => store.exists(uri),
            delete: (uri) => store.delete(uri),
          });
        }
        const uri = step["uri"] as string;
        if (step["xml"] !== undefined) {
          await this.#store.write(uri, new TextEncoder().encode((step["xml"] as string[]).join("\n")));
        }
        if (step["as"] !== undefined) {
          this.#demandNames.set(uri, step["as"] as string);
        }
        return undefined;
      }
      case "loadStored": {
        const resource = this.#resource(step);
        try {
          await resource.load();
        } finally {
          this.#bind(resource, step["names"] as Record<string, string> | undefined);
        }
        return undefined;
      }
      case "findResource":
        return this.#encode(this.#resourceSet.getResource(step["uri"] as string));
      case "isLoaded":
        return this.#resource(step).isLoaded;
      case "setModified":
        this.#resource(step).isModified = step["value"] as boolean;
        return undefined;
      case "isModified":
        return this.#resource(step).isModified;
      case "setTrackingModification":
        this.#resource(step).isTrackingModification = step["value"] as boolean;
        return undefined;
      case "isTrackingModification":
        return this.#resource(step).isTrackingModification;
      case "resourceRemove":
        return this.#resource(step).contents.remove(this.#decode(step["value"]) as EObject);
      case "resourceAddAll": {
        const contents = this.#resource(step).contents;
        const values = (step["values"] as unknown[]).map((v) => this.#decode(v) as EObject);
        return step["index"] !== undefined ? contents.addAllAt(step["index"] as number, values) : contents.addAll(values);
      }
      case "resourceRemoveAll":
        return this.#resource(step).contents.removeAll((step["values"] as unknown[]).map((v) => this.#decode(v) as EObject));
      case "resourceRemoveAt":
        return this.#encode(this.#resource(step).contents.removeAt(step["index"] as number));
      case "resourceSetAt":
        return this.#encode(this.#resource(step).contents.set(step["index"] as number, this.#decode(step["value"]) as EObject));
      case "resourceMove":
        return this.#encode(this.#resource(step).contents.move(step["to"] as number, step["from"] as number));
      case "resourceClear":
        this.#resource(step).contents.clear();
        return undefined;
      case "resourceContents":
        return this.#encode(this.#resource(step).contents.toArray());
      case "resourceOf":
        return this.#encode(this.#target(step).eResource());
      case "fragment": {
        const target = this.#target(step);
        return this.#standIns(target.eResource()?.getURIFragment(target) ?? null);
      }
      case "setId":
        this.#resource(step).setID(this.#target(step), step["id"] as string | null);
        return undefined;
      case "idOf":
        return this.#standIns(this.#resource(step).getID(this.#target(step)));
      case "objectAt": {
        // "fragment" is text, or { "idOf": name } for the ID that object has in the resource now.
        const resource = this.#resource(step);
        const fragment = step["fragment"] as string | { idOf: string };
        if (typeof fragment !== "string") {
          const id = resource.getID(this.#objects.get(fragment.idOf) as EObject);
          if (id === null) {
            throw new Error(`${fragment.idOf} has no ID`);
          }
          return this.#encode(resource.getEObject(id));
        }
        return this.#encode(resource.getEObject(fragment));
      }
      case "set":
        this.#target(step).eSet(this.#feature(step), this.#decode(step["value"], this.#feature(step)));
        return undefined;
      case "unset":
        this.#target(step).eUnset(this.#feature(step));
        return undefined;
      case "get": {
        let value = this.#target(step).eGet(this.#feature(step));
        if (step["index"] !== undefined) {
          value = (value as EList<unknown>).get(step["index"] as number);
        }
        if (step["as"] !== undefined && value instanceof BasicEObject && !this.#names.has(value)) {
          const name = step["as"] as string;
          this.#objects.set(name, value);
          this.#names.set(value, name);
          value.eAdapters().add(recorder);
        }
        return this.#encode(value);
      }
      case "isSet":
        return this.#target(step).eIsSet(this.#feature(step));
      case "add": {
        const list = this.#list(step);
        if (step["index"] !== undefined) {
          list.addAt(step["index"] as number, this.#decode(step["value"], this.#feature(step)));
          return undefined;
        }
        return list.add(this.#decode(step["value"], this.#feature(step)));
      }
      case "addAll": {
        const list = this.#list(step);
        const values = (step["values"] as unknown[]).map((v) => this.#decode(v, this.#feature(step)));
        return step["index"] !== undefined ? list.addAllAt(step["index"] as number, values) : list.addAll(values);
      }
      case "setAt":
        return this.#encode(this.#list(step).set(step["index"] as number, this.#decode(step["value"], this.#feature(step))));
      case "remove":
        return this.#list(step).remove(this.#decode(step["value"], this.#feature(step)));
      case "removeAt":
        return this.#encode(this.#list(step).removeAt(step["index"] as number));
      case "removeAll":
        return this.#list(step).removeAll((step["values"] as unknown[]).map((v) => this.#decode(v, this.#feature(step))));
      case "move":
        return this.#encode(this.#list(step).move(step["to"] as number, step["from"] as number));
      case "clear":
        this.#list(step).clear();
        return undefined;
      case "container":
        return this.#containerOf(this.#target(step));
      case "operations": {
        const eClass = this.#eClass(step);
        const all = eClass.eAllOperations;
        return {
          count: eClass.operationCount,
          all: all.map((operation) => ({
            operation: operationLabel(operation),
            id: eClass.getOperationID(operation),
            ownId: operation.operationID,
            override: ((found) => (found === null ? null : operationLabel(found)))(eClass.getOverride(operation)),
            isOverrideOf: all.filter((other) => operation.isOverrideOf(other)).map(operationLabel),
          })),
          byId: Array.from({ length: eClass.operationCount + 2 }, (_, i) =>
            ((found) => (found === null ? null : operationLabel(found)))(eClass.getEOperation(i - 1)),
          ),
        };
      }
      case "invoke": {
        const named = step["target"] as string | { uri?: string; factory?: string };
        const target =
          typeof named === "string"
            ? this.#target(step)
            : named.factory !== undefined
              ? (this.#registry.getEPackage(named.factory)?.eGet("eFactoryInstance") as EObject)
              : (this.#decode(named) as EObject);
        const operation = this.#decode({ uri: step["operation"] }) as EOperation;
        const args = ((step["args"] as unknown[] | undefined) ?? []).map((arg) => this.#decode(arg));
        const result = target.eInvoke(operation, step["nullArgs"] === true ? null : args);
        return this.#encode(result);
      }
      case "featureIds":
        return this.#eClass(step).eAllStructuralFeatures.map((f) => f.name);
      case "metamodelHash": {
        // Sapwood for TypeScript's hash of a registered package (ADR 0038).
        const hashed = this.#registry.getEPackage(step["nsURI"] as string);
        if (hashed === null) {
          throw new Error(`unknown package ${String(step["nsURI"])}`);
        }
        return metamodelHash(hashed);
      }
      case "dumpPackage": {
        const pkg = this.#registry.getEPackage(step["nsURI"] as string);
        if (pkg === null) {
          throw new Error(`unknown package ${String(step["nsURI"])}`);
        }
        return dumpTree(pkg, (step["exclude"] as string[] | undefined) ?? []);
      }
      default: {
        const extension = this.#extensions[step.op];
        if (extension === undefined) {
          throw new Error(`unknown op ${step.op}`);
        }
        return extension(step, {
          resource: (name) => this.#resource({ op: step.op, resource: name }),
          standInAll: (text) => this.#standInAll(text),
          bind: (resource, names) => this.#bind(resource, names),
          object: (name) => this.#object(name),
          encode: (value) => this.#encode(value),
          decode: (value, feature) => this.#decode(value, feature),
          resourceName: (resource) => this.#resourceNames.get(resource) ?? null,
          resourceSet: this.#resourceSet,
          state: this.#extensionState,
          timeZone: this.#timeZone,
        });
      }
    }
  }

  #bind(resource: Resource, names: Record<string, string> | undefined): void {
    for (const [name, fragment] of Object.entries(names ?? {})) {
      const object = resource.getEObject(fragment);
      if (object === null) {
        throw new Error(`nothing at ${fragment}`);
      }
      this.#objects.set(name, object);
      this.#names.set(object, name);
      object.eAdapters().add(this.#recorder);
    }
  }

  #standInAll(text: string): string {
    return text.replace(/(?<![A-Za-z0-9_-])_[A-Za-z0-9_-]{22}(?![A-Za-z0-9_-])/g, (id) => {
      if (!this.#generatedIds.includes(id)) {
        this.#generatedIds.push(id);
      }
      return `<id:${this.#generatedIds.indexOf(id) + 1}>`;
    });
  }

  #eClass(step: Step): EClass {
    if (step["classObject"] !== undefined) {
      // A class read with a step, such as loadXmi, named like any other object.
      return this.#object(step["classObject"] as string) as EClass;
    }
    const pkg = step["package"] !== undefined ? this.#registry.getEPackage(step["package"] as string) : this.#metamodel;
    const eClass = pkg?.getEClassifier(step["class"] as string) ?? null;
    if (eClass === null) {
      throw new Error(`unknown class ${String(step["class"])}`);
    }
    return eClass as EClass;
  }

  #resource(step: Step): Resource {
    const resource = this.#resources.get(step["resource"] as string);
    if (resource === undefined) {
      throw new Error(`unknown resource ${String(step["resource"])}`);
    }
    return resource;
  }

  #target(step: Step): EObject {
    return this.#object(step["target"] as string);
  }

  /**
   * Where `target` is in its containing feature's list: its index, -1 if the list does not hold it, or null if it has
   * no container or the feature holds one value.
   */
  #indexInContainer(target: EObject): number | null {
    const container = target.eContainer();
    const feature = target.eContainingFeature();
    if (container === null || feature === null || !feature.many) {
      return null;
    }
    return (container.eGet(feature) as EList<EObject>).indexOf(target);
  }

  /** An object's container and containing feature, as `{ container, feature }`. */
  #containerOf(target: EObject): unknown {
    return { container: this.#encode(target.eContainer()), feature: target.eContainingFeature()?.name ?? null };
  }

  #object(name: string): EObject {
    const object = this.#objects.get(name);
    if (object === undefined) {
      throw new Error(`unknown object ${name}`);
    }
    return object;
  }

  #feature(step: Step): EStructuralFeature {
    const target = this.#target(step);
    const feature = target.eClass().getEStructuralFeature(step["feature"] as string);
    if (feature === null) {
      throw new Error(`unknown feature ${String(step["feature"])}`);
    }
    return feature;
  }

  #notifier(step: Step): Notifier {
    return step["resource"] !== undefined ? this.#resource(step) : this.#target(step);
  }

  #adapter(step: Step): Adapter {
    const adapter = this.#adapters.get(step["adapter"] as string);
    if (adapter === undefined) {
      throw new Error(`unknown adapter ${String(step["adapter"])}`);
    }
    return adapter;
  }

  #list(step: Step): EList<unknown> {
    return this.#target(step).eGet(this.#feature(step)) as EList<unknown>;
  }

  /** A scenario value; `feature` gives the attribute type a string literal is converted to. */
  #decode(value: unknown, feature?: EStructuralFeature): unknown {
    if (Array.isArray(value)) {
      return value.map((v) => this.#decode(v, feature));
    }
    if (value !== null && typeof value === "object" && "date" in value) {
      return new Date((value as { date: number }).date);
    }
    if (value !== null && typeof value === "object" && "bytes" in value) {
      return Uint8Array.from((value as { bytes: string }).bytes.match(/../g) ?? [], (pair) => Number.parseInt(pair, 16));
    }
    if (value !== null && typeof value === "object" && "entry" in value && feature !== undefined) {
      // A feature map entry, by the name of the feature it belongs to in the map's class.
      const { entry, value: held } = value as { entry: string; value: unknown };
      const text = MIXED[entry];
      if (text !== undefined) {
        return createFeatureMapEntry(text, held);
      }
      const member = feature.eContainingClass?.getEStructuralFeature(entry) ?? null;
      if (member === null) {
        throw new Error(`unknown feature ${entry}`);
      }
      return createFeatureMapEntry(member, this.#decode(held, member));
    }
    if (typeof value === "string" && feature !== undefined && !feature.isReference) {
      return (feature as EAttribute).eAttributeType?.createFromString(value) ?? value;
    }
    if (value !== null && typeof value === "object" && "ref" in value) {
      return this.#object((value as { ref: string }).ref);
    }
    if (value !== null && typeof value === "object" && "uri" in value) {
      const found = this.#registry.getEObject((value as { uri: string }).uri);
      if (found === null) {
        throw new Error(`unknown metamodel object ${(value as { uri: string }).uri}`);
      }
      return found;
    }
    return value;
  }

  /** Generated IDs seen so far, in order: a trace names each by its position, as "<id:1>". */
  readonly #generatedIds: string[] = [];

  /** Replaces generated IDs in every string of a value, in document order. */
  #standIns(value: unknown): unknown {
    if (typeof value === "string") {
      return value.replace(/(^|#)(_[A-Za-z0-9_-]{22})$/, (_all, prefix: string, id: string) => {
        if (!this.#generatedIds.includes(id)) {
          this.#generatedIds.push(id);
        }
        return `${prefix}<id:${this.#generatedIds.indexOf(id) + 1}>`;
      });
    }
    if (Array.isArray(value)) {
      return value.map((element) => this.#standIns(element));
    }
    if (typeof value === "object" && value !== null) {
      return Object.fromEntries(Object.entries(value).map(([key, member]) => [key, this.#standIns(member)]));
    }
    return value;
  }

  #encode(value: unknown): unknown {
    if (value === null || value === undefined) {
      return null;
    }
    if (value instanceof SapwoodError) {
      return { error: value.kind };
    }
    if (value instanceof Resource) {
      return { resource: this.#resourceNames.get(value) };
    }
    if (value instanceof URI) {
      return value.toString();
    }
    if (typeof value === "object" && value !== null && typeof (value as Adapter).notifyChanged === "function") {
      // An adapter: one a step named, or the recorder every named object carries.
      return { adapter: this.#adapterNames.get(value as Adapter) ?? null };
    }
    if (value instanceof BasicEObject) {
      const name = this.#names.get(value);
      if (name !== undefined) {
        return { ref: name };
      }
      const root = rootOf(value);
      // A registered package, or one that is in a resource: the Java harness asks only for the latter, and
      // every registered package on Java EMF is in one.
      if (
        root instanceof EPackage &&
        root.nsURI !== null &&
        (this.#registry.getEPackage(root.nsURI) === root || root.eResource() !== null)
      ) {
        return { uri: `${root.nsURI}#${fragmentOf(value)}` };
      }
      return { unnamed: value.eClass().name, ...(value.eIsProxy() ? { proxy: value.eProxyURI()?.toString() } : {}) };
    }
    if (isFeatureMapEntry(value)) {
      const text = Object.entries(MIXED).find(([, feature]) => feature === value.eStructuralFeature);
      return { entry: text === undefined ? value.eStructuralFeature.name : text[0], value: this.#encode(value.value) };
    }
    if (typeof value === "object" && typeof (value as { message?: unknown }).message === "string" && !(value instanceof Error)) {
      // A resource diagnostic: its text differs between runtimes; its kind is what is compared.
      return { diagnostic: (value as { kind?: string }).kind ?? null };
    }
    if (value instanceof Uint8Array) {
      return { bytes: [...value].map((b) => b.toString(16).padStart(2, "0")).join("") };
    }
    if (Array.isArray(value)) {
      return value.map((v) => this.#encode(v));
    }
    if (typeof value === "object" && Symbol.iterator in value) {
      return [...(value as Iterable<unknown>)].map((v) => this.#encode(v));
    }
    if (typeof value === "bigint") {
      return String(value);
    }
    if (value instanceof Date) {
      return { date: value.getTime() };
    }
    if (typeof value === "number" && !Number.isFinite(value)) {
      return String(value);
    }
    if (value instanceof Decimal) {
      return value.toString();
    }
    return value;
  }

  #notification(n: Notification): unknown {
    if (n.notifier instanceof Resource && n.featureID === 8) {
      // A time stamp is a Java long, which a trace holds as text.
      return { ...(this.#notification({ ...n, featureID: -8 }) as object), featureID: 8, oldValue: String(n.oldValue), newValue: String(n.newValue) };
    }
    return {
      notifier: this.#encode(n.notifier),
      eventType: eventTypeName(n.eventType),
      feature: n.feature?.name ?? null,
      featureID: n.featureID,
      oldValue: this.#encode(n.oldValue),
      newValue: this.#encode(n.newValue),
      position: n.position,
      wasSet: n.wasSet,
      touch: n.isTouch,
    };
  }

  /** Takes the metamodel out of the resource a step put it in: scenarios share the package. */
  #unplaceMetamodel(): void {
    if (this.#metamodelResource !== null) {
      this.#metamodelResource.contents.remove(this.#metamodel as EPackage);
      this.#metamodelResource = null;
    }
  }

  #finalState(): Record<string, unknown> {
    const result: Record<string, unknown> = {};
    for (const [name, object] of this.#objects) {
      const container = object.eContainer();
      const features: Record<string, unknown> = {};
      for (const feature of object.eClass().eAllStructuralFeatures) {
        if (object.eIsSet(feature)) {
          features[feature.name as string] = this.#encode(object.eGet(feature));
        }
      }
      result[name] = {
        eClass: object.eClass().name,
        container:
          container === null
            ? null
            : { ref: this.#names.get(container) ?? null, feature: object.eContainingFeature()?.name ?? null },
        ...(object.eIsProxy() ? { proxy: this.#standIns(object.eProxyURI()?.toString()) } : {}),
        features,
      };
    }
    return result;
  }
}

/** For a step whose notification order Java EMF does not fix: both sides are compared sorted. */
export function sortedNotifications(notifications: readonly unknown[]): unknown[] {
  const key = (n: unknown): string => JSON.stringify(n, (_k, v: unknown) =>
    v !== null && typeof v === "object" && !Array.isArray(v)
      ? Object.fromEntries(Object.entries(v as Record<string, unknown>).sort(([a], [b]) => (a < b ? -1 : 1)))
      : v,
  );
  return [...notifications].sort((a, b) => (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0));
}

export { PackageRegistry };

function uriCall(step: Step): unknown {
  const call = step.call as string;
  const args = (step.args ?? []) as unknown[];
  const value = step.value as string;
  const text = (uri: URI | null): string | null => (uri === null ? null : uri.toString());
  switch (call) {
    case "encodeSegment":
      return URI.encodeSegment(value, args[0] as boolean);
    case "encodeFragment":
      return URI.encodeFragment(value, args[0] as boolean);
    case "encodeQuery":
      return URI.encodeQuery(value, args[0] as boolean);
    case "encodeAuthority":
      return URI.encodeAuthority(value, args[0] as boolean);
    case "encodeOpaquePart":
      return URI.encodeOpaquePart(value, args[0] as boolean);
    case "decode":
      return URI.decode(value);
    case "createEncoded":
      return text(URI.createURI(value, args[0] as boolean));
    case "createHierarchical":
      return text(
        URI.createHierarchicalURI(
          args[0] as string | null,
          args[1] as string | null,
          args[2] as string | null,
          args[3] as string[] | null,
          args[4] as string | null,
          args[5] as string | null,
        ),
      );
    case "createGeneric":
      return text(URI.createGenericURI(args[0] as string, args[1] as string, args[2] as string | null));
    case "createPlatformResource":
      return text(URI.createPlatformResourceURI(value, args[0] as boolean));
    default:
      break;
  }
  const uri = URI.createURI(value);
  switch (call) {
    case "parts": {
      const flags: Record<string, boolean> = {
        relative: uri.isRelative(),
        hierarchical: uri.isHierarchical(),
        authority: uri.hasAuthority(),
        opaquePart: uri.hasOpaquePart(),
        device: uri.hasDevice(),
        path: uri.hasPath(),
        absolutePath: uri.hasAbsolutePath(),
        relativePath: uri.hasRelativePath(),
        emptyPath: uri.hasEmptyPath(),
        query: uri.hasQuery(),
        fragment: uri.hasFragment(),
        currentDocumentReference: uri.isCurrentDocumentReference(),
        empty: uri.isEmpty(),
        file: uri.isFile(),
        platform: uri.isPlatform(),
        platformResource: uri.isPlatformResource(),
        platformPlugin: uri.isPlatformPlugin(),
        archive: uri.isArchive(),
        trailingPathSeparator: uri.hasTrailingPathSeparator(),
        prefix: uri.isPrefix(),
      };
      return {
        text: uri.toString(),
        scheme: uri.scheme,
        opaquePart: uri.opaquePart,
        authority: uri.authority,
        userInfo: uri.userInfo,
        host: uri.host,
        port: uri.port,
        device: uri.device,
        segments: [...uri.segments],
        path: uri.path,
        devicePath: uri.devicePath,
        query: uri.query,
        fragment: uri.fragment,
        lastSegment: uri.lastSegment,
        fileExtension: uri.fileExtension,
        flags: Object.keys(flags).filter((name) => flags[name]),
      };
    }
    case "resolve":
      return text(
        args.length > 1
          ? uri.resolve(URI.createURI(args[0] as string), args[1] as boolean)
          : uri.resolve(URI.createURI(args[0] as string)),
      );
    case "deresolve":
      return text(
        args.length > 1
          ? uri.deresolve(URI.createURI(args[0] as string), args[1] as boolean, args[2] as boolean, args[3] as boolean)
          : uri.deresolve(URI.createURI(args[0] as string)),
      );
    case "appendSegment":
      return text(uri.appendSegment(args[0] as string));
    case "appendSegments":
      return text(uri.appendSegments(args[0] as string[]));
    case "trimSegments":
      return text(uri.trimSegments(args[0] as number));
    case "segment":
      return uri.segment(args[0] as number);
    case "appendFragment":
      return text(uri.appendFragment(args[0] as string | null));
    case "trimFragment":
      return text(uri.trimFragment());
    case "appendQuery":
      return text(uri.appendQuery(args[0] as string | null));
    case "trimQuery":
      return text(uri.trimQuery());
    case "appendFileExtension":
      return text(uri.appendFileExtension(args[0] as string));
    case "trimFileExtension":
      return text(uri.trimFileExtension());
    case "replacePrefix":
      return text(uri.replacePrefix(URI.createURI(args[0] as string), URI.createURI(args[1] as string)));
    case "toPlatformString":
      return uri.toPlatformString(args[0] as boolean);
    case "equals":
      return uri.equals(URI.createURI(args[0] as string));
    default:
      throw new Error(`unknown URI call ${call}`);
  }
}

/** Lists where two trees differ, as paths with the two values; at most ten. */
function differences(want: unknown, got: unknown, path = "", out: string[] = []): string[] {
  if (out.length >= 10 || JSON.stringify(want) === JSON.stringify(got)) {
    return out;
  }
  const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
  if (isObject(want) && isObject(got)) {
    for (const name of new Set([...Object.keys(want), ...Object.keys(got)])) {
      differences(want[name], got[name], `${path}/${name}`, out);
    }
    // The same members in another order.
    if (out.length === 0) {
      out.push(`${path}: member order ${Object.keys(want).join(",")} != ${Object.keys(got).join(",")}`);
    }
    return out;
  }
  if (Array.isArray(want) && Array.isArray(got) && want.length === got.length) {
    want.forEach((element, i) => differences(element, got[i], `${path}/${i}`, out));
    return out;
  }
  // A member one side lacks reads "null", as in the Java harness.
  out.push(`${path}: ${JSON.stringify(want) ?? "null"} != ${JSON.stringify(got) ?? "null"}`.slice(0, 300));
  return out;
}

/**
 * A package tree prepared for comparison: without the annotations whose source the step lists
 * under "ignoreAnnotations", with its classifiers in name order when "classifiersByName" is set, and
 * with the details of each annotation in key order when "detailsByKey" is set.
 */
function comparable(tree: unknown, step: Step): unknown {
  const ignored = (step["ignoreAnnotations"] as string[] | undefined) ?? [];
  const strip = (node: unknown): unknown => {
    if (Array.isArray(node)) {
      return node.map(strip);
    }
    if (typeof node !== "object" || node === null) {
      return node;
    }
    const out: Record<string, unknown> = {};
    for (const [name, value] of Object.entries(node)) {
      if (name === "eAnnotations") {
        const kept = (value as { source?: string }[]).filter((a) => !ignored.includes(a.source ?? "")).map(strip);
        // A feature that is not set is left out of a tree.
        if (kept.length > 0) {
          out[name] = kept;
        }
      } else if (name === "details" && step["detailsByKey"] === true) {
        // An entry's place shows in its "$id", so that goes too.
        out[name] = (value as { $id?: string; key: string }[])
          .map(({ $id: _, ...entry }) => entry)
          .sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
      } else {
        out[name] = strip(value);
      }
    }
    return out;
  };
  const result = strip(tree) as { eClassifiers?: { name: string }[] };
  if (step["classifiersByName"] === true && result.eClassifiers !== undefined) {
    result.eClassifiers = [...result.eClassifiers].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  }
  return result;
}

/** An operation as "Class.name(Type, Type)". */
function operationLabel(operation: EOperation): string {
  const types = [...operation.eParameters].map((parameter) => parameter.eType?.name ?? "?");
  return `${operation.eContainingClass?.name ?? "?"}.${operation.name}(${types.join(", ")})`;
}
