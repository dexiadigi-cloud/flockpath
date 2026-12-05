// Dec 4, 2026, Phase B proof: route hardening (#4, #6+#15,
// #7, #12), live against a running server (the routes read
// their session from next/headers cookies, so they cannot be
// imported into plain node; loadVerseStore is exercised
// in-process, since it is plain node).
//
// Usage: build and start the app first, then run:
//   node scripts/proof_phase_b_routes.mjs http://localhost:3210
// Uses one throwaway account, throwaway draft files, and a
// temporarily corrupted library (backed up and restored with
// an md5 check). Cleans up every trace: draft files, review
// log lines, pastor row and sessions, /api/me fields
// restored to their pre-proof values. Never touches other
// accounts' data, never runs the worker, never locks a pack.
//
// Proves:
//  #4 (a) a corrupt draft file does not break the drafts
//      listing (dashboard renders, valid draft still listed);
//      a corrupt single draft reads 404, not 500.
//  #4 (b) a corrupt library still 500s on /api/packs and on
//      /api/packs/pdf-file (not an empty list, not a 404
//      page); the healthy library is restored byte-identical.
//  #6+#15 (c) loadVerseStore accepts a normal ref and
//      rejects a traversal book code, an unknown book, and a
//      malformed ref, all before any path is built.
//  #7 (d) /api/me applies two fields in one request, and a
//      single-field request still works without clobbering
//      the other field.
//  #12 (e) /api/review-log rejects a bad draftId (and a
//      missing one) with 400, and truncates an over-long
//      serialised line to 4096 chars, still one line.

import { randomBytes, createHash } from "node:crypto";
import { existsSync, unlinkSync, writeFileSync, readFileSync, copyFileSync, statSync, truncateSync } from "node:fs";
import path from "node:path";

const BASE = (process.argv[2] || "http://localhost:3210").replace(/\/$/, "");
const ROOT = process.cwd();
const EMAIL = "proof-phaseb@example.church";
const PASS = "proofphaseb123";

let passed = 0;
let failed = 0;
function check(name, ok, detail = "") {
  if (ok) { passed++; console.log(`PASS ${name}`); }
  else { failed++; console.log(`FAIL ${name}${detail ? ` - ${detail}` : ""}`); }
}

function md5(file) {
  return createHash("md5").update(readFileSync(file)).digest("hex");
}

// --- tiny cookie jar ---
function jar() {
  let cookie = "";
  async function call(p, opts = {}) {
    const res = await fetch(`${BASE}${p}`, {
      ...opts,
      headers: { ...(opts.headers || {}), ...(cookie ? { Cookie: cookie } : {}) },
      redirect: "manual",
    });
    const set = res.headers.get("set-cookie");
    if (set) cookie = set.split(";")[0];
    const text = await res.text();
    let json = null;
    try { json = JSON.parse(text); } catch {}
    return { status: res.status, text, json };
  }
  return { call };
}

async function signin(client, email) {
  const r = await client.call("/api/signin", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password: PASS, name: "Proof Phase B", church: "Proof Church", denomination: "non-denominational" }),
  });
  return r.status === 200;
}

const draftId = `job-${randomBytes(8).toString("hex")}`;
const corruptId = `job-${randomBytes(8).toString("hex")}`;
const draftPath = path.join(ROOT, "data", "drafts", `${draftId}.json`);
const corruptDraftPath = path.join(ROOT, "data", "drafts", `${corruptId}.json`);
const corruptLoosePath = path.join(ROOT, "data", "drafts", "corrupt-proof-phaseb.json");
const libraryPath = path.join(ROOT, "data", "packs-library.json");
const libraryBak = `${libraryPath}.proof-phaseb-bak`;
const reviewLogDir = path.join(ROOT, "data", "logs");
const today = new Date(new Date().getTime() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);
const reviewLogPath = path.join(reviewLogDir, `review-${today}.log`);
let reviewLogExisted = false;
let reviewLogSize = 0;
let libraryExisted = false;
let libraryMd5 = null;
let meBefore = null;

async function cleanup() {
  for (const f of [draftPath, corruptDraftPath, corruptLoosePath]) {
    try { if (existsSync(f)) unlinkSync(f); } catch {}
  }
  try {
    if (libraryExisted && existsSync(libraryBak)) {
      copyFileSync(libraryBak, libraryPath);
      unlinkSync(libraryBak);
    } else if (!libraryExisted && existsSync(libraryPath)) {
      unlinkSync(libraryPath);
    }
  } catch (e) { console.log(`WARN library restore: ${e.message}`); }
  try {
    if (existsSync(reviewLogPath)) {
      if (reviewLogExisted) truncateSync(reviewLogPath, reviewLogSize);
      else unlinkSync(reviewLogPath);
    }
  } catch (e) { console.log(`WARN review-log restore: ${e.message}`); }
  try {
    const { DatabaseSync } = await import("node:sqlite");
    const db = new DatabaseSync(path.join(ROOT, "data", "auth.db"));
    db.prepare("DELETE FROM sessions WHERE email = ?").run(EMAIL);
    db.prepare("DELETE FROM pastors WHERE email = ?").run(EMAIL);
    db.close();
  } catch (e) { console.log(`WARN pastor cleanup: ${e.message}`); }
}

try {
  const a = jar();
  check("Sign in as proof account", await signin(a, EMAIL));

  // Record the pastor's pre-proof /api/me values, so the
  // two-field test can restore exactly what was there.
  const me0 = await a.call("/api/me");
  meBefore = { denomination: me0.json?.denomination ?? "non-denominational", appLanguage: me0.json?.appLanguage ?? "en" };
  check("Read pre-proof /api/me values", me0.status === 200 && !!me0.json?.email, `got ${me0.status}`);

  // --- #4 fixtures: one valid draft, two corrupt files ---
  writeFileSync(draftPath, JSON.stringify({
    id: draftId, jobId: draftId.slice(4), email: EMAIL,
    pastorName: "Proof Phase B", church: "Proof Church",
    createdAt: new Date().toISOString(),
    draft: { id: draftId, title: "Proof Phase B Draft", passage: "Genesis 1", status: "draft" },
  }, null, 1));
  writeFileSync(corruptDraftPath, "{ this is not json, it is broken");
  writeFileSync(corruptLoosePath, "{ also not json");
  check("Proof draft fixtures exist", existsSync(draftPath) && existsSync(corruptDraftPath) && existsSync(corruptLoosePath));

  // (a) The listing survives the corrupt files: the
  // dashboard renders 200 and still lists the valid draft.
  const dash = await a.call("/");
  check("#4 (a) dashboard renders with corrupt draft files present", dash.status === 200, `got ${dash.status}`);
  check("#4 (a) valid draft still listed", dash.text.includes("Proof Phase B Draft"));

  // A corrupt single draft reads 404, not 500; the valid
  // draft still reads 200 (positive control).
  const corruptOne = await a.call(`/api/drafts?id=${corruptId}`);
  check("#4 (a) corrupt single draft reads 404, not 500", corruptOne.status === 404, `got ${corruptOne.status}`);
  const validOne = await a.call(`/api/drafts?id=${draftId}`);
  check("#4 (a) valid draft still reads 200", validOne.status === 200 && validOne.json?.ok === true, `got ${validOne.status}`);

  // --- #4 (b): corrupt library must 500, not empty/404 ---
  libraryExisted = existsSync(libraryPath);
  if (libraryExisted) {
    libraryMd5 = md5(libraryPath);
    copyFileSync(libraryPath, libraryBak);
  }
  writeFileSync(libraryPath, "{ corrupt library, not json");
  const packsBad = await a.call("/api/packs");
  check("#4 (b) corrupt library: /api/packs 500s", packsBad.status === 500, `got ${packsBad.status}`);
  const pdfBad = await a.call(`/api/packs/pdf-file?id=${draftId}`);
  check("#4 (b) corrupt library: pdf-file 500s", pdfBad.status === 500, `got ${pdfBad.status}`);
  if (libraryExisted) {
    copyFileSync(libraryBak, libraryPath);
    check("#4 (b) library restored byte-identical", md5(libraryPath) === libraryMd5);
  } else {
    unlinkSync(libraryPath);
    check("#4 (b) library absent before, removed again", !existsSync(libraryPath));
  }
  const packsOk = await a.call("/api/packs");
  check("#4 (b) healthy library: /api/packs 200", packsOk.status === 200 && packsOk.json?.ok === true, `got ${packsOk.status}`);
  const pdfOk = await a.call(`/api/packs/pdf-file?id=${draftId}`);
  check("#4 (b) healthy library: pdf-file for unknown pack is 404, not 500", pdfOk.status === 404, `got ${pdfOk.status}`);

  // --- #6+#15: loadVerseStore, in-process ---
  const { loadVerseStore } = await import("../lib/loadVerseStore.mjs");
  let store = null;
  try { store = loadVerseStore(["GEN 1:1", "JHN 3:16"], "bsb"); } catch (e) { console.log(`  loadVerseStore valid refs threw: ${e.message}`); }
  check("#6+#15 (c) loadVerseStore accepts normal refs", !!store && typeof store["GEN 1:1"] === "string" && store["GEN 1:1"].startsWith("In the beginning") && typeof store["JHN 3:16"] === "string");
  let threwTraversal = false;
  try { loadVerseStore(["a/../../package.json 1:1"], "bsb"); } catch (e) { threwTraversal = e.code === "VERSE_STORE"; }
  check('#6+#15 (c) loadVerseStore rejects book code "a/../../package.json"', threwTraversal);
  let threwUnknown = false;
  try { loadVerseStore(["XXX 1:1"], "bsb"); } catch (e) { threwUnknown = e.code === "VERSE_STORE"; }
  check('#6+#15 (c) loadVerseStore rejects unknown book "XXX 1:1"', threwUnknown);
  let threwBadRef = false;
  try { loadVerseStore(["not a ref"], "bsb"); } catch (e) { threwBadRef = e.code === "VERSE_STORE"; }
  check('#6+#15 (c) loadVerseStore rejects malformed ref "not a ref"', threwBadRef);

  // --- #7: /api/me applies every provided field ---
  const two = await a.call("/api/me", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ denomination: "baptist", appLanguage: "es" }),
  });
  check("#7 (d) /api/me two-field POST returns 200", two.status === 200 && two.json?.ok === true, `got ${two.status}: ${two.text.slice(0, 120)}`);
  const meAfterTwo = await a.call("/api/me");
  check("#7 (d) both fields applied in one request", meAfterTwo.json?.denomination === "baptist" && meAfterTwo.json?.appLanguage === "es", `got denomination=${meAfterTwo.json?.denomination} appLanguage=${meAfterTwo.json?.appLanguage}`);
  // A single-field request still works and does not clobber
  // the other field.
  const one = await a.call("/api/me", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ appLanguage: meBefore.appLanguage }),
  });
  const meAfterOne = await a.call("/api/me");
  check("#7 (d) single-field POST works, other field untouched", one.status === 200 && meAfterOne.json?.appLanguage === meBefore.appLanguage && meAfterOne.json?.denomination === "baptist", `got ${one.status}: denomination=${meAfterOne.json?.denomination} appLanguage=${meAfterOne.json?.appLanguage}`);
  const restore = await a.call("/api/me", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ denomination: meBefore.denomination }),
  });
  const meRestored = await a.call("/api/me");
  check("#7 (d) pre-proof values restored", restore.status === 200 && meRestored.json?.denomination === meBefore.denomination && meRestored.json?.appLanguage === meBefore.appLanguage, `got denomination=${meRestored.json?.denomination} appLanguage=${meRestored.json?.appLanguage}`);

  // --- #12: review-log ---
  reviewLogExisted = existsSync(reviewLogPath);
  reviewLogSize = reviewLogExisted ? statSync(reviewLogPath).size : 0;
  const badId = await a.call("/api/review-log", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ draftId: "v48-sermon", scripture: {}, quality: {} }),
  });
  check('#12 (e) review-log rejects draftId "v48-sermon" with 400', badId.status === 400, `got ${badId.status}`);
  const nullId = await a.call("/api/review-log", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ draftId: null, scripture: {}, quality: {} }),
  });
  check("#12 (e) review-log rejects a missing draftId with 400", nullId.status === 400, `got ${nullId.status}`);
  const small = await a.call("/api/review-log", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ draftId, scripture: { ok: true }, quality: { ok: true, issues: [] } }),
  });
  check("#12 (e) review-log accepts a valid small line", small.status === 200 && small.json?.ok === true, `got ${small.status}: ${small.text.slice(0, 120)}`);
  const huge = await a.call("/api/review-log", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ draftId, scripture: { ok: true }, quality: { ok: false, issues: ["x".repeat(10000)] } }),
  });
  check("#12 (e) review-log accepts an over-long line", huge.status === 200 && huge.json?.ok === true, `got ${huge.status}`);
  const logText = readFileSync(reviewLogPath, "utf-8");
  const proofLines = logText.split("\n").filter((l) => l.includes(draftId));
  check("#12 (e) two proof lines logged, each one line", proofLines.length === 2, `got ${proofLines.length}`);
  check("#12 (e) over-long line truncated to 4096 chars", proofLines.every((l) => l.length <= 4096) && proofLines.some((l) => l.length === 4096), `lengths ${proofLines.map((l) => l.length).join(", ")}`);
} finally {
  await cleanup();
}

console.log(`\n${passed} passed, ${failed} failed.`);
process.exit(failed ? 1 : 0);
