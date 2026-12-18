import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { globalRegistry, PackageRegistry, parseEmfJson, type EPackage, type JsonValue } from "../../src/index.js";
import {
  ScenarioRunner,
  sortedNotifications,
  type Scenario,
  type StepExtensions,
  type StepTrace,
  type Trace,
} from "./runner.js";
import { loadTree, type TreeNode } from "./tree.js";

const ROOT = fileURLToPath(new URL("../../../../conformance/", import.meta.url));

interface Deviation {
  readonly id: string;
  readonly scenario: string;
  readonly steps?: Record<string, StepTrace>;
  readonly final?: Record<string, unknown>;
  readonly resources?: Record<string, unknown>;
}

const readJson = <T>(path: string): T => JSON.parse(readFileSync(path, "utf8")) as T;

function files(dir: string): string[] {
  return readdirSync(dir)
    .flatMap((name) => {
      const path = join(dir, name);
      return statSync(path).isDirectory() ? files(path) : path.endsWith(".json") ? [path] : [];
    })
    .sort();
}

const deviations = readJson<Deviation[]>(join(ROOT, "deviations.json"));

/**
 * The live oracle's address, such as `http://localhost:8081`: a reference server's HTTP port,
 * started with `--conformance`. When it is set, every trace comes from Java EMF as its test runs,
 * instead of from the recorded file, so a new scenario runs without a recording step.
 */
const ORACLE = process.env.SAPWOOD_ORACLE ?? "";
/** How long a test may take with the live oracle, which loads large documents on Java EMF as it runs. */
const ORACLE_TIMEOUT = 60_000;

/** Java EMF's trace of a scenario: from the live oracle when one is set, otherwise as recorded. */
async function javaTrace(scenario: Scenario): Promise<Trace> {
  if (ORACLE !== "") {
    const response = await fetch(new URL("oracle", ORACLE.endsWith("/") ? ORACLE : `${ORACLE}/`), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(scenario),
    });
    const reply = (await response.json()) as { type: string; trace?: Trace; message?: string };
    if (reply.type !== "trace" || reply.trace === undefined) {
      throw new Error(`the live oracle could not run ${scenario.id}: ${reply.message ?? response.statusText}`);
    }
    return reply.trace;
  }
  const path = join(ROOT, "traces", `${scenario.id}.json`);
  if (!existsSync(path)) {
    throw new Error(
      `${scenario.id} has no recorded trace: record it on Java EMF, or set SAPWOOD_ORACLE to a reference server started with --conformance`,
    );
  }
  return readJson<Trace>(path);
}

/** The expected trace: Java EMF's, with accepted deviations applied. */
async function expected(scenario: Scenario): Promise<Trace> {
  const trace = await javaTrace(scenario);
  for (const deviation of deviations.filter((d) => d.scenario === scenario.id)) {
    for (const [index, step] of Object.entries(deviation.steps ?? {})) {
      trace.steps[Number(index)] = step;
    }
    if (deviation.final !== undefined) {
      trace.final = deviation.final;
    }
    if (deviation.resources !== undefined) {
      trace.resources = deviation.resources;
    }
  }
  return trace;
}

/** The packages nested in a package, at any depth, that have a namespace. */
export function nestedPackages(pkg: EPackage): EPackage[] {
  return [...pkg.eSubpackages].flatMap((each) => [...(each.nsURI !== null ? [each] : []), ...nestedPackages(each)]);
}

/**
 * A fixture read as emfjson text, not with JSON.parse: a number keeps every digit, so an
 * EBigDecimal in a fixture is read as emfjson-jackson reads it.
 */
const readFixture = (path: string): JsonValue => parseEmfJson(readFileSync(join(ROOT, path), "utf8"));

const metamodels = new Map<string, EPackage>();
const registry = new PackageRegistry(globalRegistry);

/** The metamodel files, by the namespace URI of their package. */
let metamodelFiles: Map<string, string> | null = null;

function metamodelFile(nsURI: string): string | undefined {
  if (metamodelFiles === null) {
    metamodelFiles = new Map();
    for (const file of files(join(ROOT, "metamodels"))) {
      const nsURIOf = readJson<{ nsURI?: string }>(file).nsURI;
      if (nsURIOf !== undefined) {
        metamodelFiles.set(nsURIOf, relative(ROOT, file).replace(/\.json$/, ".ecore"));
      }
    }
  }
  return metamodelFiles.get(nsURI);
}

/** The namespace URIs a metamodel's dump refers to, in other files. */
function referencedNamespaces(node: unknown, into = new Set<string>()): Set<string> {
  if (Array.isArray(node)) {
    node.forEach((each) => referencedNamespaces(each, into));
  } else if (typeof node === "object" && node !== null) {
    for (const [key, value] of Object.entries(node)) {
      if (key === "$ref" && typeof value === "string" && value.includes("#")) {
        into.add(value.slice(0, value.indexOf("#")));
      } else {
        referencedNamespaces(value, into);
      }
    }
  }
  return into;
}

/** The metamodels read so far, with the ones they refer to. */
export function loadedMetamodels(): EPackage[] {
  return [...metamodels.values()];
}

/** The scenario files, for tests that read every scenario. */
export function scenarioFiles(): string[] {
  return files(join(ROOT, "scenarios"));
}

export function metamodel(path: string): EPackage {
  let pkg = metamodels.get(path);
  if (pkg === undefined) {
    const tree = readJson<TreeNode>(join(ROOT, path.replace(/\.ecore$/, ".json")));
    // A metamodel that refers to another metamodel's file, as Cambium's Library refers to its
    // Person, has that one loaded and registered first, as the recorder does.
    for (const nsURI of referencedNamespaces(tree)) {
      const other = metamodelFile(nsURI);
      if (registry.getEPackage(nsURI) === null && other !== undefined && other !== path) {
        metamodel(other);
      }
    }
    pkg = loadTree(tree, registry);
    registry.register(pkg);
    // A registry holds one package for each namespace; nested ones are registered like any other.
    for (const nested of nestedPackages(pkg)) {
      registry.register(nested);
    }
    metamodels.set(path, pkg);
  }
  return pkg;
}

/** Options for {@link defineConformanceTests}. */
export interface ConformanceOptions {
  /**
   * Packages to run scenarios against in place of the metamodel files they name, by path, such
   * as `metamodels/library.ecore`. Only scenarios on one of these metamodels are defined.
   */
  readonly metamodels?: Readonly<Record<string, EPackage>>;
  /** Added to every test's name, to tell runs against given packages apart. */
  readonly label?: string;
}

/** A package given in place of a metamodel file, registered once like one read from a file. */
function givenPackage(pkg: EPackage): EPackage {
  if (registry.getEPackage(pkg.nsURI as string) !== pkg) {
    registry.register(pkg);
    for (const nested of nestedPackages(pkg)) {
      registry.register(nested);
    }
  }
  return pkg;
}

/**
 * Defines one test for every scenario that needs the given add-on package, or none for the core's
 * own. An add-on package calls this from its own tests with the steps it brings.
 */
export function defineConformanceTests(requires: string | null = null, extensions: StepExtensions = {}, options: ConformanceOptions = {}): void {
  const given = options.metamodels;
  const byFamily = new Map<string, Scenario[]>();
  for (const path of files(join(ROOT, "scenarios"))) {
    const scenario = readJson<Scenario>(path);
    if ((scenario.requires ?? null) !== requires) {
      continue;
    }
    if (given !== undefined && (scenario.metamodel === undefined || given[scenario.metamodel] === undefined)) {
      continue;
    }
    // A scenario whose nested packages are left unregistered does not apply to a given package:
    // generated code registers every package it holds, as it is loaded.
    if (given !== undefined && scenario.nestedPackages === false) {
      continue;
    }
    const family = relative(join(ROOT, "scenarios"), path).split("/")[0] as string;
    byFamily.set(family, [...(byFamily.get(family) ?? []), scenario]);
  }

  for (const [family, scenarios] of byFamily) {
    describe(`conformance: ${family}${options.label === undefined ? "" : ` (${options.label})`}`, () => {
      for (const scenario of scenarios) {
        it(scenario.id, async () => {
          const pkg = scenario.metamodel === undefined ? null : given !== undefined ? givenPackage(given[scenario.metamodel] as EPackage) : metamodel(scenario.metamodel);
          const known = pkg === null ? [] : [pkg, ...(scenario.nestedPackages === false ? [] : nestedPackages(pkg))];
          const actual = await new ScenarioRunner(registry, pkg, readFixture, extensions, known).run(scenario);
          const want = await expected(scenario);
          scenario.steps.forEach((step, i) => {
            const wanted = want.steps[i] as StepTrace;
            const sorted = step.unordered === true ? { ...wanted, notifications: sortedNotifications(wanted.notifications) } : wanted;
            expect(actual.steps[i], `step ${i}: ${JSON.stringify(step)}`).toEqual(sorted);
          });
          expect(actual.final, "final state").toEqual(want.final);
          expect(actual.resources, "resources").toEqual(want.resources);
        }, ORACLE === "" ? undefined : ORACLE_TIMEOUT);
      }
    });
  }
}
