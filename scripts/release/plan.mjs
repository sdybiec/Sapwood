// The first step of a release workflow: whether this run releases, and which version.
// node scripts/release/plan.mjs typescript|java   (reads GITHUB_REF_TYPE, GITHUB_REF_NAME and
// GITHUB_SHA, and writes release, version and tag to GITHUB_OUTPUT)
import { appendFileSync } from "node:fs";
import { plan, productNamed } from "./release.mjs";

const product = productNamed(process.argv[2]);
const { GITHUB_REF_TYPE: refType, GITHUB_REF_NAME: refName, GITHUB_SHA: sha, GITHUB_OUTPUT: output } = process.env;
const { release, version, tag, reason } = plan(product, { refType, refName, sha });
console.log(`${product.name} ${version}: ${release ? "releasing" : "nothing to release"} (${reason}).`);
if (output) appendFileSync(output, `release=${release}\nversion=${version}\ntag=${tag}\n`);
