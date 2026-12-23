// What the release workflows, CI and people ask about a release: which version the sources state,
// whether it is already tagged, and its notes. Sapwood for TypeScript and Sapwood for Java are
// versioned apart, so everything here takes one of the two products.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { readManifest, root } from "./packages.mjs";

export const products = {
  typescript: {
    name: "Sapwood for TypeScript",
    tagPrefix: "typescript-v",
    changelog: "CHANGELOG.md",
    version: () => readManifest("core").version,
  },
  java: {
    name: "Sapwood for Java",
    tagPrefix: "sapwood-java-v",
    changelog: "java/CHANGELOG.md",
    version: () => {
      const revision = /<revision>([^<]+)<\/revision>/.exec(readFileSync(`${root}java/pom.xml`, "utf8"));
      if (revision === null) throw new Error("java/pom.xml has no <revision>");
      return revision[1];
    },
  },
};

export function productNamed(name) {
  const product = products[name];
  if (product === undefined) throw new Error(`expected typescript or java, not ${name}`);
  return product;
}

/** Whether a version is one to release: `X.Y.Z`, or for npm also a prerelease such as `1.0.0-rc.1`. */
export function isReleaseVersion(product, version) {
  const pattern = product === products.java ? /^\d+\.\d+\.\d+$/ : /^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/;
  return pattern.test(version);
}

/** The commit a tag names on GitHub, or undefined when there is no such tag. */
export function taggedCommit(tag) {
  const refs = execFileSync("git", ["ls-remote", "origin", `refs/tags/${tag}`, `refs/tags/${tag}^{}`], {
    cwd: root,
    encoding: "utf8",
  });
  const lines = refs.trim().split("\n").filter(Boolean).map((line) => line.split("\t"));
  // An annotated tag is listed twice; the peeled line (^{}) is the commit.
  return (lines.find(([, ref]) => ref.endsWith("^{}")) ?? lines[0])?.[0];
}

/** A version's section of its changelog, which is its release notes. Fails unless it is dated and has text. */
export function releaseNotes(product, version, text = readFileSync(`${root}${product.changelog}`, "utf8")) {
  const lines = text.split("\n");
  const start = lines.findIndex((line) => line === `## ${version}` || line.startsWith(`## ${version} `));
  if (start < 0) throw new Error(`${product.changelog} has no section for ${version}`);
  if (!/ \(\d{4}-\d{2}-\d{2}\)$/.test(lines[start])) {
    throw new Error(`${product.changelog}: the heading of ${version} needs its date, as in "## ${version} (2027-01-31)"`);
  }
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((line) => line.startsWith("## "));
  const notes = (end < 0 ? rest : rest.slice(0, end)).join("\n").trim();
  if (notes === "") throw new Error(`${product.changelog}: the section for ${version} is empty`);
  return notes;
}

/**
 * Whether a workflow run releases. A run on a tag finishes that tag's release. A run on main releases
 * the version the sources state if it is not tagged yet, or if this very commit is the tagged one, so
 * a run that stopped partway can be run again; once another commit has the tag, the version is taken.
 */
export function plan(product, { refType, refName, sha, stated = product.version(), commitOf = taggedCommit }) {
  if (refType === "tag") {
    const version = refName.startsWith(product.tagPrefix) ? refName.slice(product.tagPrefix.length) : "";
    if (!isReleaseVersion(product, version)) throw new Error(`${refName} is not a tag ${product.tagPrefix}X.Y.Z`);
    return { release: true, version, tag: refName, reason: `finishing the release of ${refName}` };
  }
  const version = stated;
  const tag = `${product.tagPrefix}${version}`;
  if (refName !== "main") return { release: false, version, tag, reason: `releases are made from main, not ${refName}` };
  if (!isReleaseVersion(product, version)) return { release: false, version, tag, reason: `${version} is not a release version` };
  const commit = commitOf(tag);
  if (commit === undefined) return { release: true, version, tag, reason: `${tag} does not exist yet` };
  if (commit === sha) return { release: true, version, tag, reason: `${tag} is this commit` };
  return { release: false, version, tag, reason: `${tag} is already released, from ${commit.slice(0, 7)}` };
}
