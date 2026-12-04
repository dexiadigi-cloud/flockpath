// Phase A items #1 (library atomicity) and #2 (pack id
// validation) proof, Dec 4, 2026.
//
// Runs against a throwaway data/ directory (a temp cwd),
// never the real library. Plain assertions, exit non-zero
// on any failure. Run: node scripts/proof_phase_a_1_2.mjs
import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync, mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const ROOT = path.dirname(new URL(import.meta.url).pathname);

// The library paths in lib/auth.mjs hang off process.cwd(),
// so point the cwd at a scratch dir BEFORE importing it.
const scratch = mkdtempSync(path.join(tmpdir(), "flockpath-proof-a12-"));
mkdirSync(path.join(scratch, "data"), { recursive: true });
process.chdir(scratch);
const { loadLibrary, saveToLibrary } = await import("../lib/auth.mjs");
const { Pack, Hymn } = await import("../lib/pack.mjs");

const LIB = path.join(scratch, "data", "packs-library.json");
const BAK = `${LIB}.bak`;
const TMP = `${LIB}.tmp`;

let n = 0;
function check(name, fn) {
  n += 1;
  fn();
  console.log(`PASS  ${name}`);
}

// --- (a) corrupt library: load throws, save does not overwrite ---
writeFileSync(LIB, "{not json, this is corrupt");
check("(a) loadLibrary throws on a corrupt library file", () => {
  assert.throws(() => loadLibrary(), /corrupt/);
});
await assert.rejects(
  saveToLibrary({ id: "job-0123456789abcdef", email: "a@b.c", title: "Nope" }),
  /corrupt/,
  "saveToLibrary must reject on a corrupt library"
);
n += 1;
console.log("PASS  (a) saveToLibrary rejects on a corrupt library");
check("(a) saveToLibrary did NOT overwrite the corrupt file", () => {
  assert.equal(readFileSync(LIB, "utf-8"), "{not json, this is corrupt");
  assert.equal(existsSync(BAK), false);
  assert.equal(existsSync(TMP), false);
});

// --- (b) clean save round-trips, leaves .bak, no .tmp ---
const entry1 = { id: "job-0123456789abcdef", email: "a@b.c", title: "First", status: "locked" };
const entry2 = { id: "job-0123456789abcdef", email: "a@b.c", title: "Second", status: "locked" };
const entry3 = { id: "job-fedcba9876543210", email: "a@b.c", title: "Third", status: "locked" };
// Corrupt file removed: a fresh library starts from [].
import { unlinkSync } from "node:fs";
unlinkSync(LIB);
check("(b) missing library file returns []", () => {
  assert.deepEqual(loadLibrary(), []);
});
const saved1 = await saveToLibrary(entry1);
check("(b) first clean save round-trips", () => {
  assert.deepEqual(loadLibrary(), [entry1]);
  assert.deepEqual(saved1, [entry1]);
  assert.equal(existsSync(TMP), false, ".tmp must be gone after save");
  assert.equal(existsSync(BAK), false, "no .bak on the first save: nothing to back up");
});
const saved2 = await saveToLibrary(entry2);
check("(b) second save replaces the same id+email and leaves a .bak", () => {
  assert.deepEqual(loadLibrary(), [entry2]);
  assert.equal(existsSync(TMP), false, ".tmp must be gone after save");
  assert.equal(existsSync(BAK), true, ".bak must exist after a save over an existing file");
  assert.deepEqual(JSON.parse(readFileSync(BAK, "utf-8")), [entry1], ".bak holds the pre-write library");
});
// Serialisation: two overlapping saves must both land,
// in order, with the second write's .bak holding the
// first write's result.
const p1 = saveToLibrary(entry2);
const p2 = saveToLibrary(entry3);
await Promise.all([p1, p2]);
check("(b) two overlapping saves both land, serialised", () => {
  const lib = loadLibrary();
  assert.equal(lib.length, 2);
  assert.deepEqual(lib.find((e) => e.id === entry2.id), entry2);
  assert.deepEqual(lib.find((e) => e.id === entry3.id), entry3);
  assert.equal(existsSync(TMP), false, ".tmp must be gone after serialised saves");
  assert.deepEqual(
    JSON.parse(readFileSync(BAK, "utf-8")).map((e) => e.id).sort(),
    [entry2.id].sort(),
    ".bak after the second overlapping save holds the first save's library"
  );
});

// --- (c) Pack id validation ---
const sample = JSON.parse(readFileSync(path.join(ROOT, "..", "data", "sample-pack.json"), "utf-8"));
function packWithId(id) {
  return { ...structuredClone(sample), id };
}
for (const bad of ["../../../x", "v48-sermon", "job-XYZ", "job-0123456789abcde", "job-0123456789abcdef0", "JOB-0123456789abcdef"]) {
  check(`(c) Pack.parse rejects id ${JSON.stringify(bad)}`, () => {
    assert.throws(() => Pack.parse(packWithId(bad)), /id/);
  });
}
check("(c) Pack.parse accepts job-<16 hex>", () => {
  assert.equal(Pack.parse(packWithId("job-0123456789abcdef")).id, "job-0123456789abcdef");
});
check("(c) Pack.parse accepts generated-genesis-1", () => {
  assert.equal(Pack.parse(packWithId("generated-genesis-1")).id, "generated-genesis-1");
});

// --- (d) Hymn id untouched ---
const realLib = JSON.parse(readFileSync(path.join(ROOT, "..", "data", "packs-library.json"), "utf-8"));
const realHymn = realLib.map((e) => e.pack?.hymn).find(Boolean);
assert.ok(realHymn, "expected a hymn in the real library for the proof");
check(`(d) Hymn.parse still accepts hymn id ${JSON.stringify(realHymn.id)}`, () => {
  assert.equal(Hymn.parse(realHymn).id, realHymn.id);
});
check("(d) Hymn.parse accepts a hyphenated hymn id", () => {
  assert.equal(Hymn.parse({ ...realHymn, id: "it-is-well-with-my-soul" }).id, "it-is-well-with-my-soul");
});

console.log(`\n${n}/${n} checks passed`);
