// Run on every pull request: if merging would release a version, checks what the release needs
// before the merge, since merging is what publishes it (ADR 0071). Run after npm run build.
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { isReleaseVersion, products, releaseNotes, taggedCommit } from "./release.mjs";

for (const [key, product] of Object.entries(products)) {
  const version = product.version();
  if (!isReleaseVersion(product, version)) {
    console.log(`${product.name} ${version}: not a release version, so merging releases nothing.`);
    continue;
  }
  if (taggedCommit(`${product.tagPrefix}${version}`) !== undefined) {
    console.log(`${product.name} ${version}: already released, so merging releases nothing.`);
    continue;
  }
  console.log(`::notice::Merging this into main publishes ${product.name} ${version}, permanently.`);
  console.log(`\n${releaseNotes(product, version)}\n`);
  if (key === "typescript") {
    execFileSync("node", [fileURLToPath(new URL("publish.mjs", import.meta.url)), "--dry-run"], { stdio: "inherit" });
  }
}
