// The runtime as an EMF Cloud Model Hub model service (ADR 0055). Model Hub keeps each model as a
// plain JSON object with its own command stack and changes it only by JSON Patch, so the model it
// holds is the resource's emfjson. Sapwood reads that JSON into a fresh resource whenever it needs
// objects: to save, to validate and to run an edit, which hands Model Hub the changed JSON back.

import {
  createModelUpdaterCommand,
  type CommandResult,
  type ModelManager,
  type SimpleCommand,
} from "@eclipse-emfcloud/model-manager";
import type {
  ModelHub,
  ModelPersistenceContribution,
  ModelServiceContribution,
  ModelValidationContribution,
} from "@eclipse-emfcloud/model-service";
import type { Diagnostic as HubDiagnostic, Validator } from "@eclipse-emfcloud/model-validation";
import {
  Decimal,
  loadEmfJson,
  saveEmfJson,
  URI,
  type EmfJsonSaveOptions,
  type EObject,
  type JsonValue,
  type Resource,
  type ResourceSet,
} from "@emf-sapwood/core";
import { Diagnostician, type Diagnostic } from "@emf-sapwood/validation";

/** Options for {@link SapwoodModelServiceContribution}. */
export interface SapwoodModelServiceOptions {
  /** The contribution's ID, by which `ModelHub.getModelService` finds its {@link SapwoodModelService}. */
  readonly id: string;
  /**
   * Makes the resource set a model is read into: with its packages, URI handlers and formats. Called
   * once for each load, save, validation and edit, so each works on a resource of its own.
   */
  readonly createResourceSet: () => ResourceSet;
  /**
   * Whether this contribution serves a model ID. By default, every ID that is a URI a handler of the
   * resource set serves, in a format it knows.
   */
  readonly canHandle?: (modelId: string) => boolean | Promise<boolean>;
  /** Validate models with Sapwood's Diagnostician. Default true. */
  readonly validate?: boolean;
  /** How the model Model Hub holds is written; see `saveEmfJson`. */
  readonly emfJson?: EmfJsonSaveOptions;
}

/** Changes a model's objects, in a resource read from the model Model Hub holds. */
export type ResourceEdit = (resource: Resource) => void | Promise<void>;

/**
 * The model service a {@link SapwoodModelServiceContribution} offers through
 * `ModelHub.getModelService(id)`: Sapwood's objects for Model Hub's models.
 */
export interface SapwoodModelService {
  /**
   * A resource read from a model: the one given, or the one Model Hub holds now. The resource is
   * a copy: changing it changes nothing in Model Hub; use {@link edit} for that.
   */
  read(modelId: string, model?: object): Promise<Resource>;
  /** A Model Hub command that runs an edit when it is executed, for a compound or a stack of your own. */
  command(modelId: string, label: string, edit: ResourceEdit): SimpleCommand<string>;
  /** Runs an edit on a model through the command stack of that model's ID, so it can be undone. */
  edit(modelId: string, label: string, edit: ResourceEdit): CommandResult<string>;
}

/**
 * A Model Hub model service contribution for models Sapwood can load: give it to
 * `ModelHub.addModelServiceContribution`. Model Hub then loads and saves them through Sapwood's
 * storage and formats, validates them with Sapwood's Diagnostician, and edits them through the
 * {@link SapwoodModelService}, on its own command stack, with undo and redo.
 */
export class SapwoodModelServiceContribution implements ModelServiceContribution<string, object> {
  readonly id: string;
  readonly persistenceContribution: ModelPersistenceContribution<string, object>;
  readonly validationContribution: ModelValidationContribution<string, object>;
  readonly #options: SapwoodModelServiceOptions;
  #modelManager: ModelManager<string> | undefined;
  #modelHub: ModelHub<string> | undefined;
  readonly #service: SapwoodModelService;

  constructor(options: SapwoodModelServiceOptions) {
    this.id = options.id;
    this.#options = options;
    this.persistenceContribution = {
      canHandle: async (modelId) => (options.canHandle ?? ((id) => this.#serves(id)))(modelId),
      loadModel: async (modelId) => {
        const resource = options.createResourceSet().createResource(modelId);
        await resource.load();
        return this.#write(resource);
      },
      saveModel: async (modelId, model) => {
        const resource = this.#read(modelId, model);
        await resource.save();
        return true;
      },
    };
    this.validationContribution = {
      getValidators: () => (options.validate === false ? [] : [this.#validator()]),
    };
    this.#service = {
      read: async (modelId, model) => this.#read(modelId, model ?? (await this.#current(modelId))),
      command: (modelId, label, edit) => this.#command(modelId, label, edit),
      edit: (modelId, label, edit) => this.#manager().getCommandStack(modelId).execute(this.#command(modelId, label, edit)),
    };
  }

  getModelService<S>(): S {
    return this.#service as S;
  }

  setModelManager(modelManager: ModelManager<string>): void {
    this.#modelManager = modelManager;
  }

  setModelHub(modelHub: ModelHub<string>): void {
    this.#modelHub = modelHub;
  }

  /** Validation runs through the validation contribution; the service itself is not needed. */
  setValidationService(_validationService: Parameters<ModelServiceContribution<string, object>["setValidationService"]>[0]): void {}

  /** The contribution offers no model accessors, so it needs no accessor bus. */
  setModelAccessorBus(_modelAccessorBus: Parameters<ModelServiceContribution<string, object>["setModelAccessorBus"]>[0]): void {}

  /** The model Model Hub holds now, loading it if it has not yet. */
  async #current(modelId: string): Promise<object> {
    const loaded = this.#manager().getModel(modelId);
    if (loaded !== undefined) {
      return loaded;
    }
    if (this.#modelHub === undefined) {
      throw new Error(`Model Hub has not loaded the model '${modelId}'`);
    }
    return this.#modelHub.getModel(modelId);
  }

  #manager(): ModelManager<string> {
    if (this.#modelManager === undefined) {
      throw new Error("the contribution has not been added to a Model Hub");
    }
    return this.#modelManager;
  }

  #serves(modelId: string): boolean {
    let uri: URI;
    try {
      uri = URI.createURI(modelId);
    } catch {
      return false;
    }
    const resourceSet = this.#options.createResourceSet();
    return resourceSet.uriConverter.getURIHandler(uri) !== null && resourceSet.resourceFormats.getFormat(uri, null) !== null;
  }

  #read(modelId: string, model: object): Resource {
    const resource = this.#options.createResourceSet().createResource(modelId);
    loadEmfJson(resource, model as JsonValue);
    return resource;
  }

  #write(resource: Resource): object {
    return toHub(saveEmfJson(resource, this.#options.emfJson)) as object;
  }

  #command(modelId: string, label: string, edit: ResourceEdit): SimpleCommand<string> {
    return createModelUpdaterCommand<string, object>(label, modelId, async (workingCopy) => {
      const resource = this.#read(modelId, workingCopy);
      await edit(resource);
      replaceContents(workingCopy, this.#write(resource));
    });
  }

  #validator(): Validator<string, object> {
    return {
      validate: async (modelId, model) => {
        const resource = this.#read(modelId, model);
        const diagnostician = new Diagnostician();
        const children: HubDiagnostic[] = [];
        for (const root of resource.contents.toArray()) {
          const diagnostic = await diagnostician.validate(root);
          children.push(...diagnostic.children.map((child) => toHubDiagnostic(child, resource)));
        }
        return summary(children);
      },
    };
  }
}

/**
 * Model Hub copies and compares models as JSON, which has no place for a `bigint` or a `Decimal`:
 * they go to Model Hub as strings, which Sapwood's emfjson reader accepts for those types.
 */
function toHub(value: JsonValue): unknown {
  if (typeof value === "bigint" || value instanceof Decimal) {
    return value.toString();
  }
  if (Array.isArray(value)) {
    return value.map(toHub);
  }
  if (value !== null && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([key, each]) => [key, toHub(each)]));
  }
  return value;
}

/** Makes Model Hub's working copy hold the edited model, in place, so it can diff the two. */
function replaceContents(target: object, source: object): void {
  if (Array.isArray(target)) {
    target.splice(0, target.length, ...(Array.isArray(source) ? source : [source]));
    return;
  }
  if (Array.isArray(source)) {
    throw new Error("an edit of a model with one root left it with several; give the model several roots from the start");
  }
  const record = target as Record<string, unknown>;
  for (const key of Object.keys(record)) {
    delete record[key];
  }
  Object.assign(record, source);
}

const SEVERITY: Record<Diagnostic["severity"], HubDiagnostic["severity"]> = {
  ok: "ok",
  info: "info",
  warning: "warn",
  error: "error",
  cancel: "error",
};
const ORDER: HubDiagnostic["severity"][] = ["ok", "info", "warn", "error"];

function toHubDiagnostic(diagnostic: Diagnostic, resource: Resource): HubDiagnostic {
  const object = diagnostic.data.find((each): each is EObject => isEObject(each));
  const children = diagnostic.children.map((child) => toHubDiagnostic(child, resource));
  return {
    severity: SEVERITY[diagnostic.severity],
    source: diagnostic.source,
    code: String(diagnostic.code),
    path: object === undefined ? "" : jsonPointer(object, resource),
    message: diagnostic.message,
    ...(children.length > 0 ? { children } : {}),
  };
}

function summary(children: HubDiagnostic[]): HubDiagnostic {
  if (children.length === 0) {
    return { severity: "ok", source: "sapwood", path: "", message: "OK" };
  }
  if (children.length === 1) {
    return children[0] as HubDiagnostic;
  }
  const severity = children.reduce((worst, each) => (ORDER.indexOf(each.severity) > ORDER.indexOf(worst) ? each.severity : worst), "ok" as HubDiagnostic["severity"]);
  return { severity, source: "sapwood", path: "", message: "Diagnosis of the model", children };
}

function isEObject(value: unknown): value is EObject {
  return value !== null && typeof value === "object" && typeof (value as EObject).eClass === "function" && typeof (value as EObject).eContainer === "function";
}

/** Where an object stands in the model's emfjson: feature names and list indexes from the root. */
function jsonPointer(object: EObject, resource: Resource): string {
  const steps: string[] = [];
  let current: EObject = object;
  for (;;) {
    const container = current.eContainer();
    const feature = current.eContainingFeature();
    if (container === null || feature === null) {
      const roots = resource.contents.toArray();
      const index = roots.indexOf(current);
      if (index < 0) {
        return "";
      }
      if (roots.length > 1) {
        steps.push(String(index));
      }
      break;
    }
    if (feature.many) {
      const list = container.eGet(feature) as { toArray(): unknown[] };
      steps.push(String(list.toArray().indexOf(current)));
    }
    steps.push((feature.name ?? "").replace(/~/g, "~0").replace(/\//g, "~1"));
    current = container;
  }
  return steps.length === 0 ? "" : `/${steps.reverse().join("/")}`;
}
