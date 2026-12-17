"""The same job on two portals, told by what its two adverts say.

When a portal's list comes in, an advert joins another portal's offer by company, title and pay (services.ingest):
its page is not read yet. Most pairs slip through that. The title differs by a word, the pay by how each portal counts
a month, the level by how each names it, the company by "Poland" and "Polska". What the two adverts do share is their
text. So once the pages are read, two offers are taken for one job when all of this holds:

  - one company, or two of which one's name begins with the other's ("Sii" and "Sii Polska", "GFT Poland" and
    "GFT Polska"). Two recruiters advertising one opening stay two offers: one applies to each of them apart
  - no portal lists both: two adverts a portal keeps apart are two jobs to it
  - the texts are alike (ALIKE) and the title or the pay agrees too; or the texts are alike in part (PARTLY: the
    portals cut one advert into requirements, tasks and the rest each its own way) and the title and the pay both agree

The text alone does not settle it: a company words several jobs with one text ("Java Engineer" on a contract of
employment and "Java Consultant" on B2B, a mid and a senior under the same requirements), and of those neither the
title nor the pay is the same. Nor does the level settle anything: one advert is "Mid" on one portal and "Senior" on
the other in one pair in six.

Counted on 2026-12-17 over 9 872 adverts read, 422 of them on two portals already: of 163 offers joined by title and
pay whose page was read on both portals, the texts of 139 were alike by 0.9 or more (the rest are mostly one advert
in Polish and in English: only the title and the pay can tell those, as before). Pairs alike by 0.9 with neither the
title nor the pay in common: 65, nearly all of them one company's several jobs.

Alike is the share of the shorter advert's requirements and tasks, in runs of four words, that the other advert's
page holds too. The company's own paragraph, the same in its every advert, is on the page and not among the
requirements, so it does not make two adverts alike.

Joined offers become one row: the postings, the marks people left and their applications move to the offer that stays
(the one somebody applied to or marked, else the one seen first), and the other row is deleted. A posting remembers
what its portal's list said of it (OfferSource.list_key), so tomorrow's list finds it where it is now.
"""

import re
from collections import defaultdict
from collections.abc import Iterable
from dataclasses import dataclass
from itertools import combinations
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from rpjob.models import Application, Company, Offer, OfferSource, UserOffer
from rpjob.services import normalize as nz
from rpjob.services.ingest import MODES, PAY_FIELDS, near_pay

#: Words are compared in runs of this many: long enough that two adverts do not share one by chance
RUN = 4
#: A text of fewer runs says too little to compare (about forty-five words)
MIN_RUNS = 40
#: Texts this alike are one advert, if the title or the pay agrees
ALIKE = 0.9
#: Texts this alike are one advert, if the title and the pay both agree
PARTLY = 0.5
#: Not part of a company's name: "GFT Poland" on one portal is "GFT Polska" on another
COUNTRY = {"poland", "polska"}

#: A word: letters and digits, with the signs technologies are written with ("c#", "c++", "node.js"); no dot that ends a sentence
_WORD = re.compile(r"[a-z0-9ąćęłńóśźż+#]+(?:\.[a-z0-9ąćęłńóśźż+#]+)*")


def runs(pieces: Iterable[str]) -> frozenset[int]:
    """Every run of RUN words within one piece of text (a bullet, a line), each as a number only ever compared with
    others made here. None runs from one piece into the next: a bullet gives the same runs whether a portal hands it
    over as a requirement or leaves it in the page's text, and whatever stands before and after it."""
    out: set[int] = set()
    for piece in pieces:
        words = _WORD.findall(piece.lower())
        out.update(hash(" ".join(words[i:i + RUN])) for i in range(len(words) - RUN + 1))
    return frozenset(out)


def name_words(company_key: str) -> tuple[str, ...]:
    return tuple(w for w in company_key.split() if w not in COUNTRY)


def akin(a: tuple[str, ...], b: tuple[str, ...]) -> bool:
    """Whether one company's name begins with the other's: "sollers consulting" and "sollers consulting sp z.o.o"."""
    short, long = sorted((a, b), key=len)
    return bool(short) and long[:len(short)] == short


@dataclass(frozen=True, eq=False)
class Advert:
    """What of an offer is compared."""

    id: int
    company_id: int
    name: tuple[str, ...]
    #: The portals that list it now
    portals: frozenset[str]
    title: str
    pay: dict[str, int | None]
    #: The runs of its requirements and tasks, and of its whole page
    job: frozenset[int]
    page: frozenset[int]


def advert(o: Any, company_key: str, portals: Iterable[str]) -> Advert:
    """An offer (or a row with its columns) as it is compared."""
    items = [it for g in o.requirement_groups or [] for it in g.get("items") or []]
    job = runs([*items, *(o.tasks or [])])
    return Advert(
        id=o.id, company_id=o.company_id, name=name_words(company_key), portals=frozenset(portals), title=nz.title_key(o.title),
        pay={k: getattr(o, k) for k in PAY_FIELDS}, job=job, page=job | runs((o.description or "").splitlines()),
    )


def alike(a: Advert, b: Advert) -> float:
    """The share of the shorter job text that the other advert's page holds too; of the longer, where the shorter is
    too short to say anything (a page whose requirements were not found under any heading)."""
    short, long = sorted((a, b), key=lambda x: len(x.job))
    if len(short.job) < MIN_RUNS:
        short, long = long, short
    if len(short.job) < MIN_RUNS:
        return 0.0
    return len(short.job & long.page) / len(short.job)


def evidence(a: Advert, b: Advert) -> tuple[int, float] | None:
    """How sure it is that two adverts are one: (what else agrees: 2 the title and the pay, 1 one of them; how alike
    the texts are). None when they are not taken for one."""
    title = a.title == b.title
    pay = any(a.pay.values()) and any(b.pay.values()) and near_pay(a.pay, b.pay)
    if not (title or pay):
        return None
    share = alike(a, b)
    if share >= ALIKE or (title and pay and share >= PARTLY):
        return int(title) + int(pay), share
    return None


def same_jobs(adverts: Iterable[Advert]) -> list[list[int]]:
    """The offers that are one job, as groups of their ids. The surest pairs are joined first, and a group never holds
    two offers of one portal: of three alike adverts, two on one portal, the third goes with the nearer one."""
    blocks: dict[Any, list[Advert]] = defaultdict(list)
    for a in adverts:
        # Akin names begin with the same word
        blocks[a.name[0] if a.name else a.company_id].append(a)
    found = []
    for block in blocks.values():
        if len({p for a in block for p in a.portals}) < 2:
            continue
        for a, b in combinations(block, 2):
            if a.portals & b.portals or not (a.company_id == b.company_id or akin(a.name, b.name)):
                continue
            sure = evidence(a, b)
            if sure is not None:
                found.append((sure, a, b))
    found.sort(key=lambda f: (-f[0][0], -f[0][1], f[1].id, f[2].id))
    group: dict[int, int] = {}
    members: dict[int, list[int]] = {}
    listed: dict[int, frozenset[str]] = {}
    for _, a, b in found:
        for x in (a, b):
            if x.id not in group:
                group[x.id], members[x.id], listed[x.id] = x.id, [x.id], x.portals
        ga, gb = group[a.id], group[b.id]
        if ga == gb or listed[ga] & listed[gb]:
            continue
        for i in members[gb]:
            group[i] = ga
        members[ga] += members.pop(gb)
        listed[ga] |= listed.pop(gb)
    return [sorted(ids) for ids in members.values() if len(ids) > 1]


# ---------------------------------------------------------------- in the database

#: Offers are read this many at a time (their texts are long)
CHUNK = 500


def _adverts(s: Session) -> list[Advert]:
    """The active offers whose page was read, of the companies (by the first word of the name) that two portals list:
    only those can have a pair."""
    listed: dict[int, set[str]] = defaultdict(set)
    for offer_id, source in s.execute(select(OfferSource.offer_id, OfferSource.source).where(OfferSource.active)):
        listed[offer_id].add(source)
    blocks: dict[Any, list[tuple[int, str]]] = defaultdict(list)
    read = select(Offer.id, Offer.company_id, Company.key).join(Company, Company.id == Offer.company_id)
    for offer_id, company_id, key in s.execute(read.where(Offer.active, Offer.has_detail)):
        if listed.get(offer_id):
            name = name_words(key)
            blocks[name[0] if name else company_id].append((offer_id, key))
    wanted = {i: key for block in blocks.values() if len({p for i, _ in block for p in listed[i]}) > 1 for i, key in block}
    out: list[Advert] = []
    ids = sorted(wanted)
    pays = (getattr(Offer, k) for k in PAY_FIELDS)
    columns = (Offer.id, Offer.company_id, Offer.title, Offer.requirement_groups, Offer.tasks, Offer.description, *pays)
    for at in range(0, len(ids), CHUNK):
        for row in s.execute(select(*columns).where(Offer.id.in_(ids[at:at + CHUNK]))):
            out.append(advert(row, wanted[row.id], listed[row.id]))
    return out


def _fold(s: Session, keep: Offer, gone: Offer) -> None:
    """`gone` becomes part of `keep`: its postings, the marks and the applications move, and its row is deleted."""
    for src in list(gone.sources):
        if src.list_key is None:
            # Not listed since the join was learned: it came by the key of the offer it was in
            src.list_key = gone.dedupe_key
        src.offer = keep
    mine = {m.user_id: m for m in s.scalars(select(UserOffer).where(UserOffer.offer_id == keep.id))}
    for m in s.scalars(select(UserOffer).where(UserOffer.offer_id == gone.id)):
        had = mine.get(m.user_id)
        if had is None:
            m.offer_id = keep.id
            continue
        # The person marked both: seen when the first was, saved if either was, rejected only if both were
        had.seen_at = min(filter(None, [had.seen_at, m.seen_at]), default=None)
        had.saved, had.gone = had.saved or m.saved, had.gone and m.gone
        s.delete(m)
    for a in s.scalars(select(Application).where(Application.offer_id == gone.id)):
        a.offer_id = keep.id
    # Two portals' words on one job are put together, as when a list joins them (ingest.upsert_list)
    keep.cities = sorted(set(keep.cities or []) | set(gone.cities or []))
    keep.mode = max(keep.mode, gone.mode, key=lambda m: MODES.index(m) if m in MODES else 0)
    keep.seniority = [*(keep.seniority or []), *(x for x in gone.seniority or [] if x not in (keep.seniority or []))]
    if not any(getattr(keep, k) for k in PAY_FIELDS):
        for k in (*PAY_FIELDS, "pay_raw", "paid_leave"):
            setattr(keep, k, getattr(gone, k))
    # Seen since the first of the two was, up for as long as the last of them
    keep.first_seen_at = min(keep.first_seen_at, gone.first_seen_at)
    keep.last_seen_at = max(keep.last_seen_at, gone.last_seen_at)
    keep.posted_at = min(filter(None, [keep.posted_at, gone.posted_at]), default=None)
    keep.renewed_at = max(filter(None, [keep.renewed_at, gone.renewed_at]), default=None)
    keep.expires_at = max(filter(None, [keep.expires_at, gone.expires_at]), default=None)
    s.flush()
    s.delete(gone)
    s.flush()


def join_same(s: Session) -> int:
    """Joins the offers that are one job on two portals. Returns how many offers became part of another."""
    folded = 0
    for ids in same_jobs(_adverts(s)):
        offers = list(s.scalars(select(Offer).where(Offer.id.in_(ids))))
        applied: dict[int, set[int]] = defaultdict(set)
        for offer_id, user_id in s.execute(select(Application.offer_id, Application.user_id).where(Application.offer_id.in_(ids))):
            applied[offer_id].add(user_id)
        marked = set(s.scalars(select(UserOffer.offer_id).where(UserOffer.offer_id.in_(ids))))
        # The one people know stays (its address is in their applications and marks), else the one seen first
        offers.sort(key=lambda o: (o.id not in applied, o.id not in marked, o.first_seen_at, o.id))
        keep = offers[0]
        for gone in offers[1:]:
            if applied[keep.id] & applied[gone.id]:
                # Somebody applied to both: neither application is thrown away, the two offers stay apart
                continue
            applied[keep.id] |= applied.pop(gone.id, set())
            _fold(s, keep, gone)
            folded += 1
    return folded
