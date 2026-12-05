// Phase B items #10 (upload), #16 (OAuth Map — code unchanged,
// see live-flow evidence in the report), #26 (legacy path)
// proof, Dec 4, 2026.
//
// Checks:
//  (a) upload temp names use randomBytes(8) hex, not Date.now(),
//      and 1,000 names generated the same way are all unique;
//  (b) the route's own resolveSitePackages() (extracted verbatim
//      from app/api/upload/route.js and executed) resolves to a
//      real site-packages dir holding pypdf on this machine, and
//      falls back to the python3.12 path when no venv dir exists;
//  (c) buildPrompt / generateViaEndpoint are gone from
//      lib/generate.mjs and from the whole repo as live code
//      (one historical comment in scripts/generate_local.py is
//      allowed), and lib/generate.mjs still imports with
//      expandDraft + generateAndLock intact.
//
// Run: node scripts/proof_phase_b_upload_oauth_legacy.mjs
import assert from "node:assert/strict";
import { execSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
let n = 0;
let passed = 0;
function check(name, fn) {
  n += 1;
  fn();
  passed += 1;
  console.log(`PASS  ${name}`);
}

const routeSrc = readFileSync(path.join(ROOT, "app/api/upload/route.js"), "utf8");
const genSrc = readFileSync(path.join(ROOT, "lib/generate.mjs"), "utf8");

// --- (a) temp names: randomBytes, not Date.now() ---
check("(a1) upload route names the temp file with randomBytes(8).toString(\"hex\")", () => {
  assert.match(routeSrc, /randomBytes\(8\)\.toString\("hex"\)/);
  assert.match(routeSrc, /flockpath-upload-\$\{randomBytes\(8\)\.toString\("hex"\)\}\.pdf/);
});
check("(a2) no Date.now() temp name remains in the upload route code", () => {
  const codeOnly = routeSrc.split("\n").filter((l) => !l.trim().startsWith("//")).join("\n");
  assert.doesNotMatch(codeOnly, /Date\.now\(\)/);
});
check("(a3) 1,000 temp names generated the same way are all unique", () => {
  const names = new Set();
  for (let i = 0; i < 1000; i++) {
    names.add(`flockpath-upload-${randomBytes(8).toString("hex")}.pdf`);
  }
  assert.equal(names.size, 1000);
});

// --- (b) site-packages glob: execute the route's own function ---
// The route imports next/headers, so it cannot be imported in
// plain Node; instead the exported function text is taken verbatim
// from the route file and executed with real fs/path bindings.
const fnMatch = routeSrc.match(/export function resolveSitePackages[\s\S]*?\n\}/);
assert.ok(fnMatch, "resolveSitePackages not found in the upload route");
check("(b1) upload route derives site-packages by globbing .venv/lib/python*/site-packages", () => {
  assert.match(routeSrc, /\.venv", "lib"/);
  assert.match(routeSrc, /\/\^python\\d\+\\\.\\d\+\$\//);
  assert.doesNotMatch(routeSrc, /path\.join\(process\.cwd\(\), "\.venv", "lib", "python3\.12", "site-packages"\)/);
});
const resolveSitePackages = new Function(
  "path",
  "readdirSync",
  "existsSync",
  `${fnMatch[0].replace(/^export /, "")}\nreturn resolveSitePackages;`
)(path, readdirSync, existsSync);
check("(b2) resolveSitePackages() resolves to a real dir holding pypdf on this machine", () => {
  const dir = resolveSitePackages(ROOT);
  assert.ok(existsSync(dir), `resolved dir missing: ${dir}`);
  assert.ok(existsSync(path.join(dir, "pypdf")), `pypdf not in ${dir}`);
  console.log(`      resolved: ${dir}`);
});
check("(b3) resolveSitePackages() falls back to the python3.12 path with no venv", () => {
  const dir = resolveSitePackages(path.join(ROOT, "scripts")); // no .venv under scripts/
  assert.equal(dir, path.join(ROOT, "scripts", ".venv", "lib", "python3.12", "site-packages"));
});

// --- (c) legacy path deleted ---
check("(c1) buildPrompt / generateViaEndpoint are gone from lib/generate.mjs", () => {
  assert.doesNotMatch(genSrc, /buildPrompt/);
  assert.doesNotMatch(genSrc, /generateViaEndpoint/);
});
check("(c2) no live-code caller remains anywhere (lib, app, scripts, components)", () => {
  let out = "";
  try {
    out = execSync("grep -rn 'buildPrompt\\|generateViaEndpoint' lib app scripts components", { cwd: ROOT, encoding: "utf8" });
  } catch (e) {
    out = e.stdout || "";
  }
  const lines = out.split("\n").filter(Boolean)
    // This proof script itself names the deleted functions.
    .filter((l) => !l.includes("proof_phase_b_upload_oauth_legacy.mjs"));
  // Allowed: exactly one historical comment in scripts/generate_local.py
  // noting the former buildPrompt() wording was removed.
  const allowed = lines.filter((l) => l.includes("scripts/generate_local.py") && l.includes("former buildPrompt()"));
  const other = lines.filter((l) => !allowed.includes(l));
  assert.equal(other.length, 0, `unexpected references:\n${other.join("\n")}`);
  assert.equal(allowed.length, 1, `expected 1 historical comment, got ${allowed.length}`);
});
const gen = await import("../lib/generate.mjs");
check("(c3) lib/generate.mjs still imports; expandDraft + generateAndLock intact, legacy exports gone", () => {
  assert.equal(typeof gen.expandDraft, "function");
  assert.equal(typeof gen.generateAndLock, "function");
  assert.equal(gen.buildPrompt, undefined);
  assert.equal(gen.generateViaEndpoint, undefined);
});

console.log(`\n${passed}/${n} checks passed`);
if (passed !== n) process.exit(1);
