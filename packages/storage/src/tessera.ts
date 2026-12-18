// Reading models partitioned by Tessera (ADR 0056). A Tessera store is a folder: one XMI file per
// partition under `partitions/`, named after its root's ID, beside sidecars Tessera keeps for
// itself and, from Tessera 2.5, a `journal/` of saves. Partitions refer to one another by `href`,
// relative to the partition, so the runtime's own proxy resolution loads each one the first time
// it is reached. Sapwood reads stores and never writes them: edits go to a server, where Tessera
// saves them.

import {
  URI,
  type EObject,
  type EStructuralFeature,
  type FeatureRef,
  type Resource,
  type ResourceSet,
  type StoredContents,
  type URIHandler,
} from "@emf-sapwood/core";

/** Options for {@link TesseraStore.open}. */
export interface TesseraStoreOptions {
  /**
   * The names of the files in the store's `journal/` folder, for stores whose handler cannot list
   * them. With them, a save Tessera committed but did not finish applying is read as Tessera reads
   * it, from the journal. Without them, the partitions are read as they are stored.
   */
  readonly journalFiles?: () => Promise<readonly string[]>;
}

const PARTITIONS = "partitions";
const JOURNAL = "journal";
const END = "END ";

/**
 * A Tessera store opened for reading: its root partition, loaded, and the others loaded as they
 * are reached through the resource set's asynchronous resolution (`resolveFeature`, or
 * {@link TesseraStore.get}), as for any proxy (ADR 0004). The resource set needs the store's
 * packages, a URI handler that serves the store, and the XMI format registered for `xmi` (from
 * `@emf-sapwood/xmi`).
 */
export class TesseraStore {
  readonly #resourceSet: ResourceSet;
  readonly #base: URI;
  readonly #root: Resource;

  private constructor(resourceSet: ResourceSet, base: URI, root: Resource) {
    this.#resourceSet = resourceSet;
    this.#base = base;
    this.#root = root;
  }

  /**
   * Opens the model whose root partition is the object with the ID `rootId`, from the store at
   * `base`, and loads that partition. Reads through any committed journal it is shown.
   */
  static async open(resourceSet: ResourceSet, base: URI | string, rootId: string, options: TesseraStoreOptions = {}): Promise<TesseraStore> {
    const baseURI = typeof base === "string" ? URI.createURI(base) : base;
    if (options.journalFiles !== undefined) {
      const journal = await readJournals(resourceSet, baseURI, await options.journalFiles());
      if (journal.size > 0) {
        resourceSet.uriConverter.handlers.unshift(new JournalHandler(resourceSet, journal));
      }
    }
    const root = resourceSet.createResource(partitionURI(baseURI, rootId));
    await root.load();
    return new TesseraStore(resourceSet, baseURI, root);
  }

  /** The store's base URI. */
  get base(): URI {
    return this.#base;
  }

  /** The model's root object. */
  get root(): EObject {
    return this.#root.contents.get(0);
  }

  /**
   * A feature's value, after loading the partitions its proxies name: `resolveFeature` of the
   * resource set. A partition the value reaches is loaded once, the first time.
   */
  get(object: EObject, feature: FeatureRef): Promise<unknown> {
    return this.#resourceSet.resolveFeature(object, feature);
  }

  /**
   * One element of a many-valued feature, after loading only the partition its proxy names, where
   * {@link get} would load every partition the list reaches. Proxies whose partitions are loaded
   * by then are replaced in the list; the others stay proxies.
   */
  async getAt(object: EObject, feature: EStructuralFeature | string, index: number): Promise<EObject> {
    const list = object.eGet(feature) as { get(index: number): EObject };
    const element = list.get(index);
    if (!element.eIsProxy()) {
      return element;
    }
    await this.#resourceSet.resolve(element);
    const featureObject = typeof feature === "string" ? object.eClass().getEStructuralFeature(feature) : feature;
    if (featureObject !== null) {
      this.#resourceSet.internalResolveLoaded(object as never, featureObject);
    }
    return list.get(index);
  }

  /** The partitions loaded so far, the root's first. */
  get loadedPartitions(): readonly Resource[] {
    return this.#resourceSet.resources.filter((r) => r.isLoaded && this.isPartition(r.uri));
  }

  /** Whether a URI names a partition of this store. */
  isPartition(uri: URI): boolean {
    const text = uri.trimFragment().toString();
    const prefix = `${partitionsFolder(this.#base)}/`;
    return text.startsWith(prefix) && text.endsWith(".xmi") && !text.slice(prefix.length).includes("/");
  }

  /**
   * Unloads a partition other than the root's, to free memory: its objects become proxies, which
   * load it again when they are reached.
   */
  unload(partition: Resource): void {
    if (partition === this.#root) {
      throw new Error("the root partition stays loaded while the store is open");
    }
    partition.unload();
  }
}

/** The URI of the partition whose root has the ID `id`, as Tessera names it. */
export function partitionURI(base: URI, id: string): URI {
  return URI.createURI(`${partitionsFolder(base)}/${partitionFileName(id)}.xmi`);
}

/**
 * A partition ID as a file name, as Tessera writes it so that IDs differing only in case stay two
 * files on file systems that ignore case: an upper-case letter is written `~` and the letter in
 * lower case, and `~` is written `~~`.
 */
export function partitionFileName(id: string): string {
  let name = "";
  for (const char of id) {
    if (char === "~") {
      name += "~~";
    } else if (char >= "A" && char <= "Z") {
      name += `~${char.toLowerCase()}`;
    } else {
      name += char;
    }
  }
  return name;
}

function partitionsFolder(base: URI): string {
  return `${base.toString().replace(/\/+$/, "")}/${PARTITIONS}`;
}

function under(base: URI, relative: string): string {
  return `${base.toString().replace(/\/+$/, "")}/${relative}`;
}

/** What committed journals change: a target's new bytes, by the staged file that holds them, or `null` for a delete. */
type JournalView = Map<string, string | null>;

/**
 * Reads the committed journals among `files`, in the order Tessera applies them (by save ID), into
 * what each target holds once they are applied. A journal without its closing `END` line was never
 * committed: Tessera discards it, and so does this.
 */
async function readJournals(resourceSet: ResourceSet, base: URI, files: readonly string[]): Promise<JournalView> {
  const view: JournalView = new Map();
  const saves = files.filter((f) => f.endsWith(".journal")).map((f) => f.slice(0, -".journal".length)).sort();
  for (const save of saves) {
    const uri = URI.createURI(under(base, `${JOURNAL}/${save}.journal`));
    const handler = resourceSet.uriConverter.getURIHandler(uri);
    if (handler === null) {
      throw new Error(`no URI handler serves '${uri}'`);
    }
    const lines = new TextDecoder().decode((await handler.read(uri)).contents).split("\n").map((l) => l.replace(/\r$/, ""));
    while (lines.length > 0 && lines[lines.length - 1] === "") {
      lines.pop();
    }
    const last = lines[lines.length - 1];
    if (last === undefined || !last.startsWith(END) || Number(last.slice(END.length).trim()) !== lines.length - 1) {
      continue;
    }
    for (const line of lines.slice(0, -1)) {
      if (line.startsWith("D ")) {
        view.set(target(base, line.slice(2)), null);
        continue;
      }
      // W <index> <c|u> <token|-> <target>
      const parts = line.split(" ");
      const index = parts[1];
      const where = parts.slice(4).join(" ");
      const name = where.slice(where.lastIndexOf("/") + 1);
      view.set(target(base, where), under(base, `${JOURNAL}/${save}.${index}.${name}.staged`));
    }
  }
  return view;
}

function target(base: URI, where: string): string {
  return URI.createURI(where).resolve(URI.createURI(`${base.toString().replace(/\/+$/, "")}/`)).toString();
}

/** Serves what the committed journals wrote in place of the stored files; reads only. */
class JournalHandler implements URIHandler {
  readonly #resourceSet: ResourceSet;
  readonly #view: JournalView;

  constructor(resourceSet: ResourceSet, view: JournalView) {
    this.#resourceSet = resourceSet;
    this.#view = view;
  }

  canHandle(uri: URI): boolean {
    return this.#view.has(uri.trimFragment().toString());
  }

  async read(uri: URI): Promise<StoredContents> {
    const staged = this.#view.get(uri.trimFragment().toString());
    if (staged === null || staged === undefined) {
      throw new Error(`a committed save deleted '${uri}'`);
    }
    const stagedURI = URI.createURI(staged);
    return this.#next(stagedURI).read(stagedURI);
  }

  async exists(uri: URI): Promise<boolean> {
    return this.#view.get(uri.trimFragment().toString()) !== null;
  }

  write(uri: URI): Promise<void> {
    return Promise.reject(new Error(`a Tessera store is read only: '${uri}'`));
  }

  delete(uri: URI): Promise<void> {
    return Promise.reject(new Error(`a Tessera store is read only: '${uri}'`));
  }

  #next(uri: URI): URIHandler {
    const handler = this.#resourceSet.uriConverter.handlers.find((h) => h !== this && h.canHandle(uri));
    if (handler === undefined) {
      throw new Error(`no URI handler serves '${uri}'`);
    }
    return handler;
  }
}
