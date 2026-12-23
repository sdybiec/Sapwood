// node --test scripts/release/release.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import { plan, products, releaseNotes } from "./release.mjs";

const { typescript, java } = products;
const main = { refType: "branch", refName: "main", sha: "aaaaaaaa" };
const untagged = () => undefined;

test("main releases a version that has no tag", () => {
  const { release, version, tag } = plan(typescript, { ...main, stated: "0.6.0", commitOf: untagged });
  assert.deepEqual({ release, version, tag }, { release: true, version: "0.6.0", tag: "typescript-v0.6.0" });
});

test("main releases nothing once another commit has the tag", () => {
  assert.equal(plan(typescript, { ...main, stated: "0.6.0", commitOf: () => "bbbbbbbb" }).release, false);
});

test("a run that stopped after tagging can be run again", () => {
  assert.equal(plan(typescript, { ...main, stated: "0.6.0", commitOf: () => "aaaaaaaa" }).release, true);
});

test("no other branch releases", () => {
  assert.equal(plan(typescript, { ...main, refName: "feature", stated: "0.6.0", commitOf: untagged }).release, false);
});

test("a tag finishes its own release, and only its product's", () => {
  const tag = { refType: "tag", refName: "sapwood-java-v0.2.0", sha: "a" };
  assert.equal(plan(java, { ...tag, stated: "0.3.0-SNAPSHOT" }).version, "0.2.0");
  assert.throws(() => plan(typescript, tag), /is not a tag/);
});

test("a Java snapshot is not released; an npm prerelease is", () => {
  assert.equal(plan(java, { ...main, stated: "0.2.0-SNAPSHOT", commitOf: untagged }).release, false);
  assert.equal(plan(typescript, { ...main, stated: "1.0.0-rc.1", commitOf: untagged }).release, true);
});

test("notes are the version's section, which must be dated and have text", () => {
  const text = "# C\n\n## Unreleased\n\n## 0.6.0 (2027-01-02)\n\nNew.\n\n### Added\n\n- A\n\n## 0.5.1\n\nOld.\n\n## 0.5.0 (2026-12-19)\n";
  assert.equal(releaseNotes(typescript, "0.6.0", text), "New.\n\n### Added\n\n- A");
  assert.throws(() => releaseNotes(typescript, "0.5.1", text), /needs its date/);
  assert.throws(() => releaseNotes(typescript, "0.5.0", text), /is empty/);
  assert.throws(() => releaseNotes(typescript, "0.5", text), /no section/);
});
