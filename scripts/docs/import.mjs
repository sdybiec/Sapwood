// Brings the repository's own Markdown into the site, so each text keeps one source: the package
// READMEs, the Java README and release steps, the protocol and architecture specifications, the
// conformance suite's README and the changelog. Links between imported files become site links;
// any other relative link becomes a link to the file on GitHub. The output is generated, not
// committed. See docs/decisions/0069.
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, normalize, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { publishOrder as PACKAGES } from "../release/packages.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const site = join(root, "docs", "site");
const GITHUB = "https://github.com/sdybiec/Sapwood/blob/main/";

/** Source file (from the repository root) → site page (from the site root, without .md). */
const pages = new Map([
  ...PACKAGES.map((name) => [`packages/${name}/README.md`, `packages/${name}`]),
  ["java/README.md", "reference/java"],
  ["docs/spec/sapwood-protocol.md", "reference/protocol"],
  ["docs/spec/sapwood-spec.md", "reference/specification"],
  ["CHANGELOG.md", "reference/changelog"],
  ["RELEASING.md", "maintain/npm"],
  ["java/RELEASING.md", "maintain/maven-central"],
  ["conformance/README.md", "maintain/conformance"],
]);

/** Rewrites one link target found in `source`, as seen from `page`. */
function rewrite(target, source, page) {
  if (/^([a-z]+:|#|\/)/i.test(target)) {
    return target;
  }
  const [path, anchor] = target.split("#");
  const resolved = normalize(join(dirname(source), path)).replace(/\\/g, "/");
  const hash = anchor === undefined ? "" : `#${anchor}`;
  const into = pages.get(resolved);
  if (into !== undefined) {
    const link = relative(dirname(page), into).replace(/\\/g, "/");
    return `${link.startsWith(".") ? link : `./${link}`}${hash}`;
  }
  return `${GITHUB}${resolved}${hash}`;
}

for (const [source, page] of pages) {
  let text = readFileSync(join(root, source), "utf8");
  // Markdown links and images: [text](target) and ![alt](target).
  text = text.replace(/\]\(([^)\s]+)\)/g, (_, target) => `](${rewrite(target, source, page)})`);
  // Vue reads "{{" as an interpolation; the imported text means it literally.
  text = text.replace(/\{\{/g, "&#123;&#123;");
  const note = `---\neditLink: false\n---\n\n<!-- Generated from ${source} by scripts/docs/import.mjs: edit that file, not this one. -->\n\n`;
  const footer = `\n\n---\n\n<small>This page is [${source}](${GITHUB}${source}) in the repository.</small>\n`;
  const out = join(site, `${page}.md`);
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, note + text + footer);
}
// The brand's marks, from docs/brand, so the site never holds a copy that drifts.
const marks = ["sapwood-mark.svg", "sapwood-mark-dark.svg", "sapwood-mark-16.svg", "sapwood-lockup-tagline.svg", "sapwood-lockup-tagline-dark.svg"];
mkdirSync(join(site, "public"), { recursive: true });
marks.forEach((mark) => copyFileSync(join(root, "docs", "brand", "svg", mark), join(site, "public", mark)));
console.log(`Imported ${pages.size} pages and ${marks.length} marks into docs/site`);
