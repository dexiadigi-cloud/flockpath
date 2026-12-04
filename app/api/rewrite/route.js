import { cookies } from "next/headers";
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync, mkdirSync, readdirSync } from "node:fs";
import path from "node:path";
import { verifySession } from "../../../lib/auth.mjs";

// Nov 5, 2026, v32: Rewrite a section that quotes its verse
// verbatim. Jeremiah's request: when the review page flags an
// adult body for quoting its verse verbatim, the pastor should
// be able to click Rewrite and have the model rewrite just the
// offending paragraph(s) in its own words, instead of deleting
// a whole paragraph by hand (a large edit that defeats the
// purpose of the app). This route records a rewrite request
// and returns its id; it does NOT run the model inside a web
// request. scripts/generate_worker.py picks up queued rewrite
// requests, runs scripts/rewrite_section.py (about 2-3 minutes:
// model load plus one paraphrase call per offending paragraph),
// and writes the result next to the request. The review page
// polls GET until the result is done, then swaps the new body
// into the draft. The verse is never in the model prompt, so
// the model cannot quote it again from the prompt; the result
// is verified in code against the verse before it is returned.
const JOBS = path.join(process.cwd(), "data", "rewrite-jobs");
const DRAFTS = path.join(process.cwd(), "data", "drafts");

// Dec 4, 2026, Phase A #5: a rewrite draft id is a production
// draft id only: job- plus 16 lowercase hex chars. That is the
// only shape the generate worker (scripts/generate_worker.py,
// tag = "job-" + job id) and the drafts import route ever
// create. The three non-standard files in data/drafts
// (job-27b-sermon-v42, job-27b-topic-v42, job-glm-topic-v46c)
// are hand-made dev artifacts with no owner email, and no
// production path creates them, so they are rejected here
// rather than admitted. generated-genesis-1 is a pack-fixture
// id, never a draft id, so it is not an exception here either.
const DRAFT_ID_RE = /^job-[a-f0-9]{16}$/;
// Dec 4, 2026, Phase A #5: 20,000 characters per text field,
// so one request cannot queue an unbounded rewrite job.
const MAX_FIELD_CHARS = 20000;
// Dec 4, 2026, Phase A #5: at most 5 queued rewrite jobs per
// user. The worker picks queued jobs up within minutes, so 5
// is room for a pastor rewriting several flagged sections at
// once without letting one account flood the queue.
const MAX_QUEUED_PER_USER = 5;

function reqPath(id) {
  return path.join(JOBS, `${id}.json`);
}

function resultPath(id) {
  return path.join(JOBS, `${id}-result.json`);
}

function draftPath(id) {
  return path.join(DRAFTS, `${id}.json`);
}

function countQueuedFor(email) {
  if (!existsSync(JOBS)) return 0;
  let n = 0;
  for (const f of readdirSync(JOBS)) {
    if (!f.endsWith(".json") || f.endsWith("-result.json")) continue;
    try {
      const req = JSON.parse(readFileSync(path.join(JOBS, f), "utf-8"));
      if (req.email === email && req.status === "queued") n++;
    } catch { /* a corrupt job file is not a queued job */ }
  }
  return n;
}

export async function POST(request) {
  const store = await cookies();
  const s = verifySession(store.get("flockpath_session")?.value);
  if (!s) return Response.json({ ok: false, error: "Sign in first." }, { status: 401 });
  const body = await request.json().catch(() => ({}));
  const draftId = String(body.draftId ?? "").trim();
  const day = String(body.day ?? "").trim();
  const text = String(body.body ?? "").trim();
  const verseRef = String(body.verseRef ?? "").trim();
  const verseText = String(body.verseText ?? "").trim();
  // Nov 11, 2026, v53: the request carries its pack's
  // language, so a Spanish body is rewritten in Spanish.
  const _lang = String(body.language ?? "en").trim().toLowerCase();
  const language = _lang === "es" ? "es" : "en";
  if (!draftId) return Response.json({ ok: false, error: "A draft id is required." }, { status: 400 });
  if (!DRAFT_ID_RE.test(draftId)) return Response.json({ ok: false, error: "A valid draft id is required." }, { status: 400 });
  if (!day) return Response.json({ ok: false, error: "A day is required." }, { status: 400 });
  if (!text) return Response.json({ ok: false, error: "Nothing to rewrite." }, { status: 400 });
  if (!verseRef || !verseText) return Response.json({ ok: false, error: "The verse is required, so the rewrite can be verified against it." }, { status: 400 });
  for (const [name, value] of [["body", text], ["verseText", verseText], ["verseRef", verseRef], ["day", day]]) {
    if (value.length > MAX_FIELD_CHARS) return Response.json({ ok: false, error: `${name} is too long (max ${MAX_FIELD_CHARS} characters).` }, { status: 400 });
  }
  // The caller must own the draft. Missing, corrupt, or
  // another pastor's draft all read as "not found", the same
  // as app/api/drafts/route.js, so no existence is leaked.
  if (!existsSync(draftPath(draftId))) return Response.json({ ok: false, error: "Draft not found." }, { status: 404 });
  let record;
  try {
    record = JSON.parse(readFileSync(draftPath(draftId), "utf-8"));
  } catch {
    return Response.json({ ok: false, error: "Draft not found." }, { status: 404 });
  }
  if (record.email !== s.email) return Response.json({ ok: false, error: "Draft not found." }, { status: 404 });
  if (countQueuedFor(s.email) >= MAX_QUEUED_PER_USER) return Response.json({ ok: false, error: `Too many queued rewrites (max ${MAX_QUEUED_PER_USER}). Wait for one to finish and try again.` }, { status: 429 });
  mkdirSync(JOBS, { recursive: true });
  const id = randomBytes(8).toString("hex");
  const req = {
    id, status: "queued", createdAt: new Date().toISOString(),
    email: s.email, draftId, day, body: text, verseRef, verseText, language,
    note: "Rewrite recorded only. The worker rewrites the paragraph(s) that quote the verse, which takes about 2-3 minutes, and the review page picks up the result. Nothing in the draft changes until the pastor sees the new text.",
  };
  writeFileSync(reqPath(id), JSON.stringify(req, null, 1));
  return Response.json({ ok: true, id });
}

export async function GET(request) {
  const store = await cookies();
  const s = verifySession(store.get("flockpath_session")?.value);
  if (!s) return Response.json({ ok: false, error: "Sign in first." }, { status: 401 });
  const id = new URL(request.url).searchParams.get("id") ?? "";
  if (!/^[a-f0-9]{16}$/.test(id)) return Response.json({ ok: false, error: "Rewrite not found." }, { status: 404 });
  if (!existsSync(reqPath(id))) return Response.json({ ok: false, error: "Rewrite not found." }, { status: 404 });
  const req = JSON.parse(readFileSync(reqPath(id), "utf-8"));
  if (req.email !== s.email) return Response.json({ ok: false, error: "Rewrite not found." }, { status: 404 });
  if (existsSync(resultPath(id))) {
    try {
      const result = JSON.parse(readFileSync(resultPath(id), "utf-8"));
      return Response.json({ ok: true, status: "done", result });
    } catch { /* a corrupt result means not done yet */ }
  }
  return Response.json({ ok: true, status: req.status ?? "queued", result: null });
}
