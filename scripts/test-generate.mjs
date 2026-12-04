import { readFileSync } from "node:fs";
import { generateAndLock, expandDraft } from "../lib/generate.mjs";
import { lockPack } from "../lib/pack.mjs";

// Nov 11, 2026, v53: the engwebp store retired with the BSB
// migration (Nov 1); the test now runs against the BSB store
// and translation "bsb". Test-only change, no product code.
// Dec 4, 2026, Phase A #3: the store and draft are the committed
// 5-verse fixtures under test/fixtures/, not the uncommitted
// data/ files.
const store = JSON.parse(readFileSync(new URL("../test/fixtures/verse-store-bsb-gen.json", import.meta.url), "utf-8"));
const draft = JSON.parse(readFileSync(new URL("../test/fixtures/generated-pack-draft.json", import.meta.url), "utf-8"));

const checks = [];
function check(name, ok, detail = "") {
  checks.push(ok);
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}  ${detail}`);
}

const result = await generateAndLock({ draft, verseStore: store, translation: "bsb" });
check("Local-model draft expands and locks", result.ok, result.ok ? `hash ${result.pack.lockHash.slice(0, 12)}...` : result.errors.join(" | "));
if (result.ok) {
  check("Locked pack memory verse is store text, not model text",
    result.pack.memoryVerse.text === store[result.pack.memoryVerse.reference]);
  check("All adult quotes match store text",
    result.pack.adultDevotionals.every((d) => d.scripture.text === store[d.scripture.reference]));
}

// Negative controls, independent of model quality:
const fake = structuredClone(draft);
fake.memoryVerse = { reference: "GEN 99:99" };
const fakeResult = await generateAndLock({ draft: fake, verseStore: store, translation: "bsb" });
check("Fake reference draft cannot lock", !fakeResult.ok, fakeResult.errors[0] ?? "");

const expanded = expandDraft(draft, store, "bsb");
expanded.memoryVerse.text = "In the beginning, God created the heavens and the world.";
check("Tampered expanded quote cannot lock", !lockPack(expanded, store).ok);

console.log(`\n${checks.filter(Boolean).length}/${checks.length} checks passed`);
process.exit(checks.every(Boolean) ? 0 : 1);
