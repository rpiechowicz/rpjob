"""How well an offer the search found fits the person: a sum of parts, 0-10, each part explainable.

    required skills   5    share of the advert's required skills the CV has
    nice-to-have      1    share of its nice-to-have skills (none listed: half)
    level             1.5  a level the search asks for (a neighbouring level: 0.9)
    pay               1.5  upper bound reaches the search's minimum
    work mode         1    remote, or a city the search picked (another city: 0.6)

Which offers are shown at all is the search's business (services.search); the score only orders
them and says why. Skills are what the CV's reading found (services.reading.skills_of), the rest
comes from the search.
"""

from dataclasses import dataclass, field

from rpjob.models import Offer
from rpjob.services.search import Criteria
from rpjob.taxonomy.roles import LEVEL_COVERS, LEVELS, NEIGHBOURS


@dataclass
class Match:
    score: float
    #: Points for required, nice-to-have, level, pay, work mode
    parts: list[float] = field(default_factory=list)


def _r1(x: float) -> float:
    return round(x * 10 + 1e-9) / 10


def top_pay(o: Offer, contracts: tuple[str, ...] | list[str]) -> int | None:
    vals = [v for k, v in (("b2b", o.b2b_max or o.b2b_min), ("uop", o.uop_max or o.uop_min)) if v and (not contracts or k in contracts)]
    return max(vals) if vals else None


def score(have: set[str], c: Criteria, o: Offer) -> Match:
    """`have`: the lower-cased names of the skills the person has."""
    must = list(o.must_skills or [])
    must_have = [m for m in must if m.lower() in have]
    p_must = 5 * len(must_have) / len(must) if must else 2.5
    nice = list(o.nice_skills or [])
    nice_have = [n for n in nice if n.lower() in have]
    p_nice = len(nice_have) / len(nice) if nice else 0.5

    covered = set().union(*(LEVEL_COVERS[lv] for lv in c.levels)) if c.levels else set(LEVELS)
    near = set().union(*(NEIGHBOURS[lv] for lv in c.levels)) if c.levels else set()
    sen = set(o.seniority or [])
    p_level = 1.5 if (not sen or sen & covered) else 0.9 if sen & near else 0.0

    top = top_pay(o, c.contracts)
    if top is None or not c.min_pay:
        p_pay = 0.75 if top is None else 1.5
    else:
        p_pay = 1.5 if top >= c.min_pay else 1.5 * max(0.0, top / c.min_pay - 0.2)

    cities = {x.lower() for x in c.cities}
    in_place = o.mode == "remote" or not cities or bool({x.lower() for x in o.cities or []} & cities)
    p_mode = 1.0 if in_place else 0.6

    parts = [_r1(p_must), _r1(p_nice), _r1(p_level), _r1(p_pay), _r1(p_mode)]
    return Match(_r1(sum(parts)), parts)
