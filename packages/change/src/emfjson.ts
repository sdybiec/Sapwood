import {
  create,
  EcorePackage,
  isFeatureMapEntry,
  loadEmfJson,
  Resource,
  SapwoodError,
  saveEmfJson,
  type EAttribute,
  type EClass,
  type EEnum,
  type EFactory,
  type EList,
  type EObject,
  type EPackage,
  type EReference,
  type EStructuralFeature,
  type JsonValue,
  type ResourceSet,
  type URI,
} from "@emf-sapwood/core";
import { ChangeDescription, conversion, FeatureChange, ListChange, played, ResourceChange, type ChangeKind } from "./model.js";

/** The namespace of Java EMF's change model, which the serialized form follows. */
export const CHANGE_NS_URI = "http://www.eclipse.org/emf/2003/Change";

let built: EPackage | null = null;

/**
 * The part of Java EMF's change metamodel that is serialized, as a dynamic package: classes,
 * features, their order and their defaults as Java EMF's registered package reports them. A
 * change description is written and read through objects of these classes, so the document is
 * the one Java EMF and emfjson-jackson exchange.
 */
export function changePackage(): EPackage {
  if (built !== null) {
    return built;
  }
  const ecore = EcorePackage;
  const meta = (name: string): EClass => ecore.getEClassifier(name) as EClass;
  const classifiers: EObject[] = [];
  const eClass = (name: string): EClass => {
    const c = create(meta("EClass")) as EClass;
    c.eSet("name", name);
    classifiers.push(c);
    return c;
  };
  const feature = (owner: EClass, kind: "EAttribute" | "EReference", name: string, type: EObject, more: Record<string, unknown> = {}): void => {
    const f = create(meta(kind));
    f.eSet("name", name);
    f.eSet("eType", type);
    Object.entries(more).forEach(([key, value]) => f.eSet(key, value));
    (owner.eGet("eStructuralFeatures") as EList<EObject>).add(f);
  };
  const many = { upperBound: -1 };
  const contained = { upperBound: -1, containment: true, resolveProxies: false };
  const eObject = meta("EObject");
  const eString = ecore.getEClassifier("EString") as EObject;

  const kind = create(meta("EEnum")) as EEnum;
  kind.eSet("name", "ChangeKind");
  ["ADD", "REMOVE", "MOVE"].forEach((name, value) => {
    const literal = create(meta("EEnumLiteral"));
    literal.eSet("name", name);
    literal.eSet("value", value);
    (kind.eGet("eLiterals") as EList<EObject>).add(literal);
  });

  const description = eClass("ChangeDescription");
  const entry = eClass("EObjectToChangesMapEntry");
  const featureChange = eClass("FeatureChange");
  const listChange = eClass("ListChange");
  const resourceChange = eClass("ResourceChange");
  feature(description, "EReference", "objectChanges", entry, contained);
  feature(description, "EReference", "objectsToAttach", eObject, contained);
  feature(description, "EReference", "resourceChanges", resourceChange, contained);
  feature(entry, "EReference", "key", eObject, { lowerBound: 1 });
  feature(entry, "EReference", "value", featureChange, contained);
  feature(featureChange, "EAttribute", "featureName", eString);
  feature(featureChange, "EAttribute", "dataValue", eString);
  feature(featureChange, "EAttribute", "set", ecore.getEClassifier("EBoolean") as EObject, { defaultValueLiteral: "true" });
  feature(featureChange, "EReference", "referenceValue", eObject);
  feature(featureChange, "EReference", "listChanges", listChange, contained);
  feature(listChange, "EAttribute", "kind", kind);
  feature(listChange, "EAttribute", "dataValues", eString, { ...many, unique: false });
  feature(listChange, "EAttribute", "index", ecore.getEClassifier("EInt") as EObject, { defaultValueLiteral: "-1" });
  feature(listChange, "EAttribute", "moveToIndex", ecore.getEClassifier("EInt") as EObject);
  feature(listChange, "EReference", "referenceValues", eObject, many);
  feature(resourceChange, "EAttribute", "resourceURI", eString);
  feature(resourceChange, "EReference", "listChanges", listChange, contained);

  const pkg = create(meta("EPackage")) as EPackage;
  pkg.eSet("name", "change");
  pkg.eSet("nsURI", CHANGE_NS_URI);
  pkg.eSet("nsPrefix", "change");
  (pkg.eGet("eClassifiers") as EList<EObject>).addAll([...classifiers, kind]);
  built = pkg;
  return pkg;
}

function make(name: string, values: Record<string, unknown> = {}): EObject {
  const object = create(changePackage().getEClassifier(name) as EClass);
  for (const [key, value] of Object.entries(values)) {
    const feature = object.eClass().getEStructuralFeature(key) as EStructuralFeature;
    if (feature.many) {
      (object.eGet(feature) as EList<unknown>).addAll(value as unknown[]);
    } else {
      object.eSet(feature, value);
    }
  }
  return object;
}

function literal(feature: EStructuralFeature, value: unknown): string | null {
  const [type, factory] = conversion(feature);
  return factory.convertToString(type, value);
}

function parsed(feature: EStructuralFeature, text: string | null): unknown {
  const [type, factory] = conversion(feature);
  return factory.createFromString(type, text);
}


/** emfjson has no form for a feature map, so a change that puts entries into one can't be written. */
function noFormForMaps(feature: EStructuralFeature | null): never {
  throw new SapwoodError("Unsupported", `emfjson cannot hold a change to the feature map '${feature?.name ?? ""}'`);
}

function listChanges(changes: readonly ListChange[], feature: EStructuralFeature | null): EObject[] {
  const kinds = changePackage().getEClassifier("ChangeKind") as EEnum;
  return changes.map((change) =>
    make("ListChange", {
      kind: kinds.getEEnumLiteral(change.kind),
      index: change.index,
      moveToIndex: change.moveToIndex,
      ...(change.values.some(isFeatureMapEntry)
        ? noFormForMaps(feature)
        : feature === null || feature.isReference
        ? { referenceValues: change.values }
        : { dataValues: change.values.map((value) => literal(feature, value)) }),
    }),
  );
}

/**
 * A change description as emfjson, as Java EMF's own would be written by emfjson-jackson from a
 * resource at `uri`: references to model objects are relative to that URI, and the objects to
 * attach are written in full. The objects to detach are not written; a reader works them out.
 */
export interface ChangeSaveOptions {
  /**
   * The ID of each object the description brings in, written as `"@id"` with emfjson's ID option.
   * The Sapwood Protocol sends changes this way, so new objects keep their IDs on every side.
   */
  ids?: (object: EObject) => string | null;
}

export function saveChangeDescription(description: ChangeDescription, uri: URI | string, options: ChangeSaveOptions = {}): JsonValue {
  const root = make("ChangeDescription");
  const resource = new Resource(uri);
  const ids = options.ids;
  const attached = root.eGet("objectsToAttach") as EList<EObject>;
  try {
    // The objects to attach are contained by the description while it is written, as they
    // always are in Java EMF, so that references to them stay inside the document.
    attached.addAll(description.objectsToAttach);
    (root.eGet("objectChanges") as EList<EObject>).addAll(
      [...description.objectChanges].map(([object, changes]) =>
        make("EObjectToChangesMapEntry", {
          key: object,
          value: changes.map((change) =>
            make("FeatureChange", {
              featureName: change.featureName,
              dataValue: change.dataValue,
              set: change.set,
              referenceValue: change.referenceValue,
              listChanges: listChanges(change.listChanges, change.feature),
            }),
          ),
        }),
      ),
    );
    (root.eGet("resourceChanges") as EList<EObject>).addAll(
      description.resourceChanges.map((change) =>
        make("ResourceChange", { resourceURI: change.resourceURI, listChanges: listChanges(change.listChanges, null) }),
      ),
    );
    resource.contents.add(root);
    if (ids !== undefined) {
      for (const object of description.objectsToAttach) {
        for (const each of [object, ...object.eAllContents()]) {
          const id = ids(each);
          if (id !== null) {
            resource.setID(each, id);
          }
        }
      }
    }
    return saveEmfJson(resource, ids === undefined ? {} : { useIds: true });
  } finally {
    attached.clear();
  }
}

/**
 * Reads a change description from emfjson that sits at `uri`. References are looked up in the
 * resources of `resourceSet`, which must be loaded; the objects to attach are new objects made
 * from the document. The package registry of `resourceSet` gets the change package.
 */
export function loadChangeDescription(document: JsonValue, uri: URI | string, resourceSet: ResourceSet): ChangeDescription {
  return load(document, uri, resourceSet, false).description;
}

/**
 * Reads a change description as {@link loadChangeDescription} does, from a document whose objects
 * carry their ID as `"@id"`, and the ID of each object it brings in, for the resource those
 * objects join to take over.
 */
export function loadChangeDescriptionWithIds(
  document: JsonValue,
  uri: URI | string,
  resourceSet: ResourceSet,
): { description: ChangeDescription; ids: Map<EObject, string> } {
  return load(document, uri, resourceSet, true);
}

function load(
  document: JsonValue,
  uri: URI | string,
  resourceSet: ResourceSet,
  useIds: boolean,
): { description: ChangeDescription; ids: Map<EObject, string> } {
  resourceSet.packageRegistry.register(changePackage());
  const resource = new Resource(uri, resourceSet);
  loadEmfJson(resource, document, { useIds });
  const root = resource.contents.get(0);
  const resolve = (object: EObject | null): EObject | null => {
    const proxy = object?.eProxyURI() ?? null;
    return proxy === null ? object : (resourceSet.getEObject(proxy) ?? object);
  };
  const read = (changes: EList<EObject>, feature: EStructuralFeature | null): ListChange[] =>
    changes.toArray().map((change) => {
      const references = (change.eGet("referenceValues") as EList<EObject>).toArray().map(resolve);
      const data = (change.eGet("dataValues") as EList<string>).toArray();
      return new ListChange(
        (change.eGet("kind") as { name: string }).name as ChangeKind,
        change.eGet("index") as number,
        change.eGet("moveToIndex") as number,
        feature !== null && !feature.isReference ? data.map((text) => parsed(feature, text)) : references,
      );
    });

  const description = new ChangeDescription();
  const joined: EObject[] = [];
  for (const entry of (root.eGet("objectChanges") as EList<EObject>).toArray()) {
    const object = resolve(entry.eGet("key") as EObject) as EObject;
    const changes: FeatureChange[] = [];
    for (const change of (entry.eGet("value") as EList<EObject>).toArray()) {
      const feature = object.eClass().getEStructuralFeature(change.eGet("featureName") as string) as EStructuralFeature;
      const set = change.eGet("set") as boolean;
      const lists = read(change.eGet("listChanges") as EList<EObject>, feature);
      const value = feature.many
        ? undefined
        : feature.isReference
          ? resolve(change.eGet("referenceValue") as EObject | null)
          : parsed(feature, change.eGet("dataValue") as string | null);
      const later = feature.many ? () => (set ? played((object.eGet(feature) as EList<unknown>).toArray(), lists) : []) : null;
      changes.push(new FeatureChange(feature, set, value, lists, later));
      if (feature.isReference && (feature as EReference).containment) {
        // What the feature contains now and will not after the change is to be detached.
        const now = feature.many ? (object.eGet(feature) as EList<EObject>).toArray() : [object.eGet(feature) as EObject | null];
        const then = feature.many ? (set ? played(now, lists) : []) : [set ? value : null];
        joined.push(...now.filter((each): each is EObject => each !== null && !then.includes(each)));
      }
    }
    description.objectChanges.set(object, changes);
  }
  for (const change of (root.eGet("resourceChanges") as EList<EObject>).toArray()) {
    const target = resourceSet.getResource(change.eGet("resourceURI") as string);
    if (target !== null) {
      const lists = read(change.eGet("listChanges") as EList<EObject>, null);
      const now = target.contents.toArray();
      joined.push(...now.filter((each) => !played(now, lists).includes(each)));
      description.resourceChanges.push(new ResourceChange(target, null, lists));
    }
  }
  const attached = root.eGet("objectsToAttach") as EList<EObject>;
  description.objectsToAttach = attached.toArray();
  const ids = new Map<EObject, string>();
  for (const object of description.objectsToAttach) {
    for (const each of [object, ...object.eAllContents()]) {
      const id = resource.getID(each);
      if (id !== null) {
        ids.set(each, id);
      }
    }
  }
  attached.clear();
  description.objectsToDetach = joined;
  return { description, ids };
}
