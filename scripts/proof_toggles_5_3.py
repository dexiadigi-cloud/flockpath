"""Proof harness for PHOS-USE-IN-PACKS step 5.3 review toggles,
generation half.

Reuses the step 5.2 stub-model harness (scripts/proof_prompts_5_2.py)
against the same two bundles (GEN 5:1-3, live study.db bundle with
--dict-encyc, and the plain bundle without it), then checks the
draft carries the background note exactly where the toggle needs it.

Usage, from ~/workspace/flockpath:

    mkdir -p ~/workspace/phos-53-scratch
    FLOCKPATH_BACKEND=openrouter .venv/bin/python scripts/proof_toggles_5_3.py

Checks:
  1. Flag-on draft carries backgroundNote with the ISBE MALE excerpt
     for GEN 5:2 (the verse the 5.2 report shows carries one).
  2. Flag-off draft has no backgroundNote field at all.
  3. Flag-on draft is identical to the step 5.2 after-v2 draft
     except for the added backgroundNote field: 5.3 adds one
     field to the draft, nothing else.
  4. No collect rides any generated draft: prayer books are not
     in any bundle, so the prayer toggle has nothing to toggle.
"""

import json
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SCRATCH = Path.home() / "workspace" / "phos-53-scratch"
SCRATCH.mkdir(parents=True, exist_ok=True)

CHECKS = []


def check(name, ok, detail=""):
    CHECKS.append(ok)
    print(f"{'PASS' if ok else 'FAIL'}  {name}  {detail}")


def run_harness(bundle, prefix):
    env = dict(__import__("os").environ)
    env["FLOCKPATH_BACKEND"] = "openrouter"
    r = subprocess.run(
        [str(ROOT / ".venv" / "bin" / "python"),
         str(ROOT / "scripts" / "proof_prompts_5_2.py"),
         str(bundle), str(prefix)],
        cwd=str(ROOT), env=env, capture_output=True, text=True)
    if r.returncode != 0:
        print(r.stdout[-2000:])
        print(r.stderr[-2000:])
        raise SystemExit(f"harness failed for {bundle}: rc={r.returncode}")


def main():
    s52 = Path.home() / "workspace" / "phos-52-scratch"
    run_harness(s52 / "bundle-v2.json", SCRATCH / "v2")
    run_harness(s52 / "bundle-plain.json", SCRATCH / "plain")

    v2 = json.loads((SCRATCH / "v2.json").read_text(encoding="utf-8"))
    plain = json.loads((SCRATCH / "plain.json").read_text(encoding="utf-8"))
    after52 = json.loads((s52 / "after-v2.json").read_text(encoding="utf-8"))

    # 1. Flag-on draft carries the background note.
    note = v2.get("backgroundNote")
    check("flag-on draft carries backgroundNote", isinstance(note, dict))
    excerpts = (note or {}).get("excerpts", [])
    check("backgroundNote has exactly 1 excerpt (GEN 5:2 ISBE MALE)",
          len(excerpts) == 1,
          f"got {len(excerpts)}: {[e.get('headword') for e in excerpts]}")
    e = excerpts[0] if excerpts else {}
    check("excerpt is GEN 5:2 ISBE MALE",
          e.get("verse") == "GEN 5:2" and e.get("source") == "isbe"
          and e.get("headword") == "MALE",
          json.dumps(e)[:200])
    check("excerpt text present and capped",
          isinstance(e.get("excerpt"), str) and 0 < len(e["excerpt"]) <= 400,
          f"len={len(e.get('excerpt') or '')}")
    check("note source line states public domain",
          note.get("source") == "Background references are public domain.")

    # 2. Flag-off draft has no background note at all.
    check("flag-off draft has no backgroundNote field",
          "backgroundNote" not in plain)

    # 3. Only the one field was added vs the 5.2 draft.
    v2_minus = {k: v for k, v in v2.items() if k != "backgroundNote"}
    check("flag-on draft identical to 5.2 draft except backgroundNote",
          v2_minus == after52,
          f"diff keys: {sorted(set(v2_minus) ^ set(after52))}")

    # 4. No collect rides a generated draft.
    check("flag-on draft carries no collect", "collect" not in v2)
    check("flag-off draft carries no collect", "collect" not in plain)

    passed = sum(CHECKS)
    print(f"\n{passed} passed, {len(CHECKS) - passed} failed.")
    return 0 if passed == len(CHECKS) else 1


if __name__ == "__main__":
    raise SystemExit(main())
