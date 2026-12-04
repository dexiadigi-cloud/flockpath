"""Proof harness for PHOS-USE-IN-PACKS step 5.2 prompt additions.

Runs generate_sections.py end to end with a stubbed model (no live
model, no API key): call_model is monkeypatched to record every
prompt and return canned valid JSON. Usage:

    FLOCKPATH_BACKEND=openrouter .venv/bin/python scripts/proof_prompts_5_2.py \
        <bundle.json> <out-prefix>

Writes <out-prefix>-draft.json, <out-prefix>-prompts.json (every
model prompt, in call order) and prints a check summary. The draft
is a proof artifact only, never a shippable pack.
"""

import json
import os
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))
os.environ["FLOCKPATH_BACKEND"] = "openrouter"

import generate_sections as gs

CAPTURED = []


def wc(s):
    return len((s or "").split())


def sent(words, target):
    """Join sentences until word count lands in [target-8, target+8]."""
    out = []
    total = 0
    for s in words:
        out.append(s)
        total += wc(s)
        if total >= target - 5:
            break
    assert target - 8 <= total <= target + 8, (total, target, out)
    return " ".join(out)


NOTES = {
    "says": "This verse opens the written record of Adam's family line and remembers that God made people in his own likeness on the day he created them.",
    "means": "God gave people worth that does not depend on what they achieve, because their likeness to him is a gift received at creation rather than something earned later.",
    "today": "A family can look at an old photo album together tonight and point out how each child carries something of their parents in their face and smile.",
    "gloss": "likeness means being made to resemble someone",
}

ADULT_SENTENCES = {
    "bodySays": [
        "This verse sets down the family record of Adam, the first man, and names the day God created people.",
        "It says plainly that men and women were made in God's own likeness, which is the heart of the verse.",
        "The record keeps names and years because each person mattered to God and to the family that followed.",
        "Adam lived a long life, and his son Seth carried the same likeness forward into the next generation.",
    ],
    "bodyMeans": [
        "To be made in God's likeness means our worth comes from him, not from what we manage to do.",
        "That likeness is a gift given at the start, so no failure can take away the value God placed on us.",
        "Because we resemble our Maker, the way we treat each other shows what we believe about him.",
        "Seth's birth shows the likeness passing down, so the gift keeps reaching new people through families.",
    ],
    "bodyToday": [
        "A family today can see this likeness when a child copies a parent's smile or the shape of their hands.",
        "Adam shows us that ordinary family life carries something holy, because God put his image in it.",
        "When the house feels rushed, pausing to notice that likeness can turn a normal evening into worship.",
        "Seth reminds us that what parents pass on matters, and kindness at home shapes the next generation.",
    ],
    "bodyClosing": [
        "Take heart this week: the God who made Adam in his likeness is still forming your family today.",
        "Rest in that truth, and let it shape how you speak to each person under your roof.",
    ],
}

VERSE_WORDS = {
    "GEN 5:1": "Adam",
    "GEN 5:2": "blessed",
    "GEN 5:3": "Seth",
}

ADULT_TITLES = {
    "GEN 5:1": "Made in His Likeness",
    "GEN 5:2": "Blessed Together",
    "GEN 5:3": "A Son Like His Father",
}

KID_TITLES = {
    "GEN 5:1": "Adam in God's Likeness",
    "GEN 5:2": "Blessed Male and Female",
    "GEN 5:3": "Seth Looks Like Adam",
}

KID_SENTENCES = [
    "Imagine you look in a mirror and see your mom's smile or your dad's eyes looking back at you.",
    "Long ago, the first man Adam had a son named Seth, and Seth looked like his father in a special way.",
    "God made people to be like him, the way a child can look like a parent and carry the family smile.",
    "That means you matter very much, because you carry a likeness of God in the way you love and help others.",
    "When you share a toy or help a friend who fell down, you show that likeness in your own small life.",
    "At home tonight, ask your family who you look like most, and thank God together for making you his.",
]

PRAYER = (
    "Dear God, thank you for making us in your likeness and for blessing our family. "
    "Help us see your image in each person we meet, and treat them with kindness. "
    "Keep our home gentle and warm today. Amen."
)

LOOKAHEAD = (
    "On Sunday, bring one story from this week about a time your family saw God's likeness in someone near you, "
    "and share it with joy."
)

LEADER_Q = {
    1: ("What does it mean when God says people are made in his likeness?",
        "A good answer names the likeness as a gift from God that gives every person worth, and says it shapes how we treat one another at home and at school each day.",
        "Point to the words about likeness in the verse, and ask the group what being made like God changes.",
        "What would change at home if we truly believed every person carries God's likeness?"),
    2: ("How does knowing God blessed both male and female change the way we speak about each other?",
        "A good answer says blessing covers everyone alike, so our words should honor both boys and girls and men and women without ranking one above the other.",
        "Look at the blessing in the verse, and ask where our words have failed to match it.",
        "Where have our words this week failed to bless someone God has blessed?"),
    3: ("What will you do this week to pass on God's likeness the way Adam passed it to Seth?",
        "A good answer picks one small habit, like patient words at breakfast or a shared prayer at night, and names the day it will happen.",
        "Point to Seth carrying Adam's likeness, and ask what our children are catching from us.",
        "What is one habit you will start tomorrow to show God's likeness at home?"),
}


DAY_TO_REF = {
    "Monday": "GEN 5:1",
    "Tuesday": "GEN 5:2",
    "Wednesday": "GEN 5:3",
}


def ref_of(tag):
    m = re.search(r"-(Monday|Tuesday|Wednesday)-", tag)
    return DAY_TO_REF[m.group(1)] if m else "GEN 5:1"


def canned(tag, prompt):
    """Canned valid JSON per model-call tag."""
    if "-notes-" in tag:
        return dict(NOTES)
    m = re.search(r"-(bodySays|bodyMeans|bodyToday|bodyClosing)-len\d+$", tag)
    if m:
        field = m.group(1)
        target = 30 if field == "bodyClosing" else 50
        ref = ref_of(tag)
        sents = list(ADULT_SENTENCES[field])
        if field == "bodyToday":
            sents.insert(0, f"The verse word {VERSE_WORDS[ref]} anchors this day, "
                            f"so the family example grows from {VERSE_WORDS[ref]} itself.")
        out = {field: sent(sents, target), "title": ADULT_TITLES[ref]}
        return out
    if tag.endswith("-prayer") or "-prayer-len" in tag:
        return {"prayer": PRAYER}
    if tag.endswith("-lookahead") or "-lookahead-len" in tag:
        return {"lookAhead": LOOKAHEAD}
    if "-kid-title-a" in tag:
        ref = ref_of(tag)
        return {"title": KID_TITLES[ref]}
    if "-kid" in tag and "-len" in tag:
        return {"day": "Monday", "retelling": sent(KID_SENTENCES, 100),
                "activity": "Draw a picture of your family and circle one way each person shows God's likeness."}
    if "-questions-q" in tag:
        m = re.search(r"-questions-q(\d)", tag)
        qi = int(m.group(1))
        q, ga, tp, fu = LEADER_Q[qi]
        return {"question": q, "goodAnswer": ga, "textPoint": tp, "followUp": fu}
    if "-negcheck" in tag:
        return {"verdict": "SAME", "sentence": ""}
    if "-questions-repair" in tag:
        return {"leaderQuestions": []}
    if "-expand-" in tag or "-paraphrase-" in tag:
        return {"text": "A short clean paragraph written in plain words for the family, about the verse and its meaning for today."}
    raise AssertionError(f"no canned response for tag {tag!r}")


def stub_call_model(llm, prompt, tag, max_tokens=None, repeat_penalty=1.0):
    CAPTURED.append({"tag": tag, "prompt": prompt})
    return canned(tag, prompt)


def main():
    bundle_path, prefix = sys.argv[1], sys.argv[2]
    gs.call_model = stub_call_model
    tag = "proof52" + os.environ.get("PROOF52_TAG_SUFFIX", "")
    lang = os.environ.get("PROOF52_LANG", "en")
    store = os.environ.get("PROOF52_STORE", str(ROOT / "data" / "bsb-GEN.json"))
    passage = os.environ.get("PROOF52_PASSAGE", "Genesis 5:1-3")
    refs = "GEN 5:1,GEN 5:2,GEN 5:3"
    angles = os.environ.get(
        "PROOF52_ANGLES",
        "Made in God's likeness,Blessed male and female,A son in his likeness")
    out = str(Path(prefix).with_suffix(".json"))
    # Fresh checkpoint each run: remove any stale one.
    ck = Path(out).with_name(f"{tag}-checkpoint.json")
    ck.unlink(missing_ok=True)
    argv = ["generate_sections.py", tag, store, passage, refs, angles,
            out, bundle_path]
    if lang != "en":
        argv += ["--lang", lang]
    sys.argv = argv
    rc = gs.main()
    Path(prefix + "-prompts.json").write_text(
        json.dumps(CAPTURED, ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"main rc={rc}, prompts captured: {len(CAPTURED)}")
    print(f"draft: {out}")
    print(f"prompts: {prefix}-prompts.json")
    return rc


if __name__ == "__main__":
    raise SystemExit(main())
