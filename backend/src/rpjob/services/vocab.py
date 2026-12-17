"""The dictionary learns from the adverts: which of their tags it knows, which are other spellings of names it
knows, and which are names of their own worth knowing (taxonomy/learned.json). No model: counts and rules.

    rpjob vocab            what the adverts name and how much of it the dictionary knows
    rpjob vocab --write    keep the learned names and spellings in taxonomy/learned.json
    rpjob retag            read the stored offers' tags again with the dictionary as it is now

A learned name is a tag two adverts or more use that the dictionary does not hold and that is no noise
(soft words, fields of work). It counts as a skill on both sides: an advert asking for "TestRail" and a CV
listing it match. A learned spelling is a tag that is a known skill written otherwise ("Postgre SQL",
"Apache Kafka" was known, "Microsoft Excel" too, "MS-SQL" now as well).
"""

import json
import re
import unicodedata
from collections import Counter, defaultdict
from collections.abc import Iterable
from typing import Any

from rpjob.taxonomy import canonical_list, split_tag
from rpjob.taxonomy.skills import _NOISE_RE, _TEXT_SKIP, LEARNED_FILE, NOISE, SKILLS, _index, _known, _learned, _norm

#: A learned name: at least this many adverts use it
MIN_ADVERTS = 2
#: ... and this many to be looked for in sentences too
TEXT_ADVERTS = 5
_SUFFIX = re.compile(r"\s+(?:frameworks?|development|developer|programming|language|skills?|knowledge|experience|basics|platform"
                     r"|technolog(?:y|ies)|stack|ecosystem|ecosystems|services?|tools?|os)$")
_VENDOR = re.compile(r"^(?:microsoft|ms|amazon|aws|apache|google|oracle|ibm|atlassian|adobe|hashicorp|red hat|jetbrains)\s+")


def _fold(s: str) -> str:
    s = s.lower().replace("ł", "l")
    return "".join(c for c in unicodedata.normalize("NFD", s) if unicodedata.category(c) != "Mn")


def squash(n: str) -> str:
    """A spelling's bare letters: "Postgre SQL", "postgre-sql" and "PostgreSQL" are one."""
    return re.sub(r"[^a-z0-9+#]", "", _fold(n))


def _squashed_index() -> dict[str, str]:
    out: dict[str, str] = {}
    for alias, canon in _index().items():
        out.setdefault(squash(alias), canon)
    return out


def spelling_of(n: str, sq: dict[str, str]) -> str | None:
    """A normalised unknown tag that is a known skill written otherwise -> that skill. Without the vendor ("Oracle
    APEX"), a name too ambiguous for sentences says nothing: APEX is not Salesforce's Apex."""
    bare = _SUFFIX.sub("", n)
    for cand, vendor in ((n, False), (bare, False), (_VENDOR.sub("", n), True), (_VENDOR.sub("", bare), True)):
        if not cand or cand in NOISE or (vendor and (cand == n or cand in _TEXT_SKIP)):
            continue
        key = squash(cand)
        if len(key) >= 2 and key in sq:
            return sq[key]
        if len(key) > 4 and key.endswith("s") and key[:-1] in sq:
            return sq[key[:-1]]
    return None


def _product_like(name: str) -> bool:
    """Written like a name, so it can be looked for in sentences: several capitalised words, a capital inside
    ("TestRail"), a digit or a sign ("DB2", "ASP.NET"), or an acronym of three letters or more."""
    words = name.split()
    if len(words) >= 2:
        return all(w[:1].isupper() or not w[:1].isalpha() for w in words)
    return bool(re.search(r"[a-z][A-Z]|\d|[.+#]", name) or re.fullmatch(r"[A-Z]{3,}", name))


def unknown_tags(tag_lists: Iterable[list[str]]) -> tuple[Counter, dict[str, Counter]]:
    """Adverts naming each normalised tag the dictionary does not know, and how they write it."""
    adverts: Counter = Counter()
    spellings: dict[str, Counter] = defaultdict(Counter)
    for tags in tag_lists:
        seen: set[str] = set()
        for t in tags:
            n = _norm(t)
            if not n or n in seen or n in NOISE or _known(n) or split_tag(t) is not None:
                continue
            seen.add(n)
            adverts[n] += 1
            spellings[n][t.strip()] += 1
    return adverts, spellings


def _stored() -> dict[str, Any]:
    try:
        return json.loads(LEARNED_FILE.read_text(encoding="utf8"))
    except (OSError, ValueError):
        return {}


def learn(tag_lists: list[list[str]]) -> dict[str, Any]:
    """What learned.json keeps: {"names": {norm: [name, adverts, in text]}, "spellings": {norm: canonical}}. What
    it held stays (a spelling once read into its skill is not seen again in stored tags), counted anew where seen."""
    adverts, written = unknown_tags(tag_lists)
    sq = _squashed_index()
    old = _stored()
    idx = _index()
    names: dict[str, list[Any]] = {k: v for k, v in (old.get("names") or {}).items() if k not in idx}
    spellings: dict[str, str] = {k: v for k, v in (old.get("spellings") or {}).items() if v in SKILLS and k not in idx}
    for n, k in adverts.most_common():
        to = spelling_of(n, sq)
        if to:
            spellings[n] = to
            continue
        if k < MIN_ADVERTS or _NOISE_RE.search(n):
            continue
        name = written[n].most_common(1)[0][0]
        # Lower case only ("project coordination", "maintenance"): words, not a product's name
        if not re.search(r"[A-ZĄĆĘŁŃÓŚŹŻ0-9]", name) or len(name) > 40 or len(name.split()) > 4:
            continue
        names[n] = [name, k, k >= TEXT_ADVERTS and _product_like(name)]
    return {"names": names, "spellings": spellings}


def write(data: dict[str, Any]) -> None:
    """One entry a line, sorted: a new reading shows in a diff as the lines it changes."""
    def block(d: dict[str, Any]) -> str:
        rows = (f"  {json.dumps(k, ensure_ascii=False)}: {json.dumps(v, ensure_ascii=False)}" for k, v in sorted(d.items()))
        return "{\n" + ",\n".join(rows) + "\n }"

    LEARNED_FILE.write_text('{\n "names": ' + block(data["names"]) + ',\n "spellings": ' + block(data["spellings"]) + "\n}\n",
                            encoding="utf8")
    _learned.cache_clear()
    from rpjob.taxonomy import skills

    skills._learned_text.cache_clear()


def coverage(tag_lists: list[list[str]]) -> dict[str, Any]:
    """How much of what the adverts require the dictionary (with what it learned) knows."""
    learned = _learned()["names"]
    mentions = known = learned_hits = noise = 0
    whole = 0
    for tags in tag_lists:
        if not tags:
            continue
        ok = True
        for t in tags:
            got = canonical_list([t])
            if not got:
                noise += 1
                continue
            for c in got:
                mentions += 1
                if c in SKILLS:
                    known += 1
                elif _norm(c) in learned:
                    learned_hits += 1
                else:
                    ok = False
        whole += ok
    with_tags = sum(1 for t in tag_lists if t)
    return {"adverts": with_tags, "mentions": mentions, "dictionary": known, "learned": learned_hits, "noise": noise,
            "unknown": mentions - known - learned_hits, "adverts_all_known": whole}
