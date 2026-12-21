// Writes the site's API reference: API Extractor's doc model for each package, from the built
// declaration files (run `npm run build` first), then API Documenter's Markdown into
// docs/site/reference/api. The reference shows the published types exactly, as the api/ reports do,
// with @internal members stripped. The output is generated, not committed. See docs/decisions/0069.
import { execFileSync } from "node:child_process";
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { Extractor, ExtractorConfig } from "@microsoft/api-extractor";
import { publishOrder as PACKAGES } from "../release/packages.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const model = join(tmpdir(), "sapwood-api-model");
const output = join(root, "docs", "site", "reference", "api");
rmSync(model, { recursive: true, force: true });
mkdirSync(model, { recursive: true });

for (const name of PACKAGES) {
  const folder = join(root, "packages", name);
  const config = ExtractorConfig.prepare({
    configObject: {
      projectFolder: folder,
      mainEntryPointFilePath: join(folder, "dist", "index.d.ts"),
      compiler: { tsconfigFilePath: join(folder, "tsconfig.json") },
      apiReport: { enabled: false },
      docModel: { enabled: true, apiJsonFilePath: join(model, `${name}.api.json`) },
      dtsRollup: { enabled: false },
      tsdocMetadata: { enabled: false },
      newlineKind: "lf",
      messages: {
        extractorMessageReporting: { default: { logLevel: "none" } },
        tsdocMessageReporting: { default: { logLevel: "none" } },
      },
    },
    configObjectFullPath: join(folder, "api-extractor.json"),
    packageJsonFullPath: join(folder, "package.json"),
  });
  const result = Extractor.invoke(config, { localBuild: true, showVerboseMessages: false, messageCallback: (m) => (m.handled = true) });
  if (!result.succeeded) {
    throw new Error(`API Extractor failed for ${name}`);
  }
}

rmSync(output, { recursive: true, force: true });
const documenter = join(root, "node_modules", ".bin", "api-documenter");
execFileSync(documenter, ["markdown", "--input-folder", model, "--output-folder", output], { stdio: "ignore" });

// API Documenter writes Markdown for any renderer; the site renders it with Vue, which reads
// "{{" as an interpolation, and its own front page is replaced by the site's reference/api.md.
for (const file of readdirSync(output)) {
  const path = join(output, file);
  const text = readFileSync(path, "utf8").replace(/\{\{/g, "&#123;&#123;");
  // API Documenter's page heading is a level-2 heading; it also names the browser tab.
  const heading = /^## (.+)$/m.exec(text)?.[1] ?? "API reference";
  const title = heading.replace(/\\/g, "").replace(/"/g, '\\"');
  writeFileSync(path, `---\ntitle: "${title}"\neditLink: false\n---\n\n${text}`);
}
// API Documenter's index has no package descriptions, since the packages have no package-level doc
// comment, so the site writes its own.
const summaries = {
  core: "Ecore, objects and lists, notifications, resources and URIs, emfjson, the package registry",
  xmi: "XMI reading and writing",
  change: "Change recording, change descriptions and the Sapwood Protocol's change format",
  storage: "URI handlers for http(s), the Origin Private File System, IndexedDB and local files",
  validation: "Validating a model against its metamodel's constraints",
  signals: "Change signals and snapshots for UIs",
  edit: "Commands, the command stack and the editing domain",
  jsonforms: "Schemas, data and commands for JSON Forms",
  modelhub: "A model service for EMF Cloud's Model Hub",
  codegen: "Typed classes from .ecore, .genmodel and evolution manifests",
  sync: "The Sapwood Protocol client",
  react: "React hooks that follow model objects",
};
const rows = PACKAGES.map((name) => `| [@emf-sapwood/${name}](./${name}) | ${summaries[name] ?? ""} |`);
writeFileSync(
  join(output, "index.md"),
  `---\ntitle: API reference\neditLink: false\n---\n\n# API reference\n\nEvery exported type and function of Sapwood for TypeScript, generated from the published type declarations. Members marked \`@internal\` are not published and not listed.\n\n| Package | Contents |\n|---|---|\n${rows.join("\n")}\n`,
);
console.log(`API reference: ${readdirSync(output).length} pages in docs/site/reference/api`);
