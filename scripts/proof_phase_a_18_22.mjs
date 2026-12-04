// Phase A items #18 (coloring matcher), #19+#20 (extractor),
// #21 (leader-question citation check), and #22 (quote
// tokeniser parity, JS side) proof, Dec 4, 2026.
//
// Plain assertions, exit non-zero on any failure.
// Run: node scripts/proof_phase_a_18_22.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { matchColoring, COLORING_TEMPLATES } from "../lib/coloring.mjs";
import { extractRefs } from "../lib/extract.mjs";
import { checkQuality } from "../lib/quality.mjs";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");

let n = 0;
function check(name, fn) {
  n += 1;
  fn();
  console.log(`PASS  ${name}`);
}

// ---------------------------------------------------------------- #18
function pack({ passage = "", refs = [], topics = "" }) {
  return {
    passage,
    adultDevotionals: refs.map((r) => ({ scripture: { reference: r } })),
    topics,
  };
}

// One case per theme the matcher can return. cross-hill has
// no matcher rule on purpose (Review-page swap only); it is
// covered by the template-exists check below instead.
const THEMES = [
  ["creation-sky-sea", pack({ passage: "Genesis 1:1", refs: ["GEN 1:1"] })],
  ["shepherd-sheep", pack({ refs: ["PSA 23:1"] })],
  ["cross-heart", pack({ topics: "love" })],
  ["hope-anchor", pack({ topics: "hope" })],
  ["faith-seed", pack({ topics: "faith" })],
  ["prayer-bible", pack({ topics: "prayer" })],
  ["light-lamp", pack({ topics: "light" })],
  ["water-fish", pack({ topics: "fish" })],
  ["garden-fruit", pack({ topics: "garden" })],
  ["star-night", pack({ topics: "star" })],
  ["dove-peace", pack({ topics: "peace" })],
  ["rainbow-promise", pack({ topics: "rainbow" })],
  ["tree-life", pack({ topics: "tree of life" })],
  ["harvest-wheat", pack({ topics: "wheat" })],
  ["boat-storm", pack({ passage: "Mark 4:35-41" })],
  ["boat-storm", pack({ refs: ["MRK 4:35-41"] })],
  ["sunrise-morning", pack({ topics: "sunrise" })],
  ["bread-cup", pack({ topics: "communion" })],
  ["mountain-strength", pack({ topics: "mountain" })],
  ["tomb-empty", pack({ topics: "empty tomb" })],
  ["crown-glory", pack({ topics: "crown" })],
  ["lamb-gentle", pack({ topics: "lamb" })],
  ["ark-noah", pack({ topics: "Noah" })],
  ["manger-stable", pack({ topics: "manger" })],
  ["church-steeple", pack({ topics: "church" })],
  ["vine-branches", pack({ topics: "vine" })],
  ["well-water", pack({ topics: "well" })],
  ["shield-faith", pack({ topics: "shield" })],
  ["tablets-stone", pack({ topics: "tablets" })],
  ["angel-messenger", pack({ topics: "angel" })],
];
for (const [expected, p] of THEMES) {
  check(`#18 ${expected} <- ${JSON.stringify(p.passage || p.topics || p.adultDevotionals[0]?.scripture?.reference)}`, () => {
    assert.equal(matchColoring(p), expected);
  });
}
check("#18 all 30 templates exist, cross-hill unrouted by design", () => {
  assert.equal(Object.keys(COLORING_TEMPLATES).length, 30);
  assert.ok(COLORING_TEMPLATES["cross-hill"]);
  assert.equal(matchColoring(pack({ topics: "cross" })), "cross-heart");
});
// The known substring bugs: each must return its true theme,
// never the theme its substring used to imply.
check('#18 "Mark 4:35-41" is boat-storm, NOT ark-noah', () => {
  assert.equal(matchColoring(pack({ passage: "Mark 4:35-41" })), "boat-storm");
});
check('#18 "divine mercy" is cross-heart, NOT vine-branches', () => {
  assert.equal(matchColoring(pack({ topics: "divine mercy" })), "cross-heart");
});
check('#18 "evangelism" is the fallback, NOT angel-messenger', () => {
  assert.equal(matchColoring(pack({ topics: "evangelism" })), "creation-sky-sea");
});
check('#18 "we start here" is the fallback, NOT star-night', () => {
  assert.equal(matchColoring(pack({ topics: "we start here" })), "creation-sky-sea");
});
// Whole-word equivalents of what the old substring matching
// caught (plurals, derived forms) still route the same way.
for (const [expected, topics] of [
  ["cross-heart", "forgiveness"],
  ["mountain-strength", "mountains"],
  ["angel-messenger", "angels"],
  ["shepherd-sheep", "shepherds"],
]) {
  check(`#18 "${topics}" still routes to ${expected}`, () => {
    assert.equal(matchColoring(pack({ topics })), expected);
  });
}

// ------------------------------------------------------------- #19+#20
const EXTRACT_CASES = [
  ["the 'is 5:30' sentence yields NO refs",
    "The answer is 5:30 and I am 12 years old, I had a job 5 years", []],
  ["'1st John 4:8' is 1JN, not JHN",
    "1st John 4:8", ["1JN 4:8"]],
  ["'first John 4:8' is 1JN",
    "first John 4:8", ["1JN 4:8"]],
  ["'2nd John 1:5' is 2JN",
    "2nd John 1:5", ["2JN 1:5"]],
  ["'i John 4:8' is 1JN",
    "i John 4:8", ["1JN 4:8"]],
  ["'1 John 4:8' is 1JN",
    "1 John 4:8", ["1JN 4:8"]],
  ["chapter-span range 'John 3:16-4:2'",
    "John 3:16-4:2", ["JHN 3:16-4:2"]],
  ["same-chapter range 'John 3:16-18'",
    "John 3:16-18", ["JHN 3:16-18"]],
  ["reversed range 'Psalm 23:6-2' rejected",
    "Psalm 23:6-2", []],
  ["'John 0:0' rejected",
    "John 0:0", []],
  ["'John 3:0' rejected",
    "John 3:0", []],
  ["'Song of Solomon 2:4' found",
    "Song of Solomon 2:4", ["SON 2:4"]],
  ["'Revelations 3:20' found",
    "Revelations 3:20", ["REV 3:20"]],
  ["comma list 'Psalm 23:1, 3, 5' yields all three",
    "Psalm 23:1, 3, 5", ["PSA 23:1", "PSA 23:3", "PSA 23:5"]],
  ["comma list with a span 'Psalm 23:1, 3-5'",
    "Psalm 23:1, 3-5", ["PSA 23:1", "PSA 23:3-5"]],
  ["comma list dedupes 'Psalm 23:1, 1'",
    "Psalm 23:1, 1", ["PSA 23:1"]],
  ["tail does not swallow 'John 3:16, 5:3'",
    "John 3:16, 5:3", ["JHN 3:16"]],
  ["lowercase full name 'genesis 1:1' counts",
    "genesis 1:1", ["GEN 1:1"]],
  ["capitalised short alias 'Is 5:30' counts",
    "Is 5:30", ["ISA 5:30"]],
  ["lowercase short alias 'is 5:30' does not",
    "is 5:30", []],
  ["lowercase prose 'job 5 years' is not",
    "I had a job 5 years", []],
  ["accented 'Génesis 1:1' folds",
    "Génesis 1:1", ["GEN 1:1"]],
  ["'Mark 4:35-41' is a range",
    "Mark 4:35-41", ["MRK 4:35-41"]],
];
for (const [name, input, expected] of EXTRACT_CASES) {
  check(`#19/#20 ${name}`, () => {
    assert.deepEqual(extractRefs(input).verseRefs, expected);
  });
}
check("#19/#20 the 'is 5:30' sentence yields NO refs at all, chapters included", () => {
  const { refs } = extractRefs("The answer is 5:30 and I am 12 years old, I had a job 5 years");
  assert.deepEqual(refs, []);
});
check("#19/#20 chapter-span range has kind 'range'", () => {
  const { refs } = extractRefs("John 3:16-4:2");
  assert.deepEqual(refs, [{ reference: "JHN 3:16-4:2", kind: "range" }]);
});
check("#19/#20 'Job 5' has kind 'chapter'", () => {
  const { refs } = extractRefs("Job 5");
  assert.deepEqual(refs, [{ reference: "JOB 5", kind: "chapter" }]);
});

// ---------------------------------------------------------------- #21
function draftWith({ adultRef, memoryRef, question }) {
  return {
    adultDevotionals: [{
      day: "Monday",
      title: "God Made All Things",
      scripture: { reference: adultRef, text: "In the beginning God created the heavens and the earth." },
      body: "God made the world with care and purpose. We see his power in all that he has made.",
      prayer: "Lord, thank you for making all things. Help us trust you today. In Jesus' name, Amen.",
    }],
    kidDevotionals: [],
    memoryVerse: { reference: memoryRef },
    leaderQuestions: [{ question }],
  };
}
const citesIssue = (issues) => issues.filter((i) => i.includes("Leader question cites"));
check("#21 question citing 1JN 4:8 outside the pack raises the issue", () => {
  const { issues } = checkQuality(draftWith({
    adultRef: "GEN 1:1", memoryRef: "GEN 1:1",
    question: "What does 1JN 4:8 teach us about love?",
  }));
  assert.equal(citesIssue(issues).length, 1);
  assert.match(citesIssue(issues)[0], /1JN 4:8/);
});
check("#21 the same question with the ref inside a covering range does not", () => {
  const { issues } = checkQuality(draftWith({
    adultRef: "GEN 1:1-3", memoryRef: "GEN 1:1-3",
    question: "What does GEN 1:2 show us about God?",
  }));
  assert.deepEqual(citesIssue(issues), []);
});
check("#21 a ref outside the covering range still raises the issue", () => {
  const { issues } = checkQuality(draftWith({
    adultRef: "GEN 1:1-3", memoryRef: "GEN 1:1-3",
    question: "What does GEN 1:5 show us about God?",
  }));
  assert.equal(citesIssue(issues).length, 1);
});
check("#21 a ref inside a chapter-span range does not raise the issue", () => {
  const { issues } = checkQuality(draftWith({
    adultRef: "GEN 1:1-2:3", memoryRef: "GEN 1:1-2:3",
    question: "What does GEN 2:1 show us about God?",
  }));
  assert.deepEqual(citesIssue(issues), []);
});

// ---------------------------------------------------------------- #22
// JS side of the shared fixture. normWords is local to
// checkQuality, so the proof mirrors its one-liner exactly
// and pins the line in lib/quality.mjs to the real file;
// the end-to-end verbatim case below runs the real code.
function jsNormWords(s) {
  return String(s ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .toLowerCase().replace(/[^a-z0-9\s]/g, " ").split(/\s+/).filter(Boolean);
}
const fixture = JSON.parse(readFileSync(path.join(ROOT, "test", "fixtures", "quote-cases.json"), "utf-8"));
for (const { input, expected } of fixture) {
  check(`#22 JS tokeniser ${JSON.stringify(input)}`, () => {
    assert.deepEqual(jsNormWords(input), expected);
  });
}
check("#22 lib/quality.mjs still carries the JS tokeniser line", () => {
  const src = readFileSync(path.join(ROOT, "lib", "quality.mjs"), "utf-8");
  assert.ok(src.includes('.replace(/[^a-z0-9\\s]/g, " ")'));
});
check("#22 end-to-end: checkQuality sees the LORD's 8-word run", () => {
  const { issues } = checkQuality({
    adultDevotionals: [{
      day: "Monday",
      title: "New Mercy",
      scripture: {
        reference: "LAM 3:22",
        text: "The LORD's mercy is new every morning and his faithfulness never ends",
      },
      body: "We see the lord s mercy is new every morning when we wake. We pray with thanks.",
      prayer: "Lord, thank you for new mercy. Help us trust you today. In Jesus' name, Amen.",
    }],
    kidDevotionals: [],
    leaderQuestions: [],
  });
  assert.ok(issues.some((i) => i.includes("quotes its verse verbatim")));
});

console.log(`\n${n} checks passed, 0 failed.`);
