import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { create, ResourceSet, type EClass, type EList, type EObject, type EPackage, type EStructuralFeature, type JsonValue } from "@emf-sapwood/core";
import { AddCommand, MoveCommand, RecordingCommand, RemoveCommand, SetCommand, type Command } from "@emf-sapwood/edit";
import { MemorySyncCache, SyncClient, type DroppedCommand, type SyncedResource, type Transport } from "../src/index.js";
import { openSocket, serverAvailable, serverViolations, startServer, type RunningServer } from "./reference-server.js";
import { conformanceEcore, conformanceMetamodel, SHELF_MODELS, shelfVersion } from "./support.js";

afterEach(() => {
  // Everything the server sent fits the protocol's schema (ADR 0067).
  expect(serverViolations.splice(0)).toEqual([]);
});

/*
 * The end-to-end scenarios in conformance/end-to-end: scripted clients against the Java reference
 * server. Each client's messages are held both ways, so the script decides when a change reaches
 * the server and when a client hears the answer, and every run takes the same course. After the
 * last step all clients are brought up to date, and each, and a client that opens the resource
 * afresh, must hold the same document.
 */
const DIR = fileURLToPath(new URL("../../../conformance/end-to-end/", import.meta.url));

/** An object to make: a class and values, which may be other objects to make. */
interface NewObject {
  new: string;
  values?: Record<string, Value>;
}
/** A reference to an object already in the client's resource, by path fragment such as `//@shelves.0`. */
interface Ref {
  ref: string;
}
type Value = string | number | boolean | null | NewObject | Ref | Value[];

type CommandSpec =
  | { kind: "set"; target: string; feature: string; value: Value }
  | { kind: "add"; target: string; feature: string; values: Value[]; index?: number }
  | { kind: "remove"; target: string; feature: string; values: Value[] }
  | { kind: "move"; target: string; feature: string; value: Value; index: number }
  | { kind: "addRoots"; values: Value[] };

interface Expectation {
  object: string;
  feature: string;
  value: JsonValue;
}

type Step =
  | { client: string; execute: CommandSpec; canExecute?: boolean }
  | { client: string; send: true; replies: ("ack" | "reject")[] }
  | { client: string; receive: string[] }
  | { settle: true }
  | { client?: string; expect: Expectation[] }
  | { client: string; dropped: string[] }
  | { client: string; pending: number }
  | { client: string; upgrade: { target?: string }; steps?: number; problems?: number }
  | { client: string; reopen: true }
  | { open: string; knows?: string[]; nsURI?: string; hash?: string; error?: string }
  | { client?: string; nsURI: string }
  | { client: string; disconnect: true; flush?: boolean }
  | { client: string; reconnect: true; answer?: "delta" | "snapshot" }
  | { client: string; reload: true };

/** A client, and the metamodel versions its resource set knows (by nsURI) besides the library. */
interface ClientSpec {
  name: string;
  knows?: string[];
}

interface Scenario {
  id: string;
  description: string;
  metamodel: string;
  /** The version the resource starts at, which every client opens with; none for the library. */
  nsURI?: string;
  initial: NewObject[];
  clients: (string | ClientSpec)[];
  steps: Step[];
  final?: Expectation[];
}

/** The metamodels the server knows besides the Shelf lineage; a scenario names one of them. */
const METAMODELS = ["metamodels/library.ecore", "metamodels/validation.ecore"];

/** A resource set that knows the scenario's metamodel and the given Shelf versions. */
function resourceSetFor(base: EPackage, knows: readonly string[] = []): ResourceSet {
  const resourceSet = new ResourceSet();
  resourceSet.packageRegistry.register(base);
  knows.forEach((nsURI) => resourceSet.packageRegistry.register(shelfVersion(nsURI)));
  return resourceSet;
}

/** The package new objects are made from: that of the resource's first root, or the scenario's. */
function packageOf(synced: SyncedResource, fallback: EPackage): EPackage {
  return synced.resource.contents.get(0)?.eClass().ePackage ?? fallback;
}

const scenarios: Scenario[] = readdirSync(DIR)
  .filter((name) => name.endsWith(".json"))
  .sort()
  .map((name) => JSON.parse(readFileSync(join(DIR, name), "utf8")) as Scenario);

/** The reference server's output so far, quoted when a wait times out. */
let serverOutput = (): Promise<string> => Promise.resolve("");

/** A transport that holds messages both ways until the script lets them through. */
class HeldTransport implements Transport {
  readonly outbox: string[] = [];
  readonly inbox: Record<string, unknown>[] = [];
  #listener: ((text: string) => void) | null = null;

  constructor(readonly socket: WebSocket) {
    socket.addEventListener("message", (event) => this.inbox.push(JSON.parse(String(event.data)) as Record<string, unknown>));
  }

  send(text: string): void {
    this.outbox.push(text);
  }

  onMessage(listener: (text: string) => void): void {
    this.#listener = listener;
  }

  close(): void {
    this.socket.close();
  }

  /** Sends what the client sent so far; returns the transactions of the changes among it. */
  flush(): string[] {
    const sent = this.outbox.splice(0);
    sent.forEach((text) => this.socket.send(text));
    return sent.map((text) => JSON.parse(text) as { type: string; transaction?: string }).flatMap((m) => (m.type === "change" ? [m.transaction as string] : []));
  }

  /** Hands the client what has arrived, in order; with `count`, only that many of the first. */
  deliver(count?: number): void {
    for (const message of this.inbox.splice(0, count ?? this.inbox.length)) {
      this.#listener?.(JSON.stringify(message));
    }
  }

  async until(done: () => boolean, what: string): Promise<void> {
    for (let i = 0; i < 400; i++) {
      if (done()) {
        return;
      }
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    // The server's threads show whether it is stuck or never had the message.
    throw new Error(`timed out waiting for ${what}; held: ${JSON.stringify(this.inbox.map((m) => m.type))}; server output and threads:\n${await serverOutput()}`);
  }
}

interface Client {
  readonly name: string;
  /** Replaced by a reconnect. */
  transport: HeldTransport;
  /** Replaced, with the resource, by a reload. */
  client: SyncClient;
  synced: SyncedResource;
  readonly dropped: DroppedCommand[];
  /** The page's local cache (ADR 0052), which outlives a reload. */
  readonly cache: MemorySyncCache;
  readonly knows: readonly string[];
  readonly nsURI: string | undefined;
}

/** A command that adds root objects to a resource. */
class AddRoots extends RecordingCommand {
  constructor(
    readonly synced: SyncedResource,
    readonly objects: EObject[],
  ) {
    super(null, "Add roots");
  }
  protected prepare(): boolean {
    return true;
  }
  protected doExecute(): void {
    this.synced.resource.contents.addAll(this.objects);
  }
}

function feature(object: EObject, name: string): EStructuralFeature {
  const found = object.eClass().getEStructuralFeature(name);
  if (found === null) {
    throw new Error(`${object.eClass().name as string} has no feature ${name}`);
  }
  return found;
}

function target(synced: SyncedResource, path: string): EObject {
  const found = synced.resource.getEObject(path);
  if (found === null) {
    throw new Error(`no object at ${path} in ${synced.uri}`);
  }
  return found;
}

/** Makes a value: new objects are made once, here, so a re-executed command adds the same ones. */
function makeValue(synced: SyncedResource, spec: Value, pkg: EPackage): unknown {
  if (Array.isArray(spec)) {
    return spec.map((each) => makeValue(synced, each, pkg));
  }
  if (spec !== null && typeof spec === "object") {
    if ("ref" in spec) {
      return target(synced, spec.ref);
    }
    const eClass = pkg.getEClassifier(spec.new) as EClass | null;
    if (eClass === null) {
      throw new Error(`${pkg.nsURI as string} has no class ${spec.new}`);
    }
    const object = create(eClass);
    for (const [name, each] of Object.entries(spec.values ?? {})) {
      const made = makeValue(synced, each, pkg);
      const f = feature(object, name);
      if (f.many) {
        (object.eGet(f) as EList<unknown>).addAll(made as unknown[]);
      } else {
        object.eSet(f, made);
      }
    }
    return object;
  }
  return spec;
}

/**
 * The command to execute, as a function that builds it again for every re-execution. New objects
 * are made once, here. The target and referenced objects are the ones at their paths now, and are
 * found again by their IDs, and the feature by name, each time: a command re-executed after the
 * document was loaded again (as after an upgrade) applies to the same objects as they are now, and
 * one whose object is gone can no longer execute.
 */
function command(synced: SyncedResource, spec: CommandSpec, pkg: EPackage): () => Command {
  const byID = (path: string): (() => EObject | null) => {
    const id = synced.resource.getID(target(synced, path));
    if (id === null) {
      throw new Error(`no ID for ${path} in ${synced.uri}`);
    }
    return () => synced.resource.getEObject(id);
  };
  const prepare = (each: Value): (() => unknown) => {
    if (Array.isArray(each)) {
      const parts = each.map(prepare);
      return () => parts.map((part) => part());
    }
    if (each !== null && typeof each === "object" && "ref" in each) {
      return byID(each.ref);
    }
    const made = makeValue(synced, each, pkg);
    return () => made;
  };
  if (spec.kind === "addRoots") {
    const vs = prepare(spec.values);
    return () => new AddRoots(synced, vs() as EObject[]);
  }
  const found = byID(spec.target);
  const owner = (): EObject => {
    const object = found();
    if (object === null) {
      throw new Error(`the object at ${spec.target} is gone`);
    }
    return object;
  };
  const f = (): EStructuralFeature => feature(owner(), spec.feature);
  switch (spec.kind) {
    case "set": {
      const v = prepare(spec.value);
      return () => new SetCommand(null, owner(), f(), v());
    }
    case "add": {
      const vs = prepare(spec.values);
      return () => new AddCommand(null, owner(), f(), vs() as unknown[], spec.index);
    }
    case "remove": {
      const vs = prepare(spec.values);
      return () => new RemoveCommand(null, owner(), f(), vs() as unknown[]);
    }
    case "move": {
      const v = prepare(spec.value);
      return () => new MoveCommand(null, owner(), f(), v(), spec.index);
    }
  }
}

/** A value as the scenarios state it: objects by path, lists as arrays. */
function observed(synced: SyncedResource, object: string, name: string): JsonValue {
  const owner = target(synced, object);
  const raw = owner.eGet(feature(owner, name));
  const one = (each: unknown): JsonValue =>
    each !== null && typeof each === "object" && "eClass" in (each as object) ? { ref: pathOf(synced, each as EObject) } : (each as JsonValue);
  return raw !== null && typeof raw === "object" && "toArray" in (raw as object) ? (raw as EList<unknown>).toArray().map(one) : one(raw);
}

/** An object's containment path in its resource, as `//@shelves.0/@books.1`; `/1` for the second root. */
function pathOf(synced: SyncedResource, object: EObject): string {
  const segments: string[] = [];
  let current = object;
  for (let container = current.eContainer(); container !== null; container = current.eContainer()) {
    const f = current.eContainingFeature() as EStructuralFeature;
    segments.unshift(f.many ? `@${f.name as string}.${(container.eGet(f) as EList<EObject>).indexOf(current)}` : `@${f.name as string}`);
    current = container;
  }
  const root = synced.resource.contents.indexOf(current);
  return `/${root === 0 ? "" : String(root)}${segments.length === 0 ? "" : `/${segments.join("/")}`}`;
}

describe.skipIf(!serverAvailable)("conformance: end-to-end against the Java reference server", () => {
  let server: RunningServer | null = null;
  beforeAll(async () => {
    // The scenarios' metamodels, and the Shelf lineage with its migrators for upgrades (ADR 0036).
    // Changes that add a validation error are rejected (ADR 0040).
    server = await startServer(METAMODELS.map(conformanceEcore), ["--validate", "--evolution", "dev.sapwood.server.ShelfEvolution", SHELF_MODELS]);
    serverOutput = (server as RunningServer).threadDump;
  });
  afterAll(() => {
    server?.stop();
  });

  scenarios.forEach((scenario, n) => {
    it(scenario.id, async () => {
      const port = (server as RunningServer).port;
      const uri = `e2e-${n}.json`;
      // A scenario on the Shelf lineage starts at a version of it; any other, at its metamodel.
      if (scenario.nsURI === undefined && !METAMODELS.includes(scenario.metamodel)) {
        throw new Error(`${scenario.id}: the server does not know ${scenario.metamodel}`);
      }
      const start = scenario.nsURI === undefined ? conformanceMetamodel(scenario.metamodel) : shelfVersion(scenario.nsURI);
      const base = start;
      const specs = scenario.clients.map((each) => (typeof each === "string" ? { name: each } : each));
      const everything = [...new Set(specs.flatMap((each) => each.knows ?? []))];

      /** Opens the resource on a client of its own; the promise settles as the open does. */
      const connect = async (knows: readonly string[], nsURI: string | undefined, hash?: string, cache?: MemorySyncCache) => {
        const transport = new HeldTransport(await openSocket(port));
        const client = new SyncClient(transport, resourceSetFor(base, knows), cache === undefined ? {} : { cache });
        const opening = client.open(uri, { ...(nsURI === undefined ? {} : { nsURI }), ...(hash === undefined ? {} : { hash }) });
        // An open that names a metamodel waits for its hash before it goes.
        await transport.until(() => transport.outbox.length > 0, "the open");
        transport.flush();
        await transport.until(() => transport.inbox.length > 0, "the answer to the open");
        transport.deliver();
        return { transport, client, opening };
      };

      // The resource starts with the scenario's objects, made by a client of its own.
      const setup = await connect(everything, scenario.nsURI);
      const seeded = await setup.opening;
      seeded.execute(() => new AddRoots(seeded, scenario.initial.map((spec) => makeValue(seeded, spec, start) as EObject)));
      setup.transport.flush();
      await setup.transport.until(() => setup.transport.inbox.some((m) => m.type === "ack"), "the initial objects");
      setup.transport.deliver();
      setup.client.close();

      const clients = new Map<string, Client>();
      const join = async (name: string, knows: readonly string[], nsURI: string | undefined, hash?: string): Promise<void> => {
        // Every client keeps a local cache, so every scenario also runs with cache writes.
        const cache = new MemorySyncCache();
        const { transport, client, opening } = await connect(knows, nsURI, hash, cache);
        const synced = await opening;
        const dropped: DroppedCommand[] = [];
        synced.onDropped((each) => dropped.push(each));
        clients.set(name, { name, transport, client, synced, dropped, cache, knows, nsURI });
      };
      for (const spec of specs) {
        await join(spec.name, spec.knows ?? [], scenario.nsURI);
      }
      const client = (name: string): Client => {
        const found = clients.get(name);
        if (found === undefined) {
          throw new Error(`no client ${name}`);
        }
        return found;
      };

      const check = (expectations: Expectation[], only?: string): void => {
        for (const each of only === undefined ? [...clients.values()] : [client(only)]) {
          for (const e of expectations) {
            expect(observed(each.synced, e.object, e.feature), `${each.name}: ${e.object} ${e.feature}`).toEqual(e.value);
          }
        }
      };

      for (const [i, step] of scenario.steps.entries()) {
        const at = `step ${i}: ${JSON.stringify(step)}`;
        if ("execute" in step) {
          const c = client(step.client);
          expect(c.synced.execute(command(c.synced, step.execute, packageOf(c.synced, start))), at).toBe(step.canExecute ?? true);
        } else if ("upgrade" in step) {
          const c = client(step.client);
          const upgrading = c.client.upgrade(uri, step.upgrade);
          await c.transport.until(() => c.transport.outbox.length > 0, `${c.name}'s upgrade`);
          c.transport.flush();
          await c.transport.until(() => c.transport.inbox.some((m) => m.type === "upgraded" || m.type === "error"), `${c.name}'s upgrade answer`);
          c.transport.deliver();
          const { report } = await upgrading;
          if (step.steps !== undefined) {
            expect(report.steps.length, at).toBe(step.steps);
          }
          if (step.problems !== undefined) {
            expect(report.problems.length, at).toBe(step.problems);
          }
        } else if ("reopen" in step) {
          // After upgrade-required, the client opens the resource again by itself.
          const c = client(step.client);
          await c.transport.until(() => c.transport.outbox.some((text) => (JSON.parse(text) as { type: string }).type === "open"), `${c.name}'s open`);
          c.transport.flush();
          await c.transport.until(() => c.transport.inbox.some((m) => m.type === "snapshot" || m.type === "error"), `${c.name}'s snapshot`);
          c.transport.deliver();
        } else if ("open" in step) {
          const joining = join(step.open, step.knows ?? [], step.nsURI ?? scenario.nsURI, step.hash);
          if (step.error === undefined) {
            await joining;
          } else {
            await expect(joining, at).rejects.toThrow(step.error);
          }
        } else if ("disconnect" in step) {
          // The connection is lost. With flush, what the client sent so far reaches the server
          // first, and the server answers it, but the answers are lost with the connection.
          const c = client(step.client);
          if (step.flush === true) {
            const transactions = c.transport.flush();
            await c.transport.until(
              () => c.transport.inbox.filter((m) => (m.type === "ack" || m.type === "reject") && transactions.includes(m.transaction as string)).length >= transactions.length,
              `${c.name}'s answers before the connection is lost`,
            );
          }
          c.transport.outbox.splice(0);
          c.transport.inbox.splice(0);
          c.client.disconnect();
          expect(c.client.connected, at).toBe(false);
        } else if ("reconnect" in step) {
          // A new connection: the client opens the resource again and hears the server's answer.
          const c = client(step.client);
          const transport = new HeldTransport(await openSocket(port));
          c.transport = transport;
          c.client.reconnect(transport);
          await transport.until(() => transport.outbox.length > 0, `${c.name}'s open`);
          const opens = transport.outbox.length;
          transport.flush();
          await transport.until(() => transport.inbox.filter((m) => m.type === "delta" || m.type === "snapshot" || m.type === "error").length >= opens, `${c.name}'s answer to the open`);
          if (step.answer !== undefined) {
            expect(transport.inbox[0]?.type, at).toBe(step.answer);
          }
          transport.deliver();
        } else if ("reload" in step) {
          // The page is closed and opened again without a network: the new client starts from
          // the cache, with the pending commands, and works offline until a reconnect.
          const c = client(step.client);
          await c.client.flush();
          c.transport.outbox.splice(0);
          c.transport.inbox.splice(0);
          c.transport.close();
          c.client = new SyncClient(null, resourceSetFor(base, c.knows), { cache: c.cache });
          c.synced = await c.client.open(uri, c.nsURI === undefined ? {} : { nsURI: c.nsURI });
          c.synced.onDropped((each) => c.dropped.push(each));
          expect(c.client.connected, at).toBe(false);
        } else if ("nsURI" in step) {
          for (const each of step.client === undefined ? [...clients.values()] : [client(step.client)]) {
            expect(packageOf(each.synced, start).nsURI, `${at}: ${each.name}`).toBe(step.nsURI);
          }
        } else if ("send" in step) {
          const c = client(step.client);
          const transactions = c.transport.flush();
          const answered = (): Record<string, unknown>[] =>
            c.transport.inbox.filter((m) => (m.type === "ack" || m.type === "reject") && transactions.includes(m.transaction as string));
          await c.transport.until(() => answered().length >= transactions.length, `${c.name}'s answers`);
          expect(answered().map((m) => m.type), at).toEqual(step.replies);
        } else if ("receive" in step) {
          const c = client(step.client);
          await c.transport.until(() => c.transport.inbox.length >= step.receive.length, `${c.name}'s messages`);
          // A message for a later step may already be here too: it stays held for that step.
          expect(c.transport.inbox.slice(0, step.receive.length).map((m) => m.type), at).toEqual(step.receive);
          c.transport.deliver(step.receive.length);
        } else if ("settle" in step) {
          await settle([...clients.values()]);
        } else if ("expect" in step) {
          check(step.expect, step.client);
        } else if ("dropped" in step) {
          expect(client(step.client).dropped.map((each) => each.reason), at).toEqual(step.dropped);
        } else if ("pending" in step) {
          expect(client(step.client).synced.pendingCount, at).toBe(step.pending);
        }
      }

      // Every client, and one that opens the resource now, ends with the server's document.
      const all = [...clients.values()];
      await settle(all);
      const freshly = await connect(everything, undefined);
      const fresh = freshly.client;
      const latest = await freshly.opening;
      for (const each of all) {
        expect(each.synced.document(), `${each.name} matches the server`).toEqual(latest.document());
        expect(each.synced.version, `${each.name}'s version`).toBe(latest.version);
      }
      if (scenario.final !== undefined) {
        check(scenario.final);
      }
      fresh.close();
      all.forEach((each) => each.transport.close());
    });
  });
});

/** Lets every message through until no client has anything pending or held. */
async function settle(clients: Client[]): Promise<void> {
  for (let i = 0; i < 400; i++) {
    for (const each of clients) {
      each.transport.flush();
      each.transport.deliver();
    }
    const quiet = clients.every((each) => each.synced.pendingCount === 0 && each.transport.outbox.length === 0 && each.transport.inbox.length === 0);
    const versions = new Set(clients.map((each) => each.synced.version));
    if (quiet && versions.size === 1) {
      // Wait a little for anything still on its way, then look again.
      await new Promise((resolve) => setTimeout(resolve, 30));
      if (clients.every((each) => each.transport.inbox.length === 0)) {
        return;
      }
    }
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error(`the clients did not settle: ${clients.map((each) => `${each.name} ${each.synced.version}/${each.synced.pendingCount}`).join(", ")}`);
}
