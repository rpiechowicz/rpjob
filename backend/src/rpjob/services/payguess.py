"""A guess at what an advert that names no pay would pay: what similar live adverts name.

No model and no outside service. "Similar" is the same kind of job (the advert's category) at one of the
same levels; when too few of those name a złoty pay, the same kind of job at any level. The guess is the
typical range: the median of the lower bounds to the median of the upper ones, rounded to 500 zł.
It is shown as a guess and takes no part in the search: an advert with no pay is still one with no pay there.
"""

from statistics import median
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from rpjob.models import Offer
from rpjob.taxonomy.roles import CATEGORY_ROLE

#: Fewer adverts than this say nothing about a market
MIN_SAMPLE = 12
#: A monthly złoty pay outside these is an advert's mistake, not a pay to learn from
PLAUSIBLE = (3_900, 90_000)
STEP = 500

_cache: dict[str, Any] = {"key": None, "by": {}}


def _ranges(row: Any) -> dict[str, tuple[int, int]]:
    out = {}
    for kind in ("b2b", "uop"):
        lo, hi = getattr(row, f"{kind}_min"), getattr(row, f"{kind}_max")
        lo, hi = lo or hi, hi or lo
        if lo and hi and PLAUSIBLE[0] <= lo <= hi <= PLAUSIBLE[1]:
            out[kind] = (lo, hi)
    return out


def _index(s: Session) -> dict[tuple[str, str, str], list[tuple[int, int]]]:
    """(category, level or "" for any, contract) -> the pay ranges live adverts name. Read again only when the offers changed."""
    key = tuple(s.execute(select(func.count(), func.max(Offer.updated_at)).where(Offer.active)).one())
    if _cache["key"] != key:
        by: dict[tuple[str, str, str], list[tuple[int, int]]] = {}
        cols = (Offer.category, Offer.seniority, Offer.b2b_min, Offer.b2b_max, Offer.uop_min, Offer.uop_max)
        rows = s.execute(select(*cols).where(Offer.active))
        for row in rows:
            for kind, rng in _ranges(row).items():
                for level in ["", *(row.seniority or [])]:
                    by.setdefault((row.category or "", level, kind), []).append(rng)
        _cache["by"], _cache["key"] = by, key
    return _cache["by"]


def _round(v: float) -> int:
    return int(round(v / STEP) * STEP)


def guess(s: Session, o: Offer) -> dict[str, Any] | None:
    """{"kind": "b2b", "lo": 18000, "hi": 24000, "n": 132, "of": "Frontend, Senior"} for an advert with no pay; None when
    it names one, or when too few similar adverts do."""
    if o.b2b_min or o.b2b_max or o.uop_min or o.uop_max or (o.pay_raw or {}):
        return None
    by = _index(s)
    category = o.category or ""
    levels = list(o.seniority or [])
    role = CATEGORY_ROLE.get(category, "")
    for kind in ("b2b", "uop"):
        for group, name in ((levels, ", ".join(levels)), ([""], "")):
            sample = [rng for level in group for rng in by.get((category, level, kind), [])]
            if len(sample) >= MIN_SAMPLE:
                lo, hi = _round(median(r[0] for r in sample)), _round(median(r[1] for r in sample))
                return {"kind": kind, "lo": lo, "hi": max(lo, hi), "n": len(sample), "of": ", ".join(x for x in (role, name) if x)}
    return None
