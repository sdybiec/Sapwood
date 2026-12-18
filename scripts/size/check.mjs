// Checks the size budget the specification sets: @emf-sapwood/core under 40 KB minified and
// gzipped (ADR 0062). Bundles each package's built output with esbuild, minified, as an app's
// bundler would, gzips it at the default level, and fails if the core is over its budget. The
// other packages are reported, without the Sapwood packages they import.
// Run `npm run build` first.
import { gzipSync } from "node:zlib";
import { build } from "esbuild";
import { publishOrder, readManifest, root, scope } from "../release/packages.mjs";

const BUDGETS = { core: 40 * 1024 };

let failed = false;
for (const folder of publishOrder) {
  const manifest = readManifest(folder);
  const result = await build({
    entryPoints: [`${root}packages/${folder}/dist/index.js`],
    bundle: true,
    minify: true,
    format: "esm",
    platform: "neutral",
    write: false,
    logLevel: "error",
    external: [`${scope}/*`, "node:*", ...Object.keys(manifest.peerDependencies ?? {})],
  });
  const code = result.outputFiles[0].contents;
  const gzipped = gzipSync(code).length;
  const budget = BUDGETS[folder];
  const over = budget !== undefined && gzipped > budget;
  failed ||= over;
  const kib = (bytes) => `${(bytes / 1024).toFixed(1)} KB`;
  const limit = budget === undefined ? "" : ` (budget ${kib(budget)}${over ? ", OVER" : ""})`;
  console.log(`${manifest.name}: ${kib(code.length)} minified, ${kib(gzipped)} gzipped${limit}`);
}
if (failed) {
  console.error("A package is over its size budget (ADR 0062).");
  process.exit(1);
}
