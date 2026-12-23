// Sets one version on every package and the matching range (^version) on every dependency
// between them, and turns CHANGELOG.md's Unreleased section into the version's, dated today:
// node scripts/release/set-version.mjs 0.2.0
import { readFileSync, writeFileSync } from "node:fs";
import { manifestPath, publishOrder, readManifest, root, scope } from "./packages.mjs";

const version = process.argv[2];
if (!/^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/.test(version ?? "")) {
  console.error("usage: node scripts/release/set-version.mjs X.Y.Z");
  process.exit(2);
}
for (const folder of publishOrder) {
  const manifest = readManifest(folder);
  manifest.version = version;
  for (const field of ["dependencies", "peerDependencies", "devDependencies"]) {
    for (const name of Object.keys(manifest[field] ?? {})) {
      if (name.startsWith(`${scope}/`)) {
        manifest[field][name] = `^${version}`;
      }
    }
  }
  writeFileSync(manifestPath(folder), `${JSON.stringify(manifest, null, 2)}\n`);
  console.log(`${manifest.name} ${version}`);
}
const changelog = `${root}CHANGELOG.md`;
const text = readFileSync(changelog, "utf8");
if (!text.includes(`\n## ${version} (`)) {
  const today = new Date().toISOString().slice(0, 10);
  writeFileSync(changelog, text.replace("\n## Unreleased\n", `\n## Unreleased\n\n## ${version} (${today})\n`));
  console.log(`CHANGELOG.md: ${version} (${today})`);
}
console.log("Now run npm install to update package-lock.json.");
