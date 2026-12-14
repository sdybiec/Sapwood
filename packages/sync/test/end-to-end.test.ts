import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { EList, EObject, EStructuralFeature, JsonValue } from "@sapwood/core";
import { AddCommand, MoveCommand, RecordingCommand, RemoveCommand, SetCommand, type Command } from "@sapwood/edit";
import { SyncClient, type DroppedCommand, type SyncedResource, type Transport } from "../src/index.js";
import { openSocket, serverAvailable, startServer, type RunningServer } from "./reference-server.js";
import { librarySet, make } from "./support.js";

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
  | { kind: "move"; target: string; feature: string; value: Value; index: number };

interface Expectation {
  object: string;
  feature: string;
  value: JsonValue;
}

type Step =
  | { client: string; execute: CommandSpec; canExecute?: boolean }
  | { client: string; send: true; replies: ("ack" | "reject")[] }
  | { client: string; receive: ("remote" | "ack" | "reject")[] }
  | { settle: true }
  | { client?: string; expect: Expectation[] }
  | { client: string; dropped: string[] }
  | { client: string; pending: number };

interface Scenario {
  id: string;
  description: string;
  metamodel: string;
  initial: NewObject[];
  clients: string[];
  steps: Step[];
  final?: Expectation[];
}

const scenarios: Scenario[] = readdirSync(DIR)
  .filter((name) => name.endsWith(".json"))
  .sort()
  .map((name) => JSON.parse(readFileSync(join(DIR, name), "utf8")) as Scenario);

/** The reference server's output so far, quoted when a wait times out. */
let serverOutput = (): string => "";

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

  /** Hands the client what has arrived, in order. */
  deliver(): void {
    for (const message of this.inbox.splice(0)) {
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
    throw new Error(`timed out waiting for ${what}; held: ${JSON.stringify(this.inbox.map((m) => m.type))}; server output:\n${serverOutput()}`);
  }
}

interface Client {
  readonly name: string;
  readonly transport: HeldTransport;
  readonly synced: SyncedResource;
  readonly dropped: DroppedCommand[];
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
function value(synced: SyncedResource, spec: Value): unknown {
  if (Array.isArray(spec)) {
    return spec.map((each) => value(synced, each));
  }
  if (spec !== null && typeof spec === "object") {
    if ("ref" in spec) {
      return target(synced, spec.ref);
    }
    const object = make(spec.new);
    for (const [name, each] of Object.entries(spec.values ?? {})) {
      const made = value(synced, each);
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

/** The command to execute, as a function that builds it again for every re-execution. */
function command(synced: SyncedResource, spec: CommandSpec): () => Command {
  const owner = target(synced, spec.target);
  const f = feature(owner, spec.feature);
  switch (spec.kind) {
    case "set": {
      const v = value(synced, spec.value);
      return () => new SetCommand(null, owner, f, v);
    }
    case "add": {
      const vs = spec.values.map((each) => value(synced, each));
      return () => new AddCommand(null, owner, f, vs, spec.index);
    }
    case "remove": {
      const vs = spec.values.map((each) => value(synced, each));
      return () => new RemoveCommand(null, owner, f, vs);
    }
    case "move": {
      const v = value(synced, spec.value);
      return () => new MoveCommand(null, owner, f, v, spec.index);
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
    server = await startServer();
    serverOutput = (server as RunningServer).output;
  });
  afterAll(() => {
    server?.stop();
  });

  scenarios.forEach((scenario, n) => {
    it(scenario.id, async () => {
      const port = (server as RunningServer).port;
      const uri = `e2e-${n}.json`;
      // The resource starts with the scenario's objects, made by a client of its own.
      const setupHeld = new HeldTransport(await openSocket(port));
      const setup = new SyncClient(setupHeld, librarySet());
      const opening = setup.open(uri);
      setupHeld.flush();
      await setupHeld.until(() => setupHeld.inbox.length > 0, "the snapshot");
      setupHeld.deliver();
      const seeded = await opening;
      seeded.execute(() => new AddRoots(seeded, scenario.initial.map((spec) => value(seeded, spec) as EObject)));
      setupHeld.flush();
      await setupHeld.until(() => setupHeld.inbox.some((m) => m.type === "ack"), "the initial objects");
      setupHeld.deliver();
      setup.close();

      const clients = new Map<string, Client>();
      for (const name of scenario.clients) {
        const socket = await openSocket(port);
        const transport = new HeldTransport(socket);
        const client = new SyncClient(transport, librarySet());
        const opened = client.open(uri);
        transport.flush();
        await transport.until(() => transport.inbox.length > 0, `${name}'s snapshot`);
        transport.deliver();
        const synced = await opened;
        const dropped: DroppedCommand[] = [];
        synced.onDropped((each) => dropped.push(each));
        clients.set(name, { name, transport, synced, dropped });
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
          expect(c.synced.execute(command(c.synced, step.execute)), at).toBe(step.canExecute ?? true);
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
          expect(c.transport.inbox.map((m) => m.type), at).toEqual(step.receive);
          c.transport.deliver();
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
      const freshHeld = new HeldTransport(await openSocket(port));
      const fresh = new SyncClient(freshHeld, librarySet());
      const reopening = fresh.open(uri);
      freshHeld.flush();
      await freshHeld.until(() => freshHeld.inbox.length > 0, "the final snapshot");
      freshHeld.deliver();
      const latest = await reopening;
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
