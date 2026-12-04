#!/usr/bin/env python3
"""Proof for Phase A #23 (Phos fallback) and #24b (topics: null).

Dec 4, 2026. Run from ~/workspace/flockpath:
    PYTHONUNBUFFERED=1 python3 -u scripts/proof_phos_fallback_5_3.py

Drives the REAL generate_from_plan.main() in-process, with only
the slow/external steps stubbed:
  - ingest_book: returns a one-verse merged store (no store build).
  - run(): the Phos step raises RuntimeError, exactly as the real
    run() does on a failed command (Nov 5 v28 fix: stderr tail,
    not CalledProcessError). The section step writes a minimal
    draft; the expand step copies it to the expanded draft.
  - The hymn step runs for real (Hymn Desk matcher, if present).

Checks, each printed PASS / FAIL, exit non-zero on any FAIL:
  1. Phos failing with RuntimeError does NOT abort the job:
     main() returns 0, prints the existing "continuing without
     it" message, and the expanded draft is written.
  2. A plan with "topics": null completes the hymn step instead
     of raising TypeError on ",".join(...): main() returns 0
     and the expanded draft is written.

Nothing here touches a live pack or the verse stores: all
outputs are data/<tag>-* files under a proof tag, removed
afterwards, and the plan files live in /tmp.
"""
import io
import json
import sys
import tempfile
from contextlib import redirect_stdout
from pathlib import Path

FLOCKPATH = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(FLOCKPATH / "scripts"))

import generate_from_plan as gfp  # noqa: E402

FAILURES = []
CREATED = []  # data files to remove afterwards


def check(name, ok, detail=""):
    print(("PASS  " if ok else "FAIL  ") + name
          + (f" -- {detail}" if detail and not ok else ""))
    if not ok:
        FAILURES.append(name)


def make_plan(topics, tag):
    plan = {
        "passage": "Romans 8",
        "refs": ["ROM 8:28", "ROM 8:31", "ROM 8:32", "ROM 8:37", "ROM 8:38"],
        "angles": ["God works for good", "God for us", "God gave his Son",
                   "More than conquerors", "Nothing separates"],
        "topics": topics,
        "language": "en",
        "translation": "bsb",
    }
    plan_path = Path(tempfile.mktemp(suffix=".json"))
    plan_path.write_text(json.dumps(plan), encoding="utf-8")
    return plan_path


class StubRun:
    """Stand-in for generate_from_plan.run()."""

    def __init__(self):
        self.phos_failed = False

    def __call__(self, cmd):
        if any("phos_context.py" in a for a in cmd):
            # The real run() raises RuntimeError on failure.
            self.phos_failed = True
            raise RuntimeError("simulated phos failure: bundle DB unavailable")
        if any("generate_sections.py" in a for a in cmd):
            draft_path = next(a for a in cmd if a.endswith("-draft.json"))
            Path(draft_path).write_text(
                json.dumps({"id": "proof-draft", "status": "draft"}),
                encoding="utf-8")
            CREATED.append(Path(draft_path))
            return None
        if any("expand-draft.mjs" in a for a in cmd):
            draft_path, _, expanded_path = cmd[2], cmd[3], cmd[4]
            Path(expanded_path).write_text(
                Path(draft_path).read_text(encoding="utf-8"),
                encoding="utf-8")
            CREATED.append(Path(expanded_path))
            return None
        raise AssertionError(f"unexpected run() call: {' '.join(cmd)}")


def run_main(plan_path, tag):
    """Run the real main() with stubbed helpers; return (rc, output)."""
    stub = StubRun()
    real_run = gfp.run
    real_ingest = gfp.ingest_book
    gfp.run = stub
    gfp.ingest_book = lambda code, translation="bsb": {"ROM 8:28": "And we know that God works all things together for good."}
    old_argv = sys.argv
    sys.argv = ["generate_from_plan.py", str(plan_path), tag, "--no-lock"]
    buf = io.StringIO()
    try:
        with redirect_stdout(buf):
            rc = gfp.main()
    except Exception as exc:  # noqa: BLE001 - proof must report, not crash
        rc = f"{type(exc).__name__}: {exc}"
    finally:
        sys.argv = old_argv
        gfp.run = real_run
        gfp.ingest_book = real_ingest
    merged = FLOCKPATH / f"data/bsb-{tag}-merged.json"
    if merged.exists():
        CREATED.append(merged)
    return rc, buf.getvalue(), stub


def main():
    # Case 1: Phos fails, topics present.
    tag1 = "proof-phos-5-3a"
    plan1 = make_plan(["grace"], tag1)
    try:
        rc, out, stub = run_main(plan1, tag1)
        check("1a phos stub ran and raised RuntimeError", stub.phos_failed)
        check("1b job proceeds, not aborted (main returns 0)", rc == 0, f"rc={rc!r}")
        check("1c fallback message printed",
              "continuing without it" in out)
        expanded1 = FLOCKPATH / f"data/{tag1}-draft-expanded.json"
        check("1d expanded draft written", expanded1.exists())
    finally:
        plan1.unlink(missing_ok=True)

    # Case 2: plan carries "topics": null (hymn step must not TypeError).
    tag2 = "proof-phos-5-3b"
    plan2 = make_plan(None, tag2)
    try:
        rc, out, stub = run_main(plan2, tag2)
        check("2a topics:null completes hymn step, no TypeError (main returns 0)",
              rc == 0, f"rc={rc!r}")
        expanded2 = FLOCKPATH / f"data/{tag2}-draft-expanded.json"
        check("2b expanded draft written", expanded2.exists())
    finally:
        plan2.unlink(missing_ok=True)

    for path in CREATED:
        path.unlink(missing_ok=True)

    if FAILURES:
        print(f"FAILED: {len(FAILURES)} check(s): {', '.join(FAILURES)}")
        return 1
    print("All proof checks passed.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
