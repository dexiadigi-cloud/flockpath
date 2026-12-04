// Dec 4, 2026, Phase A #5 proof: rewrite hardening, live
// against a running server (the route reads its session from
// next/headers cookies, so it cannot be imported into plain
// node; this exercises the real POST /api/rewrite end to end).
//
// Usage: build and start the app first, then run:
//   node scripts/proof_phase_a_3_5.mjs http://localhost:3210
// Uses two throwaway accounts and one throwaway draft owned by
// account A, queues up to 5 rewrite jobs for A, then deletes
// every trace (rewrite-job files, draft file, pastor rows and
// sessions). Never touches other accounts' data, never runs
// the worker, and never clicks Approve and Lock.
//
// Proves: (a) draftId "../../../x" and "v48-sermon" are
// rejected 400; (b) a rewrite against another user's draft is
// rejected; (c) a body over 20,000 characters is rejected 400;
// (d) the 6th queued rewrite for one user is rejected 429.
// A valid rewrite (200) is the positive control.

import { randomBytes } from "node:crypto";
import { existsSync, unlinkSync, writeFileSync } from "node:fs";
import path from "node:path";

const BASE = (process.argv[2] || "http://localhost:3210").replace(/\/$/, "");
const ROOT = process.cwd();
const EMAIL_A = "proof-rewrite-a@example.church";
const EMAIL_B = "proof-rewrite-b@example.church";
const PASS = "proofrewrite123";

let passed = 0;
let failed = 0;
function check(name, ok, detail = "") {
  if (ok) { passed++; console.log(`PASS ${name}`); }
  else { failed++; console.log(`FAIL ${name}${detail ? ` - ${detail}` : ""}`); }
}

// --- tiny cookie jars, one per account ---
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
    body: JSON.stringify({ email, password: PASS, name: "Proof Rewrite", church: "Proof Church", denomination: "non-denominational" }),
  });
  return r.status === 200;
}

async function rewrite(client, fields) {
  return client.call("/api/rewrite", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      draftId: fields.draftId,
      day: fields.day ?? "Monday",
      body: fields.body ?? "God made the heavens and the earth, and it was good.",
      verseRef: fields.verseRef ?? "GEN 1:1",
      verseText: fields.verseText ?? "In the beginning God created the heavens and the earth.",
      language: "en",
    }),
  });
}

const draftId = `job-${randomBytes(8).toString("hex")}`;
const draftPath = path.join(ROOT, "data", "drafts", `${draftId}.json`);
const queuedIds = [];

async function cleanup() {
  for (const id of queuedIds) {
    for (const suffix of ["", "-result"]) {
      const f = path.join(ROOT, "data", "rewrite-jobs", `${id}${suffix}.json`);
      try { if (existsSync(f)) unlinkSync(f); } catch {}
    }
  }
  try { if (existsSync(draftPath)) unlinkSync(draftPath); } catch {}
  try {
    const { DatabaseSync } = await import("node:sqlite");
    const db = new DatabaseSync(path.join(ROOT, "data", "auth.db"));
    for (const em of [EMAIL_A, EMAIL_B]) {
      db.prepare("DELETE FROM sessions WHERE email = ?").run(em);
      db.prepare("DELETE FROM pastors WHERE email = ?").run(em);
    }
    db.close();
  } catch (e) { console.log(`WARN pastor cleanup: ${e.message}`); }
}

try {
  const a = jar();
  const b = jar();
  check("Sign in as account A", await signin(a, EMAIL_A));
  check("Sign in as account B", await signin(b, EMAIL_B));

  // One throwaway draft owned by A, in the production shape
  // (worker/import write id, jobId, email, draft).
  writeFileSync(draftPath, JSON.stringify({
    id: draftId, jobId: draftId.slice(4), email: EMAIL_A,
    pastorName: "Proof Rewrite", church: "Proof Church",
    createdAt: new Date().toISOString(),
    draft: { id: draftId, title: "Proof Draft", passage: "Genesis 1", status: "draft" },
  }, null, 1));
  check("Proof draft owned by A exists", existsSync(draftPath));

  // (a) Malformed draft ids are rejected 400.
  const traversal = await rewrite(a, { draftId: "../../../x" });
  check('(a) draftId "../../../x" rejected 400', traversal.status === 400, `got ${traversal.status}: ${traversal.text.slice(0, 120)}`);
  const legacy = await rewrite(a, { draftId: "v48-sermon" });
  check('(a) draftId "v48-sermon" rejected 400', legacy.status === 400, `got ${legacy.status}: ${legacy.text.slice(0, 120)}`);

  // (b) Another user's draft is rejected (404, same as
  // /api/drafts: missing and not-yours read alike).
  const cross = await rewrite(b, { draftId });
  check("(b) rewrite against another user's draft rejected", cross.status === 404, `got ${cross.status}: ${cross.text.slice(0, 120)}`);

  // (c) A body over 20,000 characters is rejected 400.
  const big = await rewrite(a, { draftId, body: "x".repeat(20001) });
  check("(c) body over 20,000 chars rejected 400", big.status === 400, `got ${big.status}: ${big.text.slice(0, 120)}`);

  // Positive control: a valid rewrite is accepted.
  const good = await rewrite(a, { draftId });
  check("Valid rewrite accepted 200", good.status === 200 && good.json?.ok === true, `got ${good.status}: ${good.text.slice(0, 120)}`);
  if (good.json?.id) queuedIds.push(good.json.id);

  // (d) Per-user queue cap: 5 queued is the max, the 6th
  // is rejected 429. The control above is job 1 of 5.
  let fifthOk = true;
  for (let i = 2; i <= 5; i++) {
    const r = await rewrite(a, { draftId, body: `Rewrite attempt ${i}: God made the heavens and the earth.` });
    if (r.status === 200 && r.json?.id) queuedIds.push(r.json.id);
    else { fifthOk = false; console.log(`  queue fill ${i} got ${r.status}: ${r.text.slice(0, 120)}`); }
  }
  check("(d) 5 queued rewrites accepted", fifthOk && queuedIds.length === 5, `queued ${queuedIds.length}`);
  const sixth = await rewrite(a, { draftId, body: "One too many: God made the heavens and the earth." });
  check("(d) 6th queued rewrite rejected 429", sixth.status === 429, `got ${sixth.status}: ${sixth.text.slice(0, 120)}`);
} finally {
  await cleanup();
}

console.log(`\n${passed} passed, ${failed} failed.`);
process.exit(failed ? 1 : 0);
