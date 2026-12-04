// Step 7.5 Phase D, step 2: JS port of scripts/extract_refs.py,
// for the app's input front door. Same rules, same book map,
// so the app and the script agree on what was found:
// regex extraction only, a range is one passage unit (never
// expanded), chapter-only is a chapter note not a day verse,
// dedupe in first-seen order, topic alone returns no refs
// and says so, a plan under dayCount refs is incomplete and asks
// for more verses, never padded.
// Nov 11, 2026, v53: Spanish aliases too, in folded
// (unaccented) form, matched against folded input, so
// "Génesis 1:1", "Genesis 1:1", "San Mateo 6:14", and
// "Mateo 6:14" all extract. Bare "juan" means the Gospel
// of John (the epistles always carry their number);
// bare "pedro" and "timoteo" are ambiguous and are not
// mapped. "San Mateo/Marcos/Lucas/Juan" keep the San;
// the bare gospel names map to the same codes.
const BOOKS = {
  GEN: ["genesis", "gen", "gn"], EXO: ["exodus", "exod", "ex", "exodo"],
  LEV: ["leviticus", "lev", "lv", "levitico"], NUM: ["numbers", "num", "nm", "numeros"],
  DEU: ["deuteronomy", "deut", "dt", "deuteronomio"], JOS: ["joshua", "josh", "jo", "josue"],
  JDG: ["judges", "judg", "jdg", "jueces"], RUT: ["ruth", "ru", "rut"],
  "1SA": ["1 samuel", "1 sam", "1sa"], "2SA": ["2 samuel", "2 sam", "2sa"],
  "1KI": ["1 kings", "1 kgs", "1ki", "1 reyes"], "2KI": ["2 kings", "2 kgs", "2ki", "2 reyes"],
  "1CH": ["1 chronicles", "1 chron", "1ch", "1 cronicas", "1 cron"], "2CH": ["2 chronicles", "2 chron", "2ch", "2 cronicas", "2 cron"],
  EZR: ["ezra", "ezr", "esdras"], NEH: ["nehemiah", "neh", "nehemias"], EST: ["esther", "esth", "est", "ester"],
  JOB: ["job", "jb"], PRO: ["proverbs", "prov", "pro", "proverbios"],
  ECC: ["ecclesiastes", "eccl", "ecc", "eclesiastes", "ecles"], SON: ["song of songs", "song of solomon", "songs", "song", "sos", "cantares", "cant"],
  PSA: ["psalms", "psalm", "ps", "psa", "salmos", "salmo", "sal"], ISA: ["isaiah", "isa", "is", "isaias"],
  JER: ["jeremiah", "jer", "je", "jeremias"], EZE: ["ezekiel", "ezek", "ez", "ezequiel", "ezeq"],
  DAN: ["daniel", "dan", "dn"], HOS: ["hosea", "hos", "oseas"], JOE: ["joel", "jl"],
  AMO: ["amos", "am"], OBA: ["obadiah", "ob", "abdias"], JON: ["jonah", "jon", "jonas"],
  MIC: ["micah", "mic", "miqueas", "miq"], NAH: ["nahum", "nah"], HAB: ["habakkuk", "hab", "habacuc"],
  ZEP: ["zephaniah", "zeph", "zep", "sofonias", "sof"], HAG: ["haggai", "hag", "hageo"],
  ZEC: ["zechariah", "zech", "zec", "zacarias", "zac"], MAL: ["malachi", "mal", "malaquias"],
  LAM: ["lamentations", "lam", "lamentaciones"],
  MAT: ["matthew", "matt", "mt", "san mateo", "mateo"], MRK: ["mark", "mk", "san marcos", "marcos", "mr"],
  LUK: ["luke", "lk", "san lucas", "lucas", "lc"], JHN: ["john", "jn", "san juan", "juan"], ACT: ["acts", "ac", "hechos", "hch"],
  ROM: ["romans", "rom", "ro", "romanos"], "1CO": ["1 corinthians", "1 cor", "1co", "1 corintios"],
  "2CO": ["2 corinthians", "2 cor", "2co", "2 corintios"], GAL: ["galatians", "gal", "ga", "galatas"],
  EPH: ["ephesians", "eph", "ep", "efesios", "efe"], PHP: ["philippians", "phil", "php", "filipenses", "filip"],
  COL: ["colossians", "col", "colosenses"], "1TH": ["1 thessalonians", "1 thess", "1th", "1 tesalonicenses", "1 tes"],
  "2TH": ["2 thessalonians", "2 thess", "2th", "2 tesalonicenses", "2 tes"], "1TI": ["1 timothy", "1 tim", "1ti", "1 timoteo"],
  "2TI": ["2 timothy", "2 tim", "2ti", "2 timoteo"], TIT: ["titus", "ti", "tito"],
  PHM: ["philemon", "phlm", "phm", "filemon", "flm"],
  HEB: ["hebrews", "heb", "hebreos"], JAS: ["james", "jas", "santiago", "sant", "stg"],
  "1PE": ["1 peter", "1 pet", "1pe", "1 pedro"], "2PE": ["2 peter", "2 pet", "2pe", "2 pedro"],
  "1JN": ["1 john", "1 jn", "1jn", "1 juan"], "2JN": ["2 john", "2 jn", "2jn", "2 juan"],
  "3JN": ["3 john", "3 jn", "3jn", "3 juan"], JUD: ["jude", "jud", "judas"],
  REV: ["revelation", "revelations", "rev", "rv", "apocalipsis", "apoc"],
};
const NAME_TO_CODE = {};
for (const [code, names] of Object.entries(BOOKS)) {
  for (const n of names) NAME_TO_CODE[n] = code;
  NAME_TO_CODE[code.toLowerCase()] = code;
}
// Dec 4, 2026, Phase A #19+#20: the full-name aliases, in
// folded lowercase form. A full name (genesis, psalm, john,
// song of solomon) is distinctive enough to count even
// lowercase when followed by chapter:verse; every other
// alias is short (is, am, ex, jo, ti, ac, ob, ro, je, ep,
// ga, jb, mr, and all 1-3 letter codes) and counts only
// when capitalised in the original text.
const FULL_NAMES = new Set([
  "genesis", "exodus", "exodo", "leviticus", "levitico", "numbers", "numeros",
  "deuteronomy", "deuteronomio", "joshua", "josue", "judges", "jueces", "ruth", "rut",
  "1 samuel", "2 samuel", "1 kings", "1 reyes", "2 kings", "2 reyes",
  "1 chronicles", "1 cronicas", "2 chronicles", "2 cronicas",
  "ezra", "esdras", "nehemiah", "nehemias", "esther", "ester", "job",
  "proverbs", "proverbios", "ecclesiastes", "eclesiastes",
  "song of songs", "song of solomon", "songs", "song", "cantares",
  "psalms", "psalm", "salmos", "salmo", "isaiah", "isaias", "jeremiah", "jeremias",
  "ezekiel", "ezequiel", "daniel", "hosea", "oseas", "joel", "amos", "obadiah", "abdias",
  "jonah", "jonas", "micah", "miqueas", "nahum", "habakkuk", "habacuc",
  "zephaniah", "sofonias", "haggai", "hageo", "zechariah", "zacarias",
  "malachi", "malaquias", "lamentations", "lamentaciones",
  "matthew", "mateo", "san mateo", "mark", "marcos", "san marcos",
  "luke", "lucas", "san lucas", "john", "juan", "san juan", "acts", "hechos",
  "romans", "romanos", "1 corinthians", "1 corintios", "2 corinthians", "2 corintios",
  "galatians", "galatas", "ephesians", "efesios", "philippians", "filipenses",
  "colossians", "colosenses",
  "1 thessalonians", "1 tesalonicenses", "2 thessalonians", "2 tesalonicenses",
  "1 timothy", "1 timoteo", "2 timothy", "2 timoteo", "titus", "tito",
  "philemon", "filemon", "hebrews", "hebreos", "james", "santiago",
  "1 peter", "1 pedro", "2 peter", "2 pedro",
  "1 john", "1 juan", "2 john", "2 juan", "3 john", "3 juan",
  "jude", "judas", "revelation", "revelations", "apocalipsis",
]);
// Dec 4, 2026, Phase A #19+#20: ordinal prefixes, so
// "1st John", "first John", and "i John" all resolve to
// 1 John instead of the bare "John" underneath them.
// Longest first, so "iii" wins over "ii" over "i" and
// "1st" wins over "1".
const ORDINAL_WORDS = {
  "1st": 1, first: 1, i: 1, "2nd": 2, second: 2, ii: 2, "3rd": 3, third: 3, iii: 3,
};
const ORDINAL_PATTERN = "iii|ii|1st|2nd|3rd|first|second|third|i|1|2|3";
const BOOK_PATTERN = Object.keys(NAME_TO_CODE).sort((a, b) => b.length - a.length).join("|");

export function extractRefs(text, dayCount = 5) {
  // Nov 11, 2026, v54, Phase 4 flexible length: the proposed
  // plan is dayCount verses long (3, 5, or 7). Any other
  // count falls back to 5, the default, so an old caller
  // keeps working. verseRefs still lists every verse found.
  const n = [3, 5, 7].includes(dayCount) ? dayCount : 5;
  const refs = [];
  const seen = new Set();
  const spans = [];
  // v53: fold accents before matching, so "Génesis 1:1"
  // matches the folded alias "genesis". Folding is
  // length-preserving in code points (each accented letter
  // becomes its base letter), so match indices still point
  // at the right place in the original text.
  const original = String(text ?? "");
  const folded = original.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  // Dec 4, 2026, Phase A #19+#20: resolve one regex match
  // to a book code, or null when it is prose, not a ref.
  // The match is case-insensitive on the folded text; the
  // capitalisation check reads the original text at the
  // same index (folding is length-preserving). The check
  // reads the first LETTER of the token, so "1 john"
  // is judged on its "j", not its digit. An ordinal
  // prefix ("1st", "first", "i") joins the token, so
  // "1st John" resolves as "1 john", not bare "john";
  // an ordinal with no such book ("1st Genesis",
  // "I am ...") resolves to nothing and is skipped.
  function resolveBook(m) {
    const bookToken = m[2];
    const tokenStart = m.index + m[0].indexOf(bookToken, m[1] ? m[1].length : 0);
    const firstLetter = (original.slice(tokenStart).match(/[A-Za-z\u00C0-\u024F]/) ?? [])[0];
    const capitalised = firstLetter ? firstLetter === firstLetter.toUpperCase() : false;
    let alias = bookToken.toLowerCase();
    if (m[1]) {
      const n = ORDINAL_WORDS[m[1].toLowerCase()] ?? parseInt(m[1], 10);
      alias = `${n} ${alias}`;
    }
    const code = NAME_TO_CODE[alias];
    if (!code) return null;
    return { code, alias, capitalised };
  }
  function addEntry(entry) {
    if (!seen.has(entry.reference)) { seen.add(entry.reference); refs.push(entry); }
  }
  function rangeEntry(code, ch, v1, endV) {
    const entry = { reference: `${code} ${ch}:${v1}-${endV}`, kind: "range" };
    if (endV - v1 + 1 > 10) entry.note = "Passage over 10 verses, kept as one unit.";
    return entry;
  }
  // Verse refs, with chapter-span ranges (John 3:16-4:2)
  // and comma verse lists (Psalm 23:1, 3, 5). A range
  // whose end is before its start, or a chapter or verse
  // under 1, rejects the whole match, tail included.
  // v28, Nov 5, 2026: a range is ONE passage unit, never
  // expanded. A range over 10 verses is still one unit,
  // and carries a note saying so.
  const verseRe = new RegExp(
    `\\b(?:(${ORDINAL_PATTERN})\\s+)?(${BOOK_PATTERN})\\s+(\\d+):(\\d+)(?:-(\\d+)(?::(\\d+))?)?((?:\\s*,\\s*\\d+(?:-\\d+)?(?!\\s*:))*)\\b`, "gi");
  let m;
  while ((m = verseRe.exec(folded)) !== null) {
    spans.push([m.index, m.index + m[0].length]);
    const book = resolveBook(m);
    if (!book) continue;
    const ch = parseInt(m[3], 10), v1 = parseInt(m[4], 10);
    // A short alias counts only capitalised; a full name
    // counts lowercase too, but only with a verse after
    // it. Either way the numbers must be real: ch >= 1,
    // verse >= 1.
    if (ch < 1 || v1 < 1) continue;
    if (!book.capitalised && !FULL_NAMES.has(book.alias)) continue;
    const code = book.code;
    if (m[5]) {
      if (m[6]) {
        // Chapter-span range: John 3:16-4:2.
        const endCh = parseInt(m[5], 10), endV = parseInt(m[6], 10);
        if (endCh < ch || (endCh === ch && endV < v1) || endV < 1) continue;
        const ref = endCh === ch
          ? `${code} ${ch}:${v1}-${endV}`
          : `${code} ${ch}:${v1}-${endCh}:${endV}`;
        addEntry({ reference: ref, kind: "range" });
      } else {
        // Same-chapter range: John 3:16-18.
        const endV = parseInt(m[5], 10);
        if (endV < v1) continue;
        addEntry(rangeEntry(code, ch, v1, endV));
      }
    } else {
      addEntry({ reference: `${code} ${ch}:${v1}`, kind: "verse" });
    }
    // Comma verse list after Book C:V: each bare number
    // (or span) is another verse of the same chapter.
    if (m[7]) {
      for (const item of m[7].split(",").map((s) => s.trim()).filter(Boolean)) {
        const parts = item.split("-").map((s) => parseInt(s, 10));
        if (parts.some((n) => !(n >= 1))) continue;
        if (parts.length === 2 && parts[1] < parts[0]) continue;
        addEntry(parts.length === 2
          ? rangeEntry(code, ch, parts[0], parts[1])
          : { reference: `${code} ${ch}:${parts[0]}`, kind: "verse" });
      }
    }
  }
  const chapterRe = new RegExp(`\\b(?:(${ORDINAL_PATTERN})\\s+)?(${BOOK_PATTERN})\\s+(\\d+)\\b(?!\\s*:)`, "gi");
  while ((m = chapterRe.exec(folded)) !== null) {
    const s = m.index, e = m.index + m[0].length;
    if (spans.some(([ss, es]) => s < es && e > ss)) continue;
    const book = resolveBook(m);
    if (!book) continue;
    // A bare chapter counts only when the book token is
    // capitalised in the original text: "Job 5" is a
    // chapter note, "a job 5 years" is prose. A full
    // name does not save it here, only a verse does.
    const ch = parseInt(m[3], 10);
    if (!book.capitalised || ch < 1) continue;
    addEntry({ reference: `${book.code} ${ch}`, kind: "chapter" });
  }
  // v28, Nov 5, 2026: a range counts as one day in the
  // plan, same as a single verse.
  const verses = refs.filter((r) => r.kind === "verse" || r.kind === "range");
  const plan = verses.slice(0, n).map((r) => r.reference);
  return {
    refs,
    verseRefs: verses.map((r) => r.reference),
    proposedDayPlan: plan,
    planComplete: plan.length === n,
    status: plan.length ? "ok" : "no_refs_found",
    message: plan.length === n
      ? `Proposed ${n}-day plan from your refs, in order.`
      : plan.length
        ? `Not enough verse refs for a ${n}-day plan. Add verses, do not let the tool invent them.`
        : "No verse references found. A topic alone is not enough yet. Paste a sermon, a verse list, or a passage.",
  };
}
