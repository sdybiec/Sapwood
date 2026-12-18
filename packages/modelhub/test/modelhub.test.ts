import { ModelAccessorBusImpl } from "@eclipse-emfcloud/model-accessor-bus";
import { ModelHubImpl, createModelServiceModelManager, type ModelHub } from "@eclipse-emfcloud/model-service";
import { ModelValidationServiceImpl } from "@eclipse-emfcloud/model-validation";
import {
  create,
  EcorePackage,
  MemoryURIHandler,
  ResourceSet,
  type EClass,
  type EList,
  type EObject,
  type EPackage,
} from "@emf-sapwood/core";
import { beforeEach, describe, expect, it } from "vitest";
import { SapwoodModelServiceContribution, type SapwoodModelService } from "../src/index.js";

/** A library with a required name and contained books, each with a title and a long page count. */
function libraryPackage(): EPackage {
  const ecore = EcorePackage;
  const make = (name: string): EObject => create(ecore.getEClassifier(name) as EClass);
  const pkg = make("EPackage") as EPackage;
  pkg.eSet("name", "lib");
  pkg.eSet("nsURI", "http://sapwood.example/modelhub-test");
  pkg.eSet("nsPrefix", "lib");
  const library = make("EClass") as EClass;
  library.eSet("name", "Library");
  const book = make("EClass") as EClass;
  book.eSet("name", "Book");
  const feature = (owner: EClass, kind: string, name: string, type: EObject, more: Record<string, unknown> = {}): void => {
    const f = make(kind);
    f.eSet("name", name);
    f.eSet("eType", type);
    Object.entries(more).forEach(([key, value]) => f.eSet(key, value));
    (owner.eGet("eStructuralFeatures") as EList<EObject>).add(f);
  };
  feature(library, "EAttribute", "name", ecore.getEClassifier("EString") as EObject, { lowerBound: 1 });
  feature(library, "EReference", "books", book, { containment: true, upperBound: -1 });
  feature(book, "EAttribute", "title", ecore.getEClassifier("EString") as EObject, { lowerBound: 1 });
  feature(book, "EAttribute", "pages", ecore.getEClassifier("ELong") as EObject);
  (pkg.eGet("eClassifiers") as EList<EObject>).add(library);
  (pkg.eGet("eClassifiers") as EList<EObject>).add(book);
  return pkg;
}

const pkg = libraryPackage();
const LIBRARY = "mem:/library.json";

describe("the Model Hub adapter", () => {
  let storage: MemoryURIHandler;
  let hub: ModelHub<string>;
  let service: SapwoodModelService;

  const resourceSet = (): ResourceSet => {
    const set = new ResourceSet();
    set.packageRegistry.register(pkg);
    set.uriConverter.handlers.unshift(storage);
    return set;
  };

  async function store(edit: (library: EObject) => void): Promise<void> {
    const resource = resourceSet().createResource(LIBRARY);
    const library = create(pkg.getEClassifier("Library") as EClass);
    edit(library);
    resource.contents.add(library);
    await resource.save();
  }

  function book(title: string, pages: bigint): EObject {
    const each = create(pkg.getEClassifier("Book") as EClass);
    each.eSet("title", title);
    each.eSet("pages", pages);
    return each;
  }

  beforeEach(async () => {
    storage = new MemoryURIHandler();
    hub = new ModelHubImpl<string>(
      "test",
      createModelServiceModelManager<string>(),
      new ModelValidationServiceImpl<string>(),
      new ModelAccessorBusImpl(),
    );
    hub.addModelServiceContribution(new SapwoodModelServiceContribution({ id: "sapwood", createResourceSet: resourceSet }));
    service = hub.getModelService<SapwoodModelService>("sapwood") as SapwoodModelService;
    await store((library) => {
      library.eSet("name", "City");
      (library.eGet("books") as EList<EObject>).add(book("Ecore", 9007199254740993n));
    });
  });

  it("loads a stored resource as its emfjson, with exact long values as strings", async () => {
    const model = await hub.getModel<Record<string, unknown>>(LIBRARY);
    expect(model).toEqual({
      eClass: "http://sapwood.example/modelhub-test#//Library",
      name: "City",
      books: [{ title: "Ecore", pages: "9007199254740993" }],
    });
    const resource = await service.read(LIBRARY);
    const first = (resource.contents.get(0).eGet("books") as EList<EObject>).get(0);
    expect(first.eGet("pages")).toBe(9007199254740993n);
  });

  it("does not serve model IDs no handler or format serves", async () => {
    const contribution = new SapwoodModelServiceContribution({ id: "x", createResourceSet: resourceSet });
    const persistence = contribution.persistenceContribution;
    expect(await persistence.canHandle(LIBRARY)).toBe(true);
    expect(await persistence.canHandle("mem:/library.unknown")).toBe(false);
    expect(await persistence.canHandle("other:/library.json")).toBe(false);
  });

  it("edits through Model Hub's command stack, with change events, undo, redo and the dirty state", async () => {
    await hub.getModel(LIBRARY);
    const deltas: unknown[] = [];
    const subscription = hub.subscribe(LIBRARY);
    subscription.onModelChanged = (_id, _model, delta) => deltas.push(delta);

    await service.edit(LIBRARY, "Rename", (resource) => {
      const library = resource.contents.get(0);
      library.eSet("name", "Town");
      (library.eGet("books") as EList<EObject>).add(book("XMI", 12n));
    });
    const model = await hub.getModel<{ name: string; books: unknown[] }>(LIBRARY);
    expect(model.name).toBe("Town");
    expect(model.books).toEqual([
      { title: "Ecore", pages: "9007199254740993" },
      { title: "XMI", pages: "12" },
    ]);
    expect(deltas).toHaveLength(1);
    expect(deltas[0]).toEqual(
      expect.arrayContaining([
        { op: "replace", path: "/name", value: "Town" },
        { op: "add", path: "/books/1", value: { title: "XMI", pages: "12" } },
      ]),
    );
    expect(hub.isDirty(LIBRARY)).toBe(true);

    expect(await hub.undo(LIBRARY)).toBe(true);
    expect((await hub.getModel<{ name: string; books: unknown[] }>(LIBRARY)).books).toHaveLength(1);
    expect((await hub.getModel<{ name: string }>(LIBRARY)).name).toBe("City");
    expect(await hub.redo(LIBRARY)).toBe(true);
    expect((await hub.getModel<{ name: string }>(LIBRARY)).name).toBe("Town");
    subscription.close();
  });

  it("saves through Sapwood's storage and formats", async () => {
    await hub.getModel(LIBRARY);
    await service.edit(LIBRARY, "Rename", (resource) => resource.contents.get(0).eSet("name", "Town"));
    expect(await hub.save(LIBRARY)).toBe(true);
    expect(hub.isDirty(LIBRARY)).toBe(false);

    const reread = resourceSet().createResource(LIBRARY);
    await reread.load();
    const library = reread.contents.get(0);
    expect(library.eGet("name")).toBe("Town");
    expect((library.eGet("books") as EList<EObject>).get(0).eGet("pages")).toBe(9007199254740993n);
  });

  it("validates with Sapwood's Diagnostician, giving JSON pointers to the objects", async () => {
    await hub.getModel(LIBRARY);
    expect((await hub.validateModels(LIBRARY)).severity).toBe("ok");

    await service.edit(LIBRARY, "Untitle", (resource) => {
      const books = resource.contents.get(0).eGet("books") as EList<EObject>;
      books.add(create(pkg.getEClassifier("Book") as EClass));
    });
    const diagnostic = await hub.validateModels(LIBRARY);
    expect(diagnostic.severity).toBe("error");
    const flat = [diagnostic, ...(diagnostic.children ?? [])];
    const missing = flat.find((each) => each.path === "/books/1");
    expect(missing).toBeDefined();
    expect(missing?.message).toMatch(/title/);
  });

  it("can leave validation to the application", () => {
    const contribution = new SapwoodModelServiceContribution({ id: "x", createResourceSet: resourceSet, validate: false });
    expect(contribution.validationContribution.getValidators()).toEqual([]);
  });

  it("gives back an edit that fails, leaving the model as it was", async () => {
    await hub.getModel(LIBRARY);
    await expect(
      service.edit(LIBRARY, "Fail", (resource) => {
        resource.contents.get(0).eSet("name", "Lost");
        throw new Error("no");
      }),
    ).rejects.toThrow("no");
    expect((await hub.getModel<{ name: string }>(LIBRARY)).name).toBe("City");
    expect(hub.isDirty(LIBRARY)).toBe(false);
  });
});
