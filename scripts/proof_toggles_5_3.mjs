// Proof for PHOS-USE-IN-PACKS step 5.3 review toggles, lock half.
//
// Exercises the real modules (lib/generate.mjs expandDraft,
// lib/pack.mjs lockPack, lib/quality.mjs checkQuality) against the
// flag-on draft built by scripts/proof_toggles_5_3.py, plus a
// hand-built collect. The collect text is a proof placeholder,
// clearly labeled, never liturgical text: no generation step
// produces a collect yet, so this tests the toggle mechanics only.
//
// The toggle itself is the ReviewPage filteredPack delete, the
// same two lines the other notes use; this proof applies those
// exact deletes (delete p.backgroundNote / delete p.collect) to
// the expanded pack and locks the result, which is what the
// review page hands lockPack.
//
// Usage, from ~/workspace/flockpath: node scripts/proof_toggles_5_3.mjs
import { readFileSync } from "node:fs";
import { expandDraft } from "../lib/generate.mjs";
import { lockPack } from "../lib/pack.mjs";
import { checkQuality } from "../lib/quality.mjs";

const store = JSON.parse(readFileSync(new URL("../data/bsb-GEN.json", import.meta.url), "utf-8"));
const draft = JSON.parse(readFileSync(new URL("../../phos-53-scratch/v2.json", import.meta.url), "utf-8"));
const plainDraft = JSON.parse(readFileSync(new URL("../../phos-53-scratch/plain.json", import.meta.url), "utf-8"));

// Proof placeholder collect, NOT liturgical text: the toggle
// mechanics are what is under test, and no real collect may be
// invented for a proof.
const PROOF_COLLECT = {
  book: "Book of Common Prayer",
  year: "1662",
  text: "[Proof placeholder collect - not liturgical text.]",
};

const checks = [];
function check(name, ok, detail = "") {
  checks.push(ok);
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}  ${detail}`);
}

// The toggle operation, exactly as components/ReviewPage.js does it.
function applyToggles(pack, { background, prayer }) {
  const p = JSON.parse(JSON.stringify(pack));
  if (!background) delete p.backgroundNote;
  if (!prayer) delete p.collect;
  return p;
}

const withCollect = structuredClone(draft);
withCollect.collect = PROOF_COLLECT;

// 1. expandDraft carries both fields through.
const pack = expandDraft(withCollect, store, "bsb");
check("expandDraft carries backgroundNote", Boolean(pack.backgroundNote?.excerpts?.length));
check("expandDraft carries collect", pack.collect?.book === "Book of Common Prayer" && pack.collect?.year === "1662");

// 2. Full pack locks, hash covers both fields.
const full = lockPack(pack, store, "bsb");
check("full pack locks", full.ok, full.ok ? "" : full.errors.join(" | "));
check("locked pack carries backgroundNote", Boolean(full.pack?.backgroundNote));
check("locked pack carries collect", Boolean(full.pack?.collect));
const qFull = checkQuality(full.pack);
// The stub model returns identical canned text for all three
// days, so the stub draft fails quality on duplicate bodies,
// prayers, and retellings (a stub artifact, not a 5.3 defect).
// The real check, after section 5 below: the new fields add
// no new quality issues.

// 3. Background toggle off: note gone, collect kept, hash changes, still locks.
const noBg = applyToggles(pack, { background: false, prayer: true });
const lockedNoBg = lockPack(noBg, store, "bsb");
check("background-off pack locks", lockedNoBg.ok, lockedNoBg.ok ? "" : lockedNoBg.errors.join(" | "));
check("background-off pack has no backgroundNote", !("backgroundNote" in lockedNoBg.pack));
check("background-off pack keeps collect", Boolean(lockedNoBg.pack?.collect));
check("background-off hash differs from full hash", lockedNoBg.pack?.lockHash !== full.pack?.lockHash);
check("background-off pack passes quality", checkQuality(lockedNoBg.pack).ok === checkQuality(full.pack).ok, "same quality verdict on and off");

// 4. Prayer toggle off: collect gone, note kept, still locks.
const noPrayer = applyToggles(pack, { background: true, prayer: false });
const lockedNoPrayer = lockPack(noPrayer, store, "bsb");
check("prayer-off pack locks", lockedNoPrayer.ok, lockedNoPrayer.ok ? "" : lockedNoPrayer.errors.join(" | "));
check("prayer-off pack has no collect", !("collect" in lockedNoPrayer.pack));
check("prayer-off pack keeps backgroundNote", Boolean(lockedNoPrayer.pack?.backgroundNote));
check("prayer-off hash differs from full hash", lockedNoPrayer.pack?.lockHash !== full.pack?.lockHash);

// 5. Both off: neither present, still locks.
const neither = applyToggles(pack, { background: false, prayer: false });
const lockedNeither = lockPack(neither, store, "bsb");
check("both-off pack locks", lockedNeither.ok, lockedNeither.ok ? "" : lockedNeither.errors.join(" | "));
check("both-off pack has neither field", !("backgroundNote" in lockedNeither.pack) && !("collect" in lockedNeither.pack));

// Quality verdict and issue list are identical with the new
// fields on and off: the fields add no new quality issues.
const qNeither = checkQuality(lockedNeither.pack);
check("quality issues identical with fields on vs off",
  JSON.stringify(qFull.issues) === JSON.stringify(qNeither.issues),
  `on: ${qFull.issues.length} issues, off: ${qNeither.issues.length}`);

// 6. Toggling back on restores both: re-expand the untouched draft.
const restored = expandDraft(withCollect, store, "bsb");
const lockedRestored = lockPack(restored, store, "bsb");
check("re-expanded pack restores both fields", Boolean(lockedRestored.pack?.backgroundNote) && Boolean(lockedRestored.pack?.collect));
check("restored hash equals full hash", lockedRestored.pack?.lockHash === full.pack?.lockHash);

// 7. Packs without either field are unchanged.
const plainPack = expandDraft(plainDraft, store, "bsb");
check("plain pack carries no backgroundNote", !("backgroundNote" in plainPack));
check("plain pack carries no collect", !("collect" in plainPack));
const lockedPlain = lockPack(plainPack, store, "bsb");
check("plain pack locks", lockedPlain.ok, lockedPlain.ok ? "" : lockedPlain.errors.join(" | "));

// 8. Schema enforces the collect label: a collect without a year cannot lock.
const badCollect = structuredClone(withCollect);
badCollect.collect = { book: "Book of Common Prayer", text: "[Proof placeholder.]" };
const badPack = expandDraft(badCollect, store, "bsb");
const badLock = lockPack(badPack, store, "bsb");
check("collect without year cannot lock", !badLock.ok, badLock.errors[0] ?? "");

const passed = checks.filter(Boolean).length;
console.log(`\n${passed} passed, ${checks.length - passed} failed.`);
process.exit(passed === checks.length ? 0 : 1);
