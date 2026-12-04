#!/usr/bin/env python3
"""Proof for PHOS-USE-IN-PACKS step 5.1 (Bundle v2 fields).

Dec 2, 2026. Run from ~/workspace/flockpath:
    python3 scripts/proof_bundle_v2.py

Checks, each printed PASS / FAIL, exit non-zero on any FAIL:
  1. Flag off is byte-identical to the pre-change baselines in
     ~/workspace/phos-v2-scratch/baseline/ (recorded Dec 2, 2026,
     before the edit, sha256 in the report).
  2. Flag on against the bundle DB (data/phos.db, no
     encyclopedias table): caps hold (<=3 dict / <=1 encyc per
     verse, excerpts <=401 chars), every entry attributed,
     ISBE never in the dictionary field, encyclopedia is
     ISBE-only, no Webster entry, no divine-pronoun or
     function-word headword.
  3. Flag on against the live study.db (has encyclopedias):
     a --topics Creed run takes its encyclopedia excerpt from
     the real encyclopedias table, not ISBE.
  4. PD gate, on a crafted minimal DB: a dictionary source with
     no Public Domain rights row and an encyclopedia source with
     CC BY rights never appear anywhere in the bundle, while PD
     sources do. ISBE routes to encyclopedia, never dictionary.
  5. Webster rule, unit level: a Webster-only headword returns
     nothing unless allow_webster is true, and Webster is dropped
     whenever a Bible dictionary has the headword.

Nothing here touches the live study.db, the bundle DB, or any
pack: all outputs go to ~/workspace/phos-v2-scratch/proof/.
"""
import json
import os
import sqlite3
import subprocess
import sys
from pathlib import Path

FLOCKPATH = Path(__file__).resolve().parent.parent
SCRATCH = Path.home() / "workspace" / "phos-v2-scratch"
BASELINE = SCRATCH / "baseline"
OUT = SCRATCH / "proof"
OUT.mkdir(parents=True, exist_ok=True)
sys.path.insert(0, str(FLOCKPATH / "scripts"))

import phos_context as pc  # noqa: E402

FAILURES = []


def check(name, ok, detail=""):
    print(("PASS  " if ok else "FAIL  ") + name
          + (f" -- {detail}" if detail and not ok else ""))
    if not ok:
        FAILURES.append(name)


def run_cli(refs, out_name, extra, db=None):
    env = dict(os.environ)
    if db:
        env["FLOCKPATH_PHOS_DB"] = str(db)
    out_path = OUT / out_name
    cmd = [sys.executable, str(FLOCKPATH / "scripts" / "phos_context.py"),
           refs, str(out_path)] + extra
    r = subprocess.run(cmd, capture_output=True, text=True,
                       cwd=FLOCKPATH, env=env)
    if r.returncode != 0:
        raise RuntimeError(f"phos_context failed: {r.stderr.strip()}")
    return json.loads(out_path.read_text(encoding="utf-8")), r.stdout


def all_entries(bundle, field):
    return [e for v in bundle["verses"] for e in v.get(field, [])]


# ---- 1. Flag off is byte-identical to the pre-change baselines ----
CASES = [
    ("PSA 23:1,PSA 23:2,PSA 23:3,PSA 23:4,PSA 23:6",
     "psa23-plain.json", ["--places", "--names"]),
    ("EXO 6:20", "exo620-plain.json", ["--places", "--names"]),
    ("JHN 3:16", "jhn316-plain.json", []),
    ("PSA 23:1,PSA 23:2,PSA 23:3,PSA 23:4,PSA 23:6",
     "psa23-topics.json", ["--places", "--names", "--topics", "forgiveness"]),
]
for refs, name, extra in CASES:
    bundle, _ = run_cli(refs, f"flagoff-{name}", extra)
    base = (BASELINE / name).read_bytes()
    mine = (OUT / f"flagoff-{name}").read_bytes()
    check(f"flag-off byte-identical: {name}", mine == base)
    check(f"flag-off has no v2 keys: {name}",
          all("dictionary" not in v and "encyclopedia" not in v
              for v in bundle["verses"]))

# ---- 2. Flag on against the bundle DB (no encyclopedias table) ----
bundle, log = run_cli(
    "EXO 6:20", "exo620-v2.json",
    ["--places", "--names", "--dict-encyc"])
d = all_entries(bundle, "dictionary")
e = all_entries(bundle, "encyclopedia")
check("exo620: dict cap <=3 per verse",
      all(len(v.get("dictionary", [])) <= 3 for v in bundle["verses"]),
      f"got {[len(v.get('dictionary', [])) for v in bundle['verses']]}")
check("exo620: encyc cap <=1 per verse",
      all(len(v.get("encyclopedia", [])) <= 1 for v in bundle["verses"]))
check("exo620: excerpts <=401 chars",
      all(len(x["excerpt"]) <= 401 for x in d + e))
check("exo620: every entry attributed (source + title)",
      all(x.get("source") and x.get("title") for x in d + e))
check("exo620: ISBE never in dictionary",
      all(x["source"] != "isbe" for x in d))
check("exo620: encyclopedia is ISBE-only on bundle DB",
      len(e) == 1 and e[0]["source"] == "isbe",
      f"got {[(x['headword'], x['source']) for x in e]}")
check("exo620: breadth first (3 distinct headwords)",
      len({x["headword"].lower() for x in d}) == 3,
      f"got {[(x['headword'], x['source']) for x in d]}")

bundle, _ = run_cli(
    "PSA 23:1,PSA 23:2,PSA 23:3,PSA 23:4,PSA 23:6", "psa23-v2.json",
    ["--places", "--names", "--dict-encyc"])
d = all_entries(bundle, "dictionary")
e = all_entries(bundle, "encyclopedia")
check("psa23: no Webster entries",
      all(x["source"] != "webster1913" for x in d + e),
      f"got {[(x['headword'], x['source']) for x in d + e]}")
check("psa23: no divine-pronoun / function-word headwords",
      all(x["headword"].lower() not in
          {"god", "lord", "his", "him", "your", "good", "all"}
          for x in d + e),
      f"got {[(x['headword'], x['source']) for x in d + e]}")
check("psa23: caps hold on every verse",
      all(len(v.get("dictionary", [])) <= 3
          and len(v.get("encyclopedia", [])) <= 1
          for v in bundle["verses"]))
check("psa23: excerpts <=401 chars",
      all(len(x["excerpt"]) <= 401 for x in d + e))
check("psa23: ISBE never in dictionary",
      all(x["source"] != "isbe" for x in d))

# ---- 3. Flag on against the live study.db (has encyclopedias) ----
live = Path.home() / "workspace" / "scripture-desk" / "data" / "study.db"
if live.is_file():
    bundle, _ = run_cli(
        "PSA 23:1", "psa23-live.json",
        ["--dict-encyc", "--topics", "Creed"], db=live)
    e = all_entries(bundle, "encyclopedia")
    check("live DB: encyclopedia comes from encyclopedias table",
          len(e) == 1 and e[0]["source"] != "isbe",
          f"got {[(x['headword'], x['source']) for x in e]}")
else:
    print("SKIP  live DB check: study.db not present")

# ---- 4. PD gate on a crafted minimal DB ----
TABLES = ("crossrefs", "commentaries", "interlinear_words", "lexicon",
          "devotionals", "sources", "dictionaries")
test_db = OUT / "pd-gate-test.db"
if test_db.exists():
    test_db.unlink()
src = sqlite3.connect(FLOCKPATH / "data" / "phos.db")
dst = sqlite3.connect(test_db)
for (name, sql) in src.execute(
        "SELECT name, sql FROM sqlite_master WHERE type='table'"
        " AND name IN (%s)" % ",".join("?" * len(TABLES)), TABLES):
    dst.execute(sql)
src.close()
# The bundle DB has no encyclopedias table (that is the gap this
# step documents), so take its schema from the live study.db,
# or fall back to the known shape.
live = Path.home() / "workspace" / "scripture-desk" / "data" / "study.db"
encyc_sql = None
if live.is_file():
    lcon = sqlite3.connect(live)
    row = lcon.execute(
        "SELECT sql FROM sqlite_master WHERE type='table'"
        " AND name='encyclopedias'").fetchone()
    lcon.close()
    encyc_sql = row[0] if row else None
dst.execute(encyc_sql or
            "CREATE TABLE encyclopedias (id INTEGER PRIMARY KEY,"
            " source_id TEXT NOT NULL, term TEXT NOT NULL, text TEXT NOT NULL)")
dst.executemany(
    "INSERT INTO sources (source_id, kind, title, rights, rights_basis,"
    " tradition, tradition_label, sensitivity) VALUES (?,?,?,?,?,?,?,?)",
    [
        ("easton", "dictionary", "Easton's Bible Dictionary",
         "Public Domain", "Public Domain by age.", None, None, "general"),
        ("bogus_dict", "dictionary", "Bogus Dictionary",
         "All Rights Reserved", "Copyrighted.", None, None, "general"),
        ("isbe", "dictionary", "International Standard Bible Encyclopedia",
         "Public Domain", "Public Domain by age.", None, None, "general"),
        ("schaff_herzog", "encyclopedia", "Schaff-Herzog",
         "Public Domain", "Public Domain by age.", None, None, "general"),
        ("bogus_encyc", "encyclopedia", "Bogus Encyclopedia",
         "CC BY 4.0", "CC BY 4.0, not public domain.",
         None, None, "general"),
        ("webster1913", "dictionary", "Webster 1913",
         "Public Domain", "Public Domain by age.", None, None, "secular"),
    ])
dst.executemany(
    "INSERT INTO dictionaries (source_id, term, text) VALUES (?,?,?)",
    [
        ("easton", "Aaron", "Aaron, the first high priest, brother of Moses."),
        ("bogus_dict", "Aaron", "BOGUS-DICT-MUST-NOT-APPEAR"),
        ("isbe", "Aaron", "ISBE Aaron background."),
        ("isbe", "Amram", "ISBE Amram background."),
    ])
dst.executemany(
    "INSERT INTO encyclopedias (source_id, term, text) VALUES (?,?,?)",
    [
        ("schaff_herzog", "Creed", "Schaff Creed article."),
        ("bogus_encyc", "Creed", "BOGUS-ENCYC-MUST-NOT-APPEAR"),
    ])
dst.commit()
dst.close()

bundle, _ = run_cli(
    "EXO 6:20", "pd-gate-topics.json",
    ["--dict-encyc", "--topics", "Creed"], db=test_db)
raw = (OUT / "pd-gate-topics.json").read_text(encoding="utf-8")
check("PD gate: non-PD dictionary source never appears",
      "bogus_dict" not in raw and "BOGUS-DICT" not in raw)
check("PD gate: CC BY encyclopedia source never appears",
      "bogus_encyc" not in raw and "BOGUS-ENCYC" not in raw)
d = all_entries(bundle, "dictionary")
e = all_entries(bundle, "encyclopedia")
check("PD gate: PD easton Aaron is in dictionary",
      any(x["source"] == "easton" and x["headword"] == "Aaron" for x in d),
      f"got {[(x['headword'], x['source']) for x in d]}")
check("PD gate: PD schaff Creed is in encyclopedia",
      any(x["source"] == "schaff_herzog" for x in e),
      f"got {[(x['headword'], x['source']) for x in e]}")
check("PD gate: ISBE never in dictionary (crafted DB)",
      all(x["source"] != "isbe" for x in d))

bundle, _ = run_cli(
    "EXO 6:20", "pd-gate-notopics.json", ["--dict-encyc"], db=test_db)
e = all_entries(bundle, "encyclopedia")
check("PD gate: ISBE fallback reaches encyclopedia without topics",
      len(e) == 1 and e[0]["source"] == "isbe",
      f"got {[(x['headword'], x['source']) for x in e]}")

# ---- 5. Webster rule, unit level ----
mem = sqlite3.connect(":memory:")
mem.row_factory = sqlite3.Row
mem.execute("CREATE TABLE dictionaries (source_id TEXT, term TEXT, text TEXT)")
mem.executemany(
    "INSERT INTO dictionaries VALUES (?,?,?)",
    [("webster1913", "Thou", "Webster Thou entry."),
     ("easton", "Aaron", "Easton Aaron entry."),
     ("webster1913", "Aaron", "Webster Aaron entry.")])
labels = {"webster1913": {"title": "Webster 1913"},
          "easton": {"title": "Easton's"}}
pd_ids = {"webster1913", "easton"}
got = pc._lookup_dictionary(mem, "Thou", pd_ids, labels,
                            allow_webster=False)
check("webster: Webster-only headword returns nothing when not allowed",
      got == [])
got = pc._lookup_dictionary(mem, "Thou", pd_ids, labels,
                            allow_webster=True)
check("webster: Webster-only headword returns when allowed",
      len(got) == 1 and got[0]["source"] == "webster1913")
got = pc._lookup_dictionary(mem, "Aaron", pd_ids, labels,
                            allow_webster=True)
check("webster: dropped when a Bible dictionary has the headword",
      len(got) == 1 and got[0]["source"] == "easton")

print()
if FAILURES:
    print(f"{len(FAILURES)} FAILURES: {FAILURES}")
    raise SystemExit(1)
print("ALL BUNDLE-V2 PROOF CHECKS PASSED")
