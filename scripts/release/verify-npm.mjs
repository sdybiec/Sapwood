// Checks a published version as a user gets it: installs every package from npm into an empty
// project, verifies the registry signatures and provenance, and imports each one.
// node scripts/release/verify-npm.mjs X.Y.Z
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { publishOrder, scope } from "./packages.mjs";
import { sleep } from "./registry.mjs";

const version = process.argv[2];
if (version === undefined) throw new Error("usage: node scripts/release/verify-npm.mjs X.Y.Z");

const project = mkdtempSync(join(tmpdir(), "sapwood-verify-"));
const run = (command, args) => execFileSync(command, args, { cwd: project, stdio: "inherit" });
const names = publishOrder.map((folder) => `${scope}/${folder}`);
writeFileSync(join(project, "package.json"), JSON.stringify({ name: "verify", private: true, type: "module" }));

// The registry can take a few minutes to list a new version. The index npm install reads can lag the
// version's own page, so the install itself is what is retried, and only while a version is missing.
const install = ["install", "--no-fund", "--no-audit", "--prefer-online", ...names.map((name) => `${name}@${version}`)];
const deadline = Date.now() + 15 * 60_000;
for (;;) {
  const { status, stdout, stderr, error } = spawnSync("npm", install, { cwd: project, encoding: "utf8" });
  if (error) throw error;
  if (status === 0) {
    console.log(stdout);
    break;
  }
  if (!/\b(ETARGET|E404)\b/.test(stderr) || Date.now() > deadline) throw new Error(`npm install failed:\n${stderr}`);
  console.log(`Not all of ${version} is listed on npm yet; trying again.`);
  await sleep(20_000);
}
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
