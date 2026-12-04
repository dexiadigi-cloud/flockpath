#!/usr/bin/env python3
"""Build the trimmed Phos database for the Mac test package.

Copies only the tables the Flockpath app actually queries
(sources, crossrefs, commentaries, interlinear_words, lexicon,
devotionals, dictionaries, plus the Viz.Bible tables places,
place_verses, proper_names, proper_name_verses,
morphology_codes_hebrew, morphology_codes_greek,
topics_openbible, plus encyclopedias (added Dec 3, 2026, for the
5.1 encyclopedia field: only rows whose source has a Public Domain
rights basis in the sources table, the same PD gate phos_context.py
uses in code) from the full study.db, with their
schema and indexes, then vacuums. The app reads this file as
data/phos.db, so the Mac package never needs the full Phos
database or the VM's workspace path.

TABLES must match scripts/build_bundle_vizbible.py TABLES
exactly (15 tables, Dec 3, 2026: 14 + encyclopedias).
Rashi exclusion (Nov 18 user decision, mirrored from the
working builder): Rashi on Genesis (source_id rashi_genesis,
1,027 commentary rows, sensitivity "context-only") is NOT in
any Flockpath bundle, so commentaries and sources are copied
with WHERE source_id != 'rashi_genesis' and their row counts
are checked against full-minus-Rashi, not full.
Usage: python3 mac-package/build-phos-db.py [output-path]
Default output: output/mac-packages/phos.db
Re-measuring note (Nov 3, 2026): the trimmed file must be
rebuilt whenever Phos gains tables the app queries, and the
bundle outputs must be diffed against the full database
before any package ships with it.
"""
import sqlite3
import sys
from pathlib import Path

TABLES = ["sources", "crossrefs", "commentaries",
          "interlinear_words", "lexicon", "devotionals", "dictionaries",
          "encyclopedias",
          "places", "place_verses", "proper_names", "proper_name_verses",
          "morphology_codes_hebrew", "morphology_codes_greek",
          "topics_openbible"]
SRC = Path.home() / "workspace" / "scripture-desk" / "data" / "study.db"
DST = Path(sys.argv[1]) if len(sys.argv) > 1 else Path("output/mac-packages/phos.db")

if not SRC.is_file():
    raise SystemExit(f"Source database not found: {SRC}")
DST.parent.mkdir(parents=True, exist_ok=True)
if DST.exists():
    DST.unlink()

src = sqlite3.connect(f"file:{SRC}?mode=ro", uri=True)
schema = src.execute(
    "SELECT type, name, sql FROM sqlite_master "
    "WHERE sql NOT NULL AND name NOT LIKE 'sqlite_%' "
    "ORDER BY CASE WHEN type = 'table' THEN 0 ELSE 1 END, name").fetchall()
dst = sqlite3.connect(DST)
dst.execute(f"ATTACH '{SRC}' AS src")
kept = []
for typ, name, sql in schema:
    if typ == "table" and name in TABLES:
        dst.execute(sql)
        kept.append(name)
    elif typ == "index":
        owner = src.execute(
            "SELECT tbl_name FROM sqlite_master WHERE type='index' AND name=?",
            (name,)).fetchone()
        if owner and owner[0] in TABLES:
            dst.execute(sql)
for table in TABLES:
    if table in ("commentaries", "sources"):
        dst.execute(
            f"INSERT INTO {table} SELECT * FROM src.{table} "
            "WHERE source_id != 'rashi_genesis'")
    elif table == "encyclopedias":
        # PD gate (Dec 3, 2026): only rows whose source carries a
        # Public Domain rights basis, same gate phos_context.py
        # enforces in code. All 35 encyclopedia sources are PD
        # today, so this copies the full table; the filter is the
        # guard for future non-PD additions.
        dst.execute(
            "INSERT INTO encyclopedias SELECT * FROM src.encyclopedias "
            "WHERE source_id IN (SELECT source_id FROM src.sources "
            "WHERE rights = 'Public Domain')")
    else:
        dst.execute(f"INSERT INTO {table} SELECT * FROM src.{table}")
dst.commit()
dst.execute("VACUUM")
dst.commit()
print("tables:", ", ".join(kept))
for table in TABLES:
    full = src.execute(f"SELECT COUNT(*) FROM {table}").fetchone()[0]
    trim = dst.execute(f"SELECT COUNT(*) FROM {table}").fetchone()[0]
    if table in ("commentaries", "sources"):
        rashi = src.execute(
            f"SELECT COUNT(*) FROM {table} "
            "WHERE source_id = 'rashi_genesis'").fetchone()[0]
        want = full - rashi
    elif table == "encyclopedias":
        want = src.execute(
            "SELECT COUNT(*) FROM encyclopedias WHERE source_id IN "
            "(SELECT source_id FROM sources "
            "WHERE rights = 'Public Domain')").fetchone()[0]
    else:
        want = full
    status = "OK" if trim == want else "MISMATCH"
    print(f"{table}: full={full} trimmed={trim} want={want} {status}")
    assert trim == want, f"row count mismatch on {table}"
integrity = dst.execute("PRAGMA integrity_check").fetchone()[0]
print("integrity:", integrity)
assert integrity == "ok"
print(f"wrote {DST} ({DST.stat().st_size:,} bytes)")
