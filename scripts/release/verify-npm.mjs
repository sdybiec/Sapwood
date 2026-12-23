// Checks a published version as a user gets it: installs every package from npm into an empty
// project, verifies the registry signatures and provenance, and imports each one.
// node scripts/release/verify-npm.mjs X.Y.Z
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { publishOrder, scope } from "./packages.mjs";
import { onNpm, sleep } from "./registry.mjs";

const version = process.argv[2];
if (version === undefined) throw new Error("usage: node scripts/release/verify-npm.mjs X.Y.Z");

// The registry can take a few minutes to show a new version.
const deadline = Date.now() + 15 * 60_000;
for (const folder of publishOrder) {
  while (!(await onNpm(folder, version))) {
    if (Date.now() > deadline) throw new Error(`${scope}/${folder}@${version} is not on npm`);
    await sleep(15_000);
  }
}

const project = mkdtempSync(join(tmpdir(), "sapwood-verify-"));
const run = (command, args) => execFileSync(command, args, { cwd: project, stdio: "inherit" });
const names = publishOrder.map((folder) => `${scope}/${folder}`);
writeFileSync(join(project, "package.json"), JSON.stringify({ name: "verify", private: true, type: "module" }));
run("npm", ["install", "--no-fund", "--no-audit", ...names.map((name) => `${name}@${version}`)]);
run("npm", ["audit", "signatures"]);
writeFileSync(
  join(project, "imports.js"),
  `for (const name of ${JSON.stringify(names)}) {
  const count = Object.keys(await import(name)).length;
  if (count === 0) throw new Error(name + " exports nothing");
  console.log(name + ": " + count + " exports");
}
`,
);
run("node", ["imports.js"]);
console.log(`\nAll ${names.length} packages at ${version} install, verify and import.`);
