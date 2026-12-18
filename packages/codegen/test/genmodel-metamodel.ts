import { readFile } from "node:fs/promises";
import { saveEmfJson, URI, type EPackage } from "@emf-sapwood/core";
import { readEcoreFile } from "../src/index.js";

/** The contents of `src/genmodel-metamodel.ts`: the conformance suite's GenModel.ecore as emfjson. */
export async function genModelMetamodelModule(ecorePath: string): Promise<string> {
  const pkg: EPackage = await readEcoreFile(ecorePath);
  const resource = pkg.eResource();
  if (resource === null) {
    throw new Error("GenModel.ecore was read into no resource");
  }
  resource.uri = URI.createURI(pkg.nsURI as string);
  const json = JSON.stringify(saveEmfJson(resource), null, 2);
  const source = (await readFile(ecorePath, "utf8")).length;
  return [
    "// Generated from conformance/metamodels/genmodel.ecore, the GenModel metamodel, by",
    "// test/genmodel.test.ts (run it with SAPWOOD_REGENERATE=1 to write it again). Do not edit.",
    "",
    'import type { JsonValue } from "@emf-sapwood/core";',
    "",
    `/** The GenModel metamodel as emfjson (read from a ${source}-character .ecore file). */`,
    `export const GENMODEL_METAMODEL: JsonValue = ${json};`,
    "",
  ].join("\n");
}
