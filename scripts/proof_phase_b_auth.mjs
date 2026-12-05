// Dec 4, 2026, Phase B auth proof: session purge (#8),
// sign-in generic message + password-first role check (#9),
// https-only Secure cookie (#17), async scrypt (#11), and
// narration streaming (#11, code-level + live download).
//
// Usage: build and start the app first, then run:
//   node scripts/proof_phase_b_auth.mjs http://localhost:3210
// Uses throwaway accounts only (created and deleted here),
// plus one sign-in as the existing demo account to check
// the http cookie and to download one existing narration
// WAV. No narration audio is generated. Never touches other
// accounts' data.
//
// Proves: (a) an expired session is purged on sign-in while
// a live one survives; (b) a wrong password returns the same
// generic message as a locked-out attempt, byte for byte;
// (c) a role mismatch is returned only after a correct
// password — a wrong password with the wrong role still gets
// the generic message; (d) the session cookie on an http
// sign-in carries no Secure flag; (e) async scrypt still
// verifies the existing demo password hash; (f) a password
// change through the async path still signs in; (g) the
// single-WAV route streams a real WAV live; (h) the zip
// route still returns a valid zip live; (i) data/auth.db is
// mode 600.

import { randomBytes, createHash, timingSafeEqual } from "node:crypto";
import { statSync } from "node:fs";
import path from "node:path";

const BASE = (process.argv[2] || "http://localhost:3210").replace(/\/$/, "");
const ROOT = process.cwd();
const GENERIC = "Wrong email or password.";
const DEMO_EMAIL = "demo-pastor@example.com";
const DEMO_PASS = "TestPass123";
const WAV_DRAFT = "job-aeda8ee12475b482";
const WAV_FILE = "monday-adult.wav";
const EMAIL_P = "proof-phaseb-pastor@example.church";
const EMAIL_X = "proof-phaseb-probe@example.church";
const EMAIL_LIVE = "proof-phaseb-live@example.church";
const PASS_P = "proofphaseb123";
const PASS_NEW = "proofphaseb456";

let passed = 0;
let failed = 0;
function check(name, ok, detail = "") {
  if (ok) { passed++; console.log(`PASS ${name}`); }
  else { failed++; console.log(`FAIL ${name}${detail ? ` - ${detail}` : ""}`); }
}

const auth = await import(path.join(ROOT, "lib", "auth.mjs"));
const { DatabaseSync } = await import("node:sqlite");
const dbPath = path.join(ROOT, "data", "auth.db");

function openDb() { return new DatabaseSync(dbPath); }

async function cleanup() {
  try {
    const db = openDb();
    for (const em of [EMAIL_P, EMAIL_X, EMAIL_LIVE]) {
      db.prepare("DELETE FROM sessions WHERE email = ?").run(em);
      db.prepare("DELETE FROM pastors WHERE email = ?").run(em);
    }
    db.close();
  } catch (e) { console.log(`WARN cleanup: ${e.message}`); }
}

async function signinError(email, password, role) {
  try {
    await auth.signInOrCreate({ email, password, name: "Proof PhaseB", church: "Proof Church", role });
    return null;
  } catch (e) { return e; }
}

// --- tiny cookie jar for the live checks ---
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
  return { status: res.status, text, json, headers: res.headers };
}

try {
  // (e) Async scrypt still verifies the existing demo hash.
  // The demo account's salt + hash predate this change, so
  // this proves the new async path reads the old format.
  const demo = openDb().prepare("SELECT salt, hash FROM pastors WHERE email = ?").get(DEMO_EMAIL);
  check("(e) demo account exists for the hash check", Boolean(demo));
  if (demo) {
    const attempt = await auth.hashPassword(DEMO_PASS, demo.salt);
    const a = Buffer.from(attempt, "hex"), b = Buffer.from(demo.hash, "hex");
    check("(e) async scrypt verifies the existing demo hash", a.length === b.length && timingSafeEqual(a, b));
  }

  // Source-level checks for the streaming + purge code.
  const { readFileSync } = await import("node:fs");
  const authSrc = readFileSync(path.join(ROOT, "lib", "auth.mjs"), "utf-8");
  check("lib/auth.mjs purges expired sessions", authSrc.includes("DELETE FROM sessions WHERE expiresAt < ?"));
  check("lib/auth.mjs has no sync scrypt left", !authSrc.includes("scryptSync"));
  check("lib/auth.mjs uses promisified scrypt", authSrc.includes("promisify(scrypt)"));
  check("lib/auth.mjs has no old wrong-password text", !authSrc.includes("Wrong password for that email."));
  check("lib/auth.mjs has no old lockout text", !authSrc.includes("Too many wrong passwords."));
  const wavSrc = readFileSync(path.join(ROOT, "app", "api", "narration", "[draftId]", "[file]", "route.js"), "utf-8");
  check("WAV route streams with createReadStream", wavSrc.includes("createReadStream"));
  check("WAV route no longer readFileSyncs the audio", !wavSrc.includes("readFileSync"));
  const zipSrc = readFileSync(path.join(ROOT, "app", "api", "narration", "[draftId]", "zip", "route.js"), "utf-8");
  check("Zip route reads WAVs one at a time (generator)", zipSrc.includes("function* readWavs"));
  check("Zip route no longer maps all WAVs up front", !zipSrc.includes("names.map((name)"));
  const signinSrc = readFileSync(path.join(ROOT, "app", "api", "signin", "route.js"), "utf-8");
  check("Sign-in route sets Secure only over https", signinSrc.includes('protocol === "https:"'));

  // (a) Expired sessions are purged on sign-in; live ones survive.
  const probeDb = openDb();
  const expiredHash = createHash("sha256").update(randomBytes(32)).digest("hex");
  const liveHash = createHash("sha256").update(randomBytes(32)).digest("hex");
  const now = Date.now();
  probeDb.prepare("INSERT INTO sessions (tokenHash, email, name, church, expiresAt) VALUES (?, ?, ?, ?, ?)")
    .run(expiredHash, EMAIL_X, "Probe", "Probe Church", now - 1000);
  probeDb.prepare("INSERT INTO sessions (tokenHash, email, name, church, expiresAt) VALUES (?, ?, ?, ?, ?)")
    .run(liveHash, EMAIL_X, "Probe", "Probe Church", now + 7 * 24 * 60 * 60 * 1000);
  probeDb.close();
  await auth.signInOrCreate({ email: EMAIL_P, password: PASS_P, name: "Proof PhaseB", church: "Proof Church", role: "pastor" });
  const afterDb = openDb();
  const expiredGone = afterDb.prepare("SELECT count(*) c FROM sessions WHERE tokenHash = ?").get(expiredHash).c === 0;
  const liveKept = afterDb.prepare("SELECT count(*) c FROM sessions WHERE tokenHash = ?").get(liveHash).c === 1;
  afterDb.close();
  check("(a) expired session purged on sign-in", expiredGone);
  check("(a) live session survives the purge", liveKept);

  // (b) Wrong password returns the generic message.
  const wrongErr = await signinError(EMAIL_P, "wrongpassword1", "pastor");
  check("(b) wrong password returns the generic message", wrongErr?.message === GENERIC, `got ${JSON.stringify(wrongErr?.message)}`);

  // (c) Role mismatch only after a correct password.
  const wrongRoleErr = await signinError(EMAIL_P, "wrongpassword1", "member");
  check("(c) wrong password + wrong role still generic (no role leak)", wrongRoleErr?.message === GENERIC, `got ${JSON.stringify(wrongRoleErr?.message)}`);
  const rightRoleErr = await signinError(EMAIL_P, PASS_P, "member");
  check("(c) correct password + wrong role returns the role message", rightRoleErr?.message === "This email is a pastor account. Sign in as a pastor, not as a member.", `got ${JSON.stringify(rightRoleErr?.message)}`);

  // (b, locked) Five wrong passwords lock the account; the
  // 5th and a correct password while locked return the same
  // generic text as a plain wrong password — no leak of
  // which condition fired. (Status still distinguishes:
  // 429 while locked, 401 otherwise; the pinned regression
  // suite asserts those statuses, so they are kept.)
  let fifthErr = null;
  for (let i = 0; i < 5; i++) fifthErr = await signinError(EMAIL_P, "wrongpassword1", "pastor");
  check("(b) 5th wrong password locks (429) with the generic message", fifthErr?.message === GENERIC && fifthErr?.status === 429, `got ${JSON.stringify(fifthErr?.message)} status ${fifthErr?.status}`);
  const lockedErr = await signinError(EMAIL_P, PASS_P, "pastor");
  check("(b) correct password while locked returns the generic message (429)", lockedErr?.message === GENERIC && lockedErr?.status === 429, `got ${JSON.stringify(lockedErr?.message)} status ${lockedErr?.status}`);
  check("(b) locked-out message is byte-identical to the wrong-password message", lockedErr?.message === wrongErr?.message);

  // (f) Async reset clears the lockout; async password
  // change signs in with the new password.
  await auth.resetPassword(EMAIL_P, PASS_P);
  const afterReset = await auth.signInOrCreate({ email: EMAIL_P, password: PASS_P, name: "Proof PhaseB", church: "Proof Church", role: "pastor" });
  check("(f) sign-in works after async reset clears the lockout", Boolean(afterReset?.token));
  await auth.changePassword(EMAIL_P, PASS_P, PASS_NEW);
  const afterChange = await auth.signInOrCreate({ email: EMAIL_P, password: PASS_NEW, name: "Proof PhaseB", church: "Proof Church", role: "pastor" });
  check("(f) sign-in works with the changed password (async changePassword)", Boolean(afterChange?.token));
  const oldPassErr = await signinError(EMAIL_P, PASS_P, "pastor");
  check("(f) old password no longer works after the change", oldPassErr?.message === GENERIC);

  // Unknown email: sign-in creates the account in this app,
  // so there is no unknown-email failure message to leak
  // through — a fresh email signs up instead of erroring.
  const fresh = await auth.signInOrCreate({ email: EMAIL_LIVE, password: PASS_P, name: "Proof Live", church: "Proof Church", role: "pastor" });
  check("unknown email signs up (no existence-oracle failure)", Boolean(fresh?.token));

  // (i) data/auth.db is mode 600 (getDb chmods it on open).
  const mode = statSync(dbPath).mode & 0o777;
  check("(i) data/auth.db is mode 600", mode === 0o600, `got ${mode.toString(8)}`);

  // ---- live server checks ----
  // (d) http sign-in: 200, and the session cookie has no
  // Secure flag (localhost http must keep working).
  const demoRes = await fetch(`${BASE}/api/signin`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: DEMO_EMAIL, password: DEMO_PASS, name: "Demo Pastor", church: "Demo Church", role: "pastor" }),
    redirect: "manual",
  });
  const setCookie = demoRes.headers.get("set-cookie") || "";
  check("(d) demo sign-in over http succeeds", demoRes.status === 200, `got ${demoRes.status}`);
  check("(d) http session cookie has no Secure flag", demoRes.status === 200 && !/(^|;\s*)secure(;|$)/i.test(setCookie), `set-cookie: ${setCookie.slice(0, 160)}`);
  check("(d) http session cookie is still HttpOnly", /httponly/i.test(setCookie));
  if (setCookie) cookie = setCookie.split(";")[0];

  // Wrong password over http: same generic message, 401.
  const liveWrong = await call("/api/signin", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: EMAIL_LIVE, password: "wrongpassword1", name: "Proof Live", church: "Proof Church", role: "pastor" }),
  });
  check("live wrong password is 401 with the generic message", liveWrong.status === 401 && liveWrong.json?.error === GENERIC, `got ${liveWrong.status}: ${liveWrong.text.slice(0, 120)}`);

  // (g) Live download of one existing WAV through the
  // streamed route (demo account owns this draft).
  const wavRes = await fetch(`${BASE}/api/narration/${WAV_DRAFT}/${WAV_FILE}`, { headers: { Cookie: cookie }, redirect: "manual" });
  const wavBuf = Buffer.from(await wavRes.arrayBuffer());
  check("(g) live WAV download succeeds", wavRes.status === 200, `got ${wavRes.status}`);
  check("(g) WAV content-type is audio/wav", wavRes.headers.get("content-type") === "audio/wav", `got ${wavRes.headers.get("content-type")}`);
  check("(g) WAV content-length matches the body", Number(wavRes.headers.get("content-length")) === wavBuf.length && wavBuf.length > 0, `length header ${wavRes.headers.get("content-length")} body ${wavBuf.length}`);
  check("(g) WAV body is a real RIFF file", wavBuf.subarray(0, 4).toString("ascii") === "RIFF");

  // (h) Live zip download still returns a valid zip.
  const zipRes = await fetch(`${BASE}/api/narration/${WAV_DRAFT}/zip`, { headers: { Cookie: cookie }, redirect: "manual" });
  const zipBuf = Buffer.from(await zipRes.arrayBuffer());
  check("(h) live zip download succeeds", zipRes.status === 200, `got ${zipRes.status}`);
  check("(h) zip content-type is application/zip", zipRes.headers.get("content-type") === "application/zip", `got ${zipRes.headers.get("content-type")}`);
  check("(h) zip body starts with the PK signature", zipBuf.subarray(0, 4).toString("ascii") === "PK\u0003\u0004");
  check("(h) zip content-length matches the body", Number(zipRes.headers.get("content-length")) === zipBuf.length && zipBuf.length > 0, `length header ${zipRes.headers.get("content-length")} body ${zipBuf.length}`);
} finally {
  await cleanup();
}

console.log(`\n${passed} passed, ${failed} failed.`);
process.exit(failed ? 1 : 0);
