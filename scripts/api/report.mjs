// Writes each package's public API to api/<package>.api.md with API Extractor, from the built
// declaration files (run `npm run build` first). With --check it changes nothing and fails when a
// report differs from the API, so a pull request that changes the public API also changes its
// report, where review sees it. See docs/decisions/0058.
import { fileURLToPath } from "node:url";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { Extractor, ExtractorConfig } from "@microsoft/api-extractor";
import { publishOrder as PACKAGES } from "../release/packages.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const check = process.argv.includes("--check");
let failed = 0;

for (const name of PACKAGES) {
  const folder = join(root, "packages", name);
  const config = ExtractorConfig.prepare({
    configObject: {
      projectFolder: folder,
      mainEntryPointFilePath: join(folder, "dist", "index.d.ts"),
      compiler: { tsconfigFilePath: join(folder, "tsconfig.json") },
      apiReport: {
        enabled: true,
        reportFolder: join(root, "api"),
        reportTempFolder: join(tmpdir(), "sapwood-api"),
        reportFileName: `${name}.api.md`,
      },
      docModel: { enabled: false },
      dtsRollup: { enabled: false },
      tsdocMetadata: { enabled: false },
      newlineKind: "lf",
      messages: {
        extractorMessageReporting: {
          default: { logLevel: "warning" },
          "ae-missing-release-tag": { logLevel: "none" },
          "ae-undocumented": { logLevel: "none" },
          "ae-unresolved-link": { logLevel: "none" },
          "ae-forgotten-export": { logLevel: "warning", addToApiReportFile: true },
        },
        tsdocMessageReporting: { default: { logLevel: "none" } },
      },
    },
    configObjectFullPath: join(folder, "api-extractor.json"),
    packageJsonFullPath: join(folder, "package.json"),
  });
  const result = Extractor.invoke(config, { localBuild: !check, showVerboseMessages: false, messageCallback: (m) => {
    if (m.logLevel === "warning" || m.logLevel === "error") {
      m.handled = true;
      console.log(`  ${name}: ${m.text}${m.sourceFilePath ? ` (${m.sourceFilePath.replace(root + "/", "")})` : ""}`);
    } else {
      m.handled = true;
    }
  } });
  const changed = result.apiReportChanged;
  console.log(`${name}: ${changed ? (check ? "API report differs" : "API report updated") : "API report up to date"}`);
  if (check && (changed || result.errorCount > 0)) {
    failed++;
  }
}

if (failed > 0) {
  console.error(`${failed} API report(s) differ from the public API: run \`npm run build && node scripts/api/report.mjs\` and commit api/.`);
  process.exit(1);
}
