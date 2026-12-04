#!/usr/bin/env python3
"""Phase A #22 (quote tokeniser parity), Python side, Dec 4, 2026.

Reads the shared fixture test/fixtures/quote-cases.json and
runs scripts/rewrite_section.py's norm_words (and its
has_verbatim_run, end to end on the LORD's case) against
every case. The JS side runs the same fixture in
scripts/proof_phase_a_18_22.mjs; both sides must agree
on every case.

Run: python3 scripts/proof_quote_parity.py
"""
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))

import rewrite_section as rs

FIXTURE = ROOT / "test" / "fixtures" / "quote-cases.json"

n = 0


def check(name, fn):
    global n
    n += 1
    fn()
    print(f"PASS  {name}")


def main():
    cases = json.loads(FIXTURE.read_text(encoding="utf-8"))
    assert cases, "fixture is empty"
    for case in cases:
        name = f"#22 Python tokeniser {case['input']!r}"
        check(name, lambda c=case: _assert_eq(rs.norm_words(c["input"]), c["expected"], c["input"]))
    # End to end, through the real code path: the LORD's
    # case must read as a verbatim run on the Python side
    # exactly as it does on the JS side (checkQuality).
    verse = "The LORD's mercy is new every morning and his faithfulness never ends"
    paragraph = "We see the lord s mercy is new every morning when we wake. We pray with thanks."
    check("#22 end-to-end: has_verbatim_run sees the LORD's 8-word run",
          lambda: _assert_true(rs.has_verbatim_run(paragraph, verse)))
    # And the old divergence is gone: the apostrophe splits
    # the word instead of gluing it.
    check("#22 \"LORD's\" tokenises to lord + s, not lords",
          lambda: _assert_eq(rs.norm_words("The LORD's word"), ["the", "lord", "s", "word"], "LORD's"))
    print(f"\n{n} checks passed, 0 failed.")
    return 0


def _assert_eq(got, expected, label):
    assert got == expected, f"{label!r}: got {got!r}, expected {expected!r}"


def _assert_true(value):
    assert value, "expected True, got False"


if __name__ == "__main__":
    raise SystemExit(main())
