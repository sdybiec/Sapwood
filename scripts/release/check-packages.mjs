// Checks what each package would publish, without publishing: one version on every package,
// dependencies between them at ^version, the metadata npm needs, a built dist, and nothing in the
// tarball but dist, the README, the license and package.json. Run after npm run build.
// node scripts/release/check-packages.mjs [expected version]
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import { manifestPath, publishOrder, readManifest, root, scope } from "./packages.mjs";

const expected = process.argv[2];
const problems = [];
const folders = readdirSync(`${root}packages`).filter((folder) => existsSync(manifestPath(folder)));
const listed = new Set(publishOrder);
for (const folder of folders) {
  if (!listed.has(folder)) problems.push(`packages/${folder} is not in scripts/release/packages.mjs`);
}
const version = expected ?? readManifest(publishOrder[0]).version;
const position = new Map(publishOrder.map((folder, index) => [`${scope}/${folder}`, index]));

for (const [index, folder] of publishOrder.entries()) {
  const manifest = readManifest(folder);
  const where = `packages/${folder}`;
  if (manifest.name !== `${scope}/${folder}`) problems.push(`${where}: name is ${manifest.name}, not ${scope}/${folder}`);
  if (manifest.version !== version) problems.push(`${where}: version ${manifest.version}, not ${version}`);
  if (manifest.private) problems.push(`${where}: is private`);
  if (manifest.license !== "EPL-2.0") problems.push(`${where}: license is not EPL-2.0`);
  if (manifest.publishConfig?.access !== "public") problems.push(`${where}: publishConfig.access is not public`);
  if (manifest.repository?.directory !== where) problems.push(`${where}: repository.directory is not ${where}`);
  for (const [name, range] of Object.entries(manifest.dependencies ?? {})) {
    if (!name.startsWith(`${scope}/`)) {
      problems.push(`${where}: has a runtime dependency outside Sapwood, ${name}`);
      continue;
    }
    if (range !== `^${version}`) problems.push(`${where}: depends on ${name} ${range}, not ^${version}`);
    if (!((position.get(name) ?? Infinity) < index)) problems.push(`${where}: ${name} is not published before it`);
  }
  if (!existsSync(`${root}${where}/dist/index.js`)) {
    problems.push(`${where}: dist/index.js is missing; run npm run build first`);
    continue;
  }
  const [pack] = JSON.parse(
    execFileSync("npm", ["pack", "--dry-run", "--json", "--ignore-scripts"], { cwd: `${root}${where}`, encoding: "utf8" }),
  );
  const files = pack.files.map((file) => file.path);
  for (const file of files) {
    if (!/^(dist\/.+|README\.md|LICENSE|package\.json)$/.test(file)) problems.push(`${where}: would publish ${file}`);
  }
  for (const needed of ["README.md", "package.json", "dist/index.js", "dist/index.d.ts"]) {
    if (!files.includes(needed)) problems.push(`${where}: would not publish ${needed}`);
  }
  if (files.some((file) => file.startsWith("dist/") && /\.test\./.test(file))) problems.push(`${where}: would publish tests`);
  console.log(`${manifest.name}@${manifest.version}: ${files.length} files, ${(pack.unpackedSize / 1024).toFixed(0)} kB unpacked`);
}

if (problems.length > 0) {
  console.error(`\n${problems.length} problem(s):\n${problems.map((problem) => `- ${problem}`).join("\n")}`);
  process.exit(1);
}
console.log(`\nAll ${publishOrder.length} packages are ready to publish at ${version}.`);
