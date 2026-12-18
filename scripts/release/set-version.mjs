// Sets one version on every package and the matching range (^version) on every dependency
// between them: node scripts/release/set-version.mjs 0.2.0
import { writeFileSync } from "node:fs";
import { manifestPath, publishOrder, readManifest, scope } from "./packages.mjs";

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
console.log("Now run npm install to update package-lock.json.");
