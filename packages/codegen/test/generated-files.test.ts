import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { generate, generateFromEcore, generateFromEcoreFiles, generateModel, readEcoreFile, readEcoreFiles } from "../src/index.js";

// The generated code for a conformance metamodel is checked in, under `test/generated`, so that
// the type checker sees it and the conformance tests run against it. Run the tests with
// SAPWOOD_REGENERATE=1 to write it again; otherwise this test fails when it is out of date.
const at = (path: string): string => fileURLToPath(new URL(path, import.meta.url));
// A fixture of several files is a model whose root package comes first.
const FIXTURES: { ecore: string | string[]; out: string }[] = [
  { ecore: at("../../../conformance/metamodels/library.ecore"), out: at("./generated/library") },
  { ecore: at("../../../conformance/metamodels/shapes.ecore"), out: at("./generated/shapes") },
  { ecore: at("../../../conformance/metamodels/nested.ecore"), out: at("./generated/nested") },
  {
    ecore: [at("../../../conformance/metamodels/split/shop.ecore"), at("../../../conformance/metamodels/split/common.ecore")],
    out: at("./generated/split"),
  },
];

describe("the checked-in generated code", () => {
  for (const fixture of FIXTURES) {
    const paths = typeof fixture.ecore === "string" ? [fixture.ecore] : fixture.ecore;
    it(`is what the generator writes for ${paths.map((path) => path.split("/").pop() as string).join(" and ")}`, async () => {
      if (process.env["SAPWOOD_REGENERATE"] === "1") {
        await (typeof fixture.ecore === "string" ? generateFromEcore(fixture.ecore, fixture.out) : generateFromEcoreFiles(fixture.ecore, fixture.out));
      }
      const files = typeof fixture.ecore === "string" ? generate(await readEcoreFile(fixture.ecore)) : generateModel(await readEcoreFiles(fixture.ecore));
      const written = (await readdir(fixture.out, { recursive: true })).filter((path) => path.endsWith(".ts"));
      expect(written.sort()).toEqual(files.map((f) => f.path).sort());
      for (const file of files) {
        // Files of hand-written bodies only have to exist: the bodies in them are not generated.
        if (file.keep !== true) {
          expect(await readFile(join(fixture.out, file.path), "utf8"), file.path).toBe(file.contents);
        }
      }
    });
  }
});

describe("the generator", () => {
  const metamodel = (name: string): string => at(`../../../conformance/metamodels/${name}.ecore`);

  it("computes derived features through their hand-written bodies, and keeps them read-only", async () => {
    const files = generate(await readEcoreFile(metamodel("catalog")));
    const calc = files.find((f) => f.path === "Calc.ts")?.contents ?? "";
    expect(calc).toContain("case CatalogFeatures.CALC__TOTAL:\n        return CalcBody.getTotal(this);");
    expect(calc).toContain("readonly total: number;");
    expect(calc).not.toContain("set total(");
    const body = files.find((f) => f.path === "Calc.body.ts");
    expect(body?.keep).toBe(true);
    expect(body?.contents).toContain("export function getTotal(self: Calc): number {");
  });

  it("numbers enum constants whose names differ only in case", async () => {
    const tone = generate(await readEcoreFile(metamodel("types"))).find((f) => f.path === "Tone.ts")?.contents ?? "";
    expect(tone).toContain(`MID: TypesPackage.TONE.getEEnumLiteral("MID")`);
    expect(tone).toContain(`MID_2: TypesPackage.TONE.getEEnumLiteral("Mid")`);
  });

  it("writes a file of bodies only once", async () => {
    const { mkdtemp, writeFile, rm } = await import("node:fs/promises");
    const { tmpdir } = await import("node:os");
    const out = await mkdtemp(join(tmpdir(), "sapwood-codegen-"));
    try {
      await generateFromEcore(metamodel("shapes"), out);
      await writeFile(join(out, "Disc.body.ts"), "// mine\n");
      await generateFromEcore(metamodel("shapes"), out);
      expect(await readFile(join(out, "Disc.body.ts"), "utf8")).toBe("// mine\n");
    } finally {
      await rm(out, { recursive: true, force: true });
    }
  });
});
