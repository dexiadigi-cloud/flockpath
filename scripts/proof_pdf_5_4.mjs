// Proof for PHOS-USE-IN-PACKS step 5.4 PDF leader-page rendering.
//
// Builds PDFs from locked packs and checks, by text extraction
// and page count, that the background note and the sources line
// print on the leader page when present and never print when
// toggled off, in English and in Spanish. The rendered leader
// pages are also dumped as PNGs for the eye check (pdftoppm),
// which is the verdict that counts for legibility, not the
// text extraction.
//
// Cases, all in ~/workspace/phos-54-scratch/:
//   en-full: the step 5.3 locked pack (backgroundNote ISBE MALE
//     + placeholder collect) — the note, the collect, and the
//     sources line must all print. Baseline: the same pack built
//     pre-5.4 was 7 pages.
//   en-off: the same pack with backgroundNote and collect
//     deleted, exactly as the review toggles do it — neither
//     may print, and the layout must match the pre-5.4 build.
//   es-full: the Spanish stub draft (GEN 5:1-3, rv1909 store),
//     locked here with the same placeholder collect — Spanish
//     labels must print, English labels must not.
//
// The collect text is a proof placeholder, clearly labeled,
// never liturgical text, same as step 5.3.
//
// Usage, from ~/workspace/flockpath: node scripts/proof_pdf_5_4.mjs
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { execFileSync } from "node:child_process";
import path from "node:path";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const SCRATCH = path.join(process.env.HOME, "workspace", "phos-54-scratch");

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

function run(cmd, args, opts = {}) {
  return execFileSync(cmd, args, { encoding: "utf-8", ...opts });
}

function pdfPages(pdf) {
  const out = run("pdfinfo", [pdf]);
  return Number(out.match(/Pages:\s+(\d+)/)[1]);
}

function pdfText(pdf) {
  return run("pdftotext", ["-layout", pdf, "-"]);
}

function buildPdf(packPath, outPdf) {
  run("node", [path.join(ROOT, "scripts", "build-pdf.mjs"), packPath, outPdf], { cwd: ROOT });
}

// --- Lock the Spanish draft (expandDraft + lockPack, real modules).
const { expandDraft } = await import("../lib/generate.mjs");
const { lockPack } = await import("../lib/pack.mjs");
const esDraft = JSON.parse(readFileSync(path.join(SCRATCH, "es.json"), "utf-8"));
esDraft.collect = PROOF_COLLECT;
const rvStore = JSON.parse(readFileSync(path.join(ROOT, "data", "rv1909-GEN.json"), "utf-8"));
const esPack = expandDraft(esDraft, rvStore, "rv1909");
check("ES draft expands with backgroundNote", Boolean(esPack.backgroundNote?.excerpts?.length));
check("ES draft expands with collect", esPack.collect?.book === "Book of Common Prayer");
const esLocked = lockPack(esPack, rvStore, "rv1909");
check("ES pack locks", esLocked.ok, esLocked.ok ? "" : esLocked.errors.join(" | "));
const esPath = path.join(SCRATCH, "es-locked.json");
writeFileSync(esPath, JSON.stringify(esLocked.pack, null, 1));

// --- English toggled-off pack: the review toggles' exact deletes.
const enFull = JSON.parse(readFileSync(path.join(process.env.HOME, "workspace", "phos-53-scratch", "locked-with-5-3-fields.json"), "utf-8"));
const enOff = JSON.parse(JSON.stringify(enFull));
delete enOff.backgroundNote;
delete enOff.collect;
const enOffPath = path.join(SCRATCH, "en-off.json");
writeFileSync(enOffPath, JSON.stringify(enOff, null, 1));

// --- Build the three PDFs.
const enFullPdf = path.join(SCRATCH, "en-full.pdf");
const enOffPdf = path.join(SCRATCH, "en-off.pdf");
const esFullPdf = path.join(SCRATCH, "es-full.pdf");
buildPdf(path.join(process.env.HOME, "workspace", "phos-53-scratch", "locked-with-5-3-fields.json"), enFullPdf);
buildPdf(enOffPath, enOffPdf);
buildPdf(esPath, esFullPdf);
check("all three PDFs built", [enFullPdf, enOffPdf, esFullPdf].every((p) => existsSync(p)));

// --- Page counts. Pre-5.4 baseline for the EN pack: 7 pages.
const enFullPages = pdfPages(enFullPdf);
const enOffPages = pdfPages(enOffPdf);
const esFullPages = pdfPages(esFullPdf);
console.log(`pages: en-full=${enFullPages} en-off=${enOffPages} es-full=${esFullPages} (pre-5.4 EN baseline 7)`);
check("EN toggled-off pack stays at the pre-5.4 7 pages", enOffPages === 7, `got ${enOffPages}`);
check("EN full pack stays within the 10-page notes cap", enFullPages <= 10, `got ${enFullPages}`);
check("ES full pack stays within the 10-page notes cap", esFullPages <= 10, `got ${esFullPages}`);

// --- Text assertions, English full.
const enFullText = pdfText(enFullPdf);
check("EN full prints the background heading", enFullText.includes("Background - reference"));
check("EN full prints the background source title", enFullText.includes("International Standard Bible Encyclopaedia"));
check("EN full prints the background headword", enFullText.includes("MALE"));
check("EN full prints the public-domain line", enFullText.includes("Background references are public domain."));
check("EN full prints the collect heading", enFullText.includes("Opening prayer"));
check("EN full prints the collect book and year", enFullText.includes("Book of Common Prayer 1662"));
check("EN full sources line lists the background source", enFullText.includes("Background: International Standard Bible Encyclopaedia"));
check("EN full sources line lists the prayer source", enFullText.includes("Prayer: Book of Common Prayer 1662"));

// --- Text assertions, English toggled-off: nothing may print.
const enOffText = pdfText(enOffPdf);
check("EN off prints no background heading", !enOffText.includes("Background - reference"));
check("EN off prints no background source title", !enOffText.includes("International Standard Bible Encyclopaedia"));
check("EN off prints no collect heading", !enOffText.includes("Opening prayer"));
check("EN off prints no collect book", !enOffText.includes("Book of Common Prayer"));
check("EN off sources line has no Background entry", !enOffText.includes("Background: International"));

// --- Text assertions, Spanish full.
const esFullText = pdfText(esFullPdf);
check("ES full prints the background heading in Spanish", esFullText.includes("Referencia de fondo"));
check("ES full prints no English background heading", !esFullText.includes("Background - reference"));
check("ES full prints the background source title", esFullText.includes("International Standard Bible Encyclopaedia"));
check("ES full prints the PD line in Spanish", esFullText.includes("Las referencias de fondo son de dominio público."));
check("ES full prints the collect heading in Spanish", esFullText.includes("Oración de apertura"));
check("ES full prints no English collect heading", !esFullText.includes("Opening prayer"));
check("ES full sources line lists the background source in Spanish", esFullText.includes("Referencias de fondo: International Standard Bible Encyclopaedia"));
check("ES full sources line lists the prayer source in Spanish", esFullText.includes("Oración: Book of Common Prayer 1662"));
check("ES full prints the Spanish leader heading", esFullText.includes("Página para el líder del grupo pequeño"));

// --- Leader-page PNGs for the eye check.
function leaderPage(pdf, heading) {
  const pages = pdfPages(pdf);
  for (let p = 1; p <= pages; p++) {
    const t = run("pdftotext", ["-layout", "-f", String(p), "-l", String(p), pdf, "-"]);
    if (t.includes(heading)) return p;
  }
  return null;
}
const enLeader = leaderPage(enFullPdf, "Small-group leader page");
const esLeader = leaderPage(esFullPdf, "Página para el líder del grupo pequeño");
console.log(`leader pages: en-full=${enLeader} es-full=${esLeader}`);
check("EN leader page found", enLeader !== null);
check("ES leader page found", esLeader !== null);
if (enLeader) run("pdftoppm", ["-png", "-r", "150", "-f", String(enLeader), "-l", String(enLeader), enFullPdf, path.join(SCRATCH, "en-leader")]);
if (esLeader) run("pdftoppm", ["-png", "-r", "150", "-f", String(esLeader), "-l", String(esLeader), esFullPdf, path.join(SCRATCH, "es-leader")]);

const passed = checks.filter(Boolean).length;
console.log(`\n${passed} passed, ${checks.length - passed} failed.`);
process.exit(passed === checks.length ? 0 : 1);
