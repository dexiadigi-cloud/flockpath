#!/usr/bin/env python3
"""Proof for Phase A #24 (worker crashes).

Dec 4, 2026. Run from ~/workspace/flockpath:
    PYTHONUNBUFFERED=1 python3 -u scripts/proof_worker_guards_5_4.py

Drives the REAL generate_worker.run_job() in-process, with the
pipeline subprocess replaced by a fake Popen: it records whether
it was ever started and, on communicate(), writes the expanded
draft run_job expects. No model work runs; no server restarts.

Checks, each printed PASS / FAIL, exit non-zero on any FAIL:
  (a1) A job without email does not raise KeyError: run_job
       returns False with a clear "missing email" error and the
       pipeline is never launched (fail-fast validation).
  (a2) The draft write itself tolerates a missing email: a job
       whose email is lost mid-run (field deleted while the
       pipeline runs) still reaches ready_for_review, and the
       saved draft carries email "" -- the old job["email"]
       line raised KeyError here, after hours of generation.
  (c1) A job missing plan fails fast: returns False in under
       5 s, pipeline never launched, error names "plan".
  (c2) A job whose plan has no refs fails fast the same way,
       error names "refs".
  (c3) A job whose plan has refs [] fails fast the same way,
       error names "refs".

(The "topics": null hymn-step check lives in
scripts/proof_phos_fallback_5_3.py case 2, which drives the
real generate_from_plan.main() where that join sits.)

Job files live in /tmp; the expanded draft and the saved draft
go under data/ with a proof tag and are removed afterwards.
"""
import json
import shutil
import subprocess
import sys
import tempfile
import time
from pathlib import Path
from types import SimpleNamespace

FLOCKPATH = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(FLOCKPATH / "scripts"))

import generate_worker as gw  # noqa: E402

FAILURES = []
CREATED = []  # data files to remove afterwards
POPEN_CALLS = []


class FakePopen:
    """Stand-in for subprocess.Popen: never launches anything."""

    def __init__(self, args, **kwargs):
        POPEN_CALLS.append(list(args))
        self.returncode = 0
        self.pid = 99999
        self._tag = args[3]
        self._drop_email_job = kwargs.pop("_drop_email_job", None)

    def communicate(self, timeout=None):
        if self._drop_email_job is not None:
            # Simulate the email field going missing mid-run.
            self._drop_email_job.pop("email", None)
        expanded = FLOCKPATH / f"data/{self._tag}-draft-expanded.json"
        expanded.write_text(
            json.dumps({"id": "proof-draft", "status": "draft"}),
            encoding="utf-8")
        CREATED.append(expanded)
        return ("", "")


class GuardPopen(FakePopen):
    """Like FakePopen, but starting the pipeline is a test failure."""

    def __init__(self, args, **kwargs):
        POPEN_CALLS.append(list(args))
        raise AssertionError("pipeline Popen must not be called for this job")


def check(name, ok, detail=""):
    print(("PASS  " if ok else "FAIL  ") + name
          + (f" -- {detail}" if detail and not ok else ""))
    if not ok:
        FAILURES.append(name)


def run_job_guarded(job, popen_cls):
    """Run the real run_job with Popen swapped; return (ok, job, elapsed)."""
    tmp = Path(tempfile.mkdtemp(prefix="proof-worker-"))
    job_path = tmp / f"{job['id']}.json"
    job_path.write_text(json.dumps(job), encoding="utf-8")
    real_subprocess = gw.subprocess
    gw.subprocess = SimpleNamespace(
        Popen=popen_cls, PIPE="PIPE",
        TimeoutExpired=subprocess.TimeoutExpired)
    start = time.monotonic()
    try:
        ok = gw.run_job(job_path, job)
    except Exception as exc:  # noqa: BLE001 - proof must report, not crash
        ok = f"{type(exc).__name__}: {exc}"
    finally:
        elapsed = time.monotonic() - start
        gw.subprocess = real_subprocess
    saved = json.loads(job_path.read_text(encoding="utf-8"))
    shutil.rmtree(tmp, ignore_errors=True)
    return ok, saved, elapsed


def base_job(**overrides):
    job = {
        "id": "proof-5-4",
        "createdAt": "2026-12-04T00:00:00+00:00",
        "status": "queued",
        "email": "pastor@example.test",
        "plan": {"passage": "Romans 8",
                 "refs": ["ROM 8:28", "ROM 8:31", "ROM 8:32",
                          "ROM 8:37", "ROM 8:38"]},
    }
    job.update(overrides)
    return job


def main():
    # (a1) Job without email: no KeyError, fails fast, no pipeline.
    POPEN_CALLS.clear()
    job = base_job()
    del job["email"]
    ok, saved, elapsed = run_job_guarded(job, GuardPopen)
    check("a1 job without email raises no KeyError (returns False)",
          ok is False, f"returned {ok!r}")
    check("a1 job marked failed with a clear missing-email error",
          saved.get("status") == "failed" and "email" in saved.get("error", ""),
          f"status={saved.get('status')!r} error={saved.get('error')!r}")
    check("a1 pipeline never launched", not POPEN_CALLS)
    check("a1 fails fast (< 5 s)", elapsed < 5, f"{elapsed:.2f} s")

    # (a2) Email lost mid-run: draft write tolerates it (job.get).
    POPEN_CALLS.clear()
    job = base_job()
    real_subprocess = gw.subprocess
    tmp = Path(tempfile.mkdtemp(prefix="proof-worker-"))
    job_path = tmp / f"{job['id']}.json"
    job_path.write_text(json.dumps(job), encoding="utf-8")
    gw.subprocess = SimpleNamespace(
        Popen=lambda args, **kw: FakePopen(args, _drop_email_job=job, **kw),
        PIPE="PIPE", TimeoutExpired=subprocess.TimeoutExpired)
    try:
        ok = gw.run_job(job_path, job)
    except Exception as exc:  # noqa: BLE001
        ok = f"{type(exc).__name__}: {exc}"
    finally:
        gw.subprocess = real_subprocess
    saved = json.loads(job_path.read_text(encoding="utf-8"))
    shutil.rmtree(tmp, ignore_errors=True)
    draft_path = FLOCKPATH / "data/drafts/job-proof-5-4.json"
    draft = {}
    if draft_path.exists():
        draft = json.loads(draft_path.read_text(encoding="utf-8"))
        CREATED.append(draft_path)
    check("a2 email lost mid-run: no KeyError, job ready for review",
          ok is True and saved.get("status") == "ready_for_review",
          f"returned {ok!r} status={saved.get('status')!r}")
    check("a2 saved draft carries email \"\" (not a crash)",
          draft.get("email") == "", f"draft email={draft.get('email')!r}")

    # (c) Missing plan / refs fail fast, pipeline never launched.
    for label, job, field in [
        ("c1 job missing plan", base_job(plan=None), "plan"),
        ("c2 job plan without refs",
         base_job(plan={"passage": "Romans 8"}), "refs"),
        ("c3 job plan with refs []",
         base_job(plan={"passage": "Romans 8", "refs": []}), "refs"),
    ]:
        POPEN_CALLS.clear()
        if job.get("plan") is None:
            del job["plan"]
        ok, saved, elapsed = run_job_guarded(job, GuardPopen)
        check(f"{label}: returns False, no exception",
              ok is False, f"returned {ok!r}")
        check(f"{label}: error names {field!r}",
              saved.get("status") == "failed" and field in saved.get("error", ""),
              f"status={saved.get('status')!r} error={saved.get('error')!r}")
        check(f"{label}: pipeline never launched", not POPEN_CALLS)
        check(f"{label}: fails fast (< 5 s)", elapsed < 5, f"{elapsed:.2f} s")

    for path in CREATED:
        path.unlink(missing_ok=True)

    if FAILURES:
        print(f"FAILED: {len(FAILURES)} check(s): {', '.join(FAILURES)}")
        return 1
    print("All proof checks passed.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
