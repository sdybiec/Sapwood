import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { generate, generateFromEcore, readEcoreFile } from "../src/index.js";

// The generated code for a conformance metamodel is checked in, under `test/generated`, so that
// the type checker sees it and the conformance tests run against it. Run the tests with
// SAPWOOD_REGENERATE=1 to write it again; otherwise this test fails when it is out of date.
const at = (path: string): string => fileURLToPath(new URL(path, import.meta.url));
const FIXTURES = [{ ecore: at("../../../conformance/metamodels/library.ecore"), out: at("./generated/library") }];

describe("the checked-in generated code", () => {
  for (const fixture of FIXTURES) {
    it(`is what the generator writes for ${fixture.ecore.split("/").pop() as string}`, async () => {
      if (process.env["SAPWOOD_REGENERATE"] === "1") {
        await generateFromEcore(fixture.ecore, fixture.out);
      }
      const files = generate(await readEcoreFile(fixture.ecore));
      expect((await readdir(fixture.out)).sort()).toEqual(files.map((f) => f.path).sort());
      for (const file of files) {
        expect(await readFile(join(fixture.out, file.path), "utf8"), file.path).toBe(file.contents);
      }
    });
  }
});
