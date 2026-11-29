/*
 * CLI entry-guard tests for the pdca-workflow scripts (CI: `node --test pdca-workflow/scripts/*.test.mjs`).
 * A guard that never matches makes `node script.mjs` print nothing and exit 0 — and for
 * sweep-state.mjs exit 0 means CLEAN, so a dead guard is a false CLEAN. The old guard,
 * `import.meta.url === \`file://${process.argv[1]}\``, was dead on Windows (`C:\...` vs
 * `file:///C:/...`) and on any path needing URL-escaping. Each script runs from a temp copy whose
 * directory name contains a space, so the URL-escaping case catches a regression on Linux CI too.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

// Copies the script (node: imports only) into a spaced temp dir and runs it there.
function runCli(script, args = [], files = {}) {
  const dir = mkdtempSync(join(tmpdir(), "entry guard "));
  try {
    const copy = join(dir, script);
    copyFileSync(fileURLToPath(new URL(`./${script}`, import.meta.url)), copy);
    for (const [name, body] of Object.entries(files)) writeFileSync(join(dir, name), body);
    return spawnSync(process.execPath, [copy, ...args.map((a) => (a in files ? join(dir, a) : a))],
      { encoding: "utf8", cwd: dir });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("sweep-state: a malformed round log exits 3 MALFORMED, never a silent 0 CLEAN", () => {
  const res = runCli("sweep-state.mjs", ["rounds.jsonl"], { "rounds.jsonl": '{"round": 1}\n' });
  assert.equal(res.status, 3, res.stderr);
  assert.match(res.stderr, /no ids array/);
});

test("sweep-state: a missing round log exits 3 MALFORMED", () => {
  const res = runCli("sweep-state.mjs", ["nonexistent.jsonl"]);
  assert.equal(res.status, 3, res.stderr);
  assert.match(res.stderr, /cannot read round log/);
});

test("sweep-state: an unfinished sweep exits 2 RUNNING and prints its verdict", () => {
  const res = runCli("sweep-state.mjs", ["rounds.jsonl"], { "rounds.jsonl": '{"round": 1, "ids": ["a"]}\n' });
  assert.equal(res.status, 2, res.stderr);
  assert.match(res.stdout, /sweep-state: RUNNING/);
});

test("issue-hygiene: an empty dump exits 0 WITH its summary line; unreadable input exits 1", () => {
  const ok = runCli("issue-hygiene.mjs", ["dump.json"], { "dump.json": "[]" });
  assert.equal(ok.status, 0, ok.stderr);
  assert.match(ok.stdout, /issue-hygiene: 0 open/);
  const bad = runCli("issue-hygiene.mjs", ["dump.json"], { "dump.json": "not json" });
  assert.equal(bad.status, 1);
});

test("crosscheck: no arguments exits 2 with usage, not a silent 0", () => {
  const res = runCli("crosscheck.mjs");
  assert.equal(res.status, 2, res.stderr);
  assert.match(res.stderr, /usage: crosscheck\.mjs/);
});
