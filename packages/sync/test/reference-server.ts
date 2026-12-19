import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { checkMessage, messageViolation } from "./protocol-schema.js";
import { LIBRARY_ECORE } from "./support.js";

/*
 * Starts the Java reference server for end-to-end tests. It needs Java and a build of the server
 * (`mvn install -DskipTests` in java/); without them the tests are skipped, unless
 * SAPWOOD_REQUIRE_SERVER is set, as CI sets it, and then they fail.
 */
const SERVER = fileURLToPath(new URL("../../../java/sapwood-reference-server/target/", import.meta.url));
// The server's test classes hold the Shelf lineage that upgrade tests load with --evolution.
const classpath = existsSync(`${SERVER}classpath.txt`)
  ? `${SERVER}classes:${SERVER}test-classes:${readFileSync(`${SERVER}classpath.txt`, "utf8").trim()}`
  : null;
const java = spawnSync("java", ["-version"]).status === 0;

/** Whether the reference server can be started here. */
export const serverAvailable = classpath !== null && java;

if (!serverAvailable && process.env.SAPWOOD_REQUIRE_SERVER !== undefined) {
  // CI sets this, so the end-to-end tests cannot be skipped there without anyone noticing.
  throw new Error("SAPWOOD_REQUIRE_SERVER is set, but the reference server is not built or java is not on the path");
}

/** A running reference server. */
export interface RunningServer {
  readonly port: number;
  /** What the server has written to its output and error streams so far, for failure messages. */
  output(): string;
  /** Asks the server's JVM for a dump of its threads, and returns its output once the dump is in. */
  threadDump(): Promise<string>;
  stop(): void;
}

/** Starts a reference server that knows the given metamodels, on a free port, with any further arguments. */
export async function startServer(metamodels: readonly string[] = [LIBRARY_ECORE], args: readonly string[] = []): Promise<RunningServer> {
  const child: ChildProcess = spawn("java", ["-cp", classpath as string, "dev.sapwood.server.ReferenceServer", "--port", "0", ...args, ...metamodels], {
    stdio: ["ignore", "pipe", "pipe"],
  });
  const port = await new Promise<number>((resolve, reject) => {
    let output = "";
    child.stdout?.on("data", (chunk: Buffer) => {
      output += chunk.toString();
      const found = /listening on port (\d+)/.exec(output);
      if (found !== null) {
        resolve(Number(found[1]));
      }
    });
    child.stderr?.on("data", (chunk: Buffer) => {
      output += chunk.toString();
    });
    child.on("exit", (code) => reject(new Error(`the server stopped (${String(code)}): ${output}`)));
  });
  let log = "";
  child.stdout?.on("data", (chunk: Buffer) => {
    log += chunk.toString();
  });
  child.stderr?.on("data", (chunk: Buffer) => {
    log += chunk.toString();
  });
  const threadDump = async (): Promise<string> => {
    const before = log.length;
    // A JVM writes a dump of every thread to its output on SIGQUIT, and keeps running.
    child.kill("SIGQUIT");
    for (let i = 0; i < 50 && !log.slice(before).includes("JNI global refs"); i++) {
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    return log;
  };
  return { port, output: () => log, threadDump, stop: () => child.kill() };
}

/**
 * What the server sent over sockets from {@link openSocket} that breaks the protocol's schema.
 * Tests that talk to the server check it is empty after each test; what a test sends is checked as
 * it is sent.
 */
export const serverViolations: string[] = [];

/** Opens a WebSocket to the server, checking every message both ways against the protocol's schema. */
export async function openSocket(port: number): Promise<WebSocket> {
  const socket = new WebSocket(`ws://localhost:${port}/`);
  const send = socket.send.bind(socket);
  socket.send = (data) => {
    checkMessage(String(data));
    send(data);
  };
  socket.addEventListener("message", (event) => {
    const violation = messageViolation(JSON.parse(String(event.data)));
    if (violation !== null) {
      serverViolations.push(violation);
    }
  });
  await new Promise<void>((resolve, reject) => {
    socket.addEventListener("open", () => resolve());
    socket.addEventListener("error", () => reject(new Error("cannot connect to the server")));
  });
  return socket;
}
