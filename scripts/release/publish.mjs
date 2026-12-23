// Publishes the @emf-sapwood packages to npm, each after the packages it depends on. A version
// already on npm is skipped, so a run that stopped partway is finished by running it again.
// Run after npm run build.
//   node scripts/release/publish.mjs             publish (the npm workflow only)
//   node scripts/release/publish.mjs --dry-run   show what npm would publish
//   node scripts/release/publish.mjs --preflight fail if a package can't be published yet
import { execFileSync } from "node:child_process";
import { publishOrder, readManifest, root, scope } from "./packages.mjs";
import { onNpm } from "./registry.mjs";

const mode = process.argv[2] ?? "--publish";
if (!["--publish", "--dry-run", "--preflight"].includes(mode)) throw new Error(`unknown option ${mode}`);
const { version } = readManifest(publishOrder[0]);

if (mode === "--preflight") {
  // npm accepts a trusted publisher only for a package that exists, so a new one needs a token.
  const added = [];
  for (const folder of publishOrder) if (!(await onNpm(folder))) added.push(`${scope}/${folder}`);
  if (added.length > 0 && !process.env.NPM_TOKEN) {
    console.error(`::error::New on npm: ${added.join(", ")}. A first publish needs the NPM_TOKEN secret; see RELEASING.md.`);
    process.exit(1);
  }
  console.log(added.length > 0 ? `New on npm: ${added.join(", ")}.` : "Every package is already on npm.");
} else {
  const args = ["publish"];
  // npm refuses a prerelease as latest unless told which tag it gets.
  if (version.includes("-")) args.push("--tag", "next");
  if (mode === "--dry-run") args.push("--dry-run");
  for (const folder of publishOrder) {
    const name = `${scope}/${folder}@${version}`;
    if (await onNpm(folder, version)) {
      console.log(`${name} is already on npm; skipping.`);
      continue;
    }
    console.log(`Publishing ${name}${mode === "--dry-run" ? " (dry run)" : ""}.`);
    execFileSync("npm", args, { cwd: `${root}packages/${folder}`, stdio: "inherit" });
  }
}
