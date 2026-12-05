// Dec 4, 2026, Phase B #6 + #15: one shared verse-store
// loader for the three routes that rebuild the store from
// per-book files (lock, personal study, draft import). The
// copy-pasted rebuild blocks are gone; all three call this.
//
// Every reference is validated against the ref regex and
// its book code against BOOK_NAMES BEFORE any file path is
// built, so a crafted reference can never walk the path out
// of data/ (the old blocks interpolated the book token
// straight into the filename). The regex and the book list
// are the ones the import route already used: REF_RE from
// app/api/drafts/import/route.js, BOOK_NAMES from
// lib/refs.mjs. No new book list is invented.
//
// Throws an Error with code "VERSE_STORE" on an invalid ref,
// an unknown book, a missing store file, or a corrupt store
// file; callers turn that into their 400 with their own
// "Cannot verify this pack/draft" wording. Any other throw
// is not a loader error and keeps the caller's generic
// message. Behaviour for valid refs is unchanged: the same
// files, merged the same way, in the same order.
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { BOOK_NAMES } from "./refs.mjs";

const REF_RE = /^[A-Z0-9]+ \d+:\d+(-\d+)?$/;

function fail(detail) {
  const e = new Error(detail);
  e.code = "VERSE_STORE";
  throw e;
}

export function loadVerseStore(refs, translation = "bsb") {
  const tr = (translation === "rv1909" || translation === "spabes") ? translation : "bsb";
  const list = (refs ?? []).filter(Boolean).map((r) => String(r));
  for (const ref of list) {
    if (!REF_RE.test(ref)) fail(`bad reference ${ref}.`);
    const book = ref.split(" ")[0];
    if (!BOOK_NAMES[book]) fail(`unknown book in reference ${ref}.`);
  }
  const books = [...new Set(list.map((r) => r.split(" ")[0]))];
  const store = {};
  for (const book of books) {
    const f = path.join(process.cwd(), "data", `${tr}-${book}.json`);
    if (!existsSync(f)) fail(`no verse store for ${book}.`);
    let parsed;
    try {
      parsed = JSON.parse(readFileSync(f, "utf-8"));
    } catch {
      fail(`the verse store for ${book} is corrupt.`);
    }
    Object.assign(store, parsed);
  }
  return store;
}
