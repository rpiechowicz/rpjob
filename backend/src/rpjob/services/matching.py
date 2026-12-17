"""How well an offer the search found fits the person: a sum of parts, 0-10, each part explainable.

    required skills   5    the advert's required skills the CV has, each by how sure the CV is of it; the ones
                           it names only in its text count too, for less (see below)
    nice-to-have      1    the same for its nice-to-have skills (none listed: half)
    level             1.5  a level the search asks for (a neighbouring level: 0.9); fewer years in IT
                           than the advert asks for take some of it (never below 0.4 of it); an advert
                           that names no years asks what its level usually does (see below)
    pay               1.5  upper bound reaches the search's minimum
    work mode         1    remote, or a city the search picked (another city: 0.6)

A skill counts with its credit from the CV's reading (services.cv: used lately 1, years ago 0.8, only
listed 0.85, rated "basic" by the person 0.6...); one the CV lacks but has something close to
(PostgreSQL for MySQL) counts half of that. When the advert asks for years of a skill ("3+ years of
React") and the CV has fewer, the skill counts that share of it (at least half). A skill most adverts
name (Git, SQL) weighs less than a rare one: having the rare one says more of a fit.

What an advert asks for is not only its tags: its requirements and tasks name more (`text_skills`, read by
services.requirements). Such a skill is asked for too, but a sentence is read less surely than a tag ("React
or Angular", a name that is also a plain word), and the employer did not pick it as a tag. So it counts as
half a tag, and all of them together as no more than a quarter of what the tags weigh: the tags keep at least
four fifths of the part, and the text moves it by one point at most, however long it is. An advert that tags
nothing required is scored by its text alone, between a quarter and three quarters of the part: not the flat
half it gets when it names nothing, never as sure as tags.

Half of the adverts name no years of experience, and all of those name a level. Left at that, a senior advert
that says "5+ years" lost points with a person of three years in the trade while one that says nothing did not:
silence ranked higher. So an advert that names no years is taken to ask what adverts of its level commonly ask
at the least (taxonomy.roles.LEVEL_YEARS: mid 3, senior and above 5), and is weighed like one that says so. A
junior or trainee advert is not guessed at. What the app shows as the years asked stays the advert's own word.

Which offers are shown at all is the search's business (services.search); the score only orders
them and says why. Skills are what the CV's reading found (services.reading.skills_of: a set, with
what the reading knows of each); a plain set of names counts each as sure, with nothing close.
"""

from dataclasses import dataclass, field
from functools import lru_cache

from rpjob.models import Offer
from rpjob.services.normalize import years_in
from rpjob.services.search import Criteria
from rpjob.taxonomy import find_in_text
from rpjob.taxonomy.roles import LEVEL_COVERS, LEVEL_YEARS, LEVELS, NEIGHBOURS

#: A skill most adverts name counts this much against a rare one
COMMON_WEIGHT = 0.6
#: A skill the advert names only in its text counts this much of one it tags as required...
TEXT_WEIGHT = 0.5
#: ...and all of them together at most this much of what the tags weigh. Measured on the adverts of 2026-12-17: with a
#: half here an offer whose every tag the CV has lost 1.5 points to general names in its text ("observability")
TEXT_SHARE_MAX = 0.25
#: An advert that says nothing of what it requires gets this share of the part
UNKNOWN_SHARE = 0.5
#: Fewer years than asked: the skill counts their share, at least this
YEARS_FLOOR = 0.5
#: Fewer years in IT than the advert asks: the level part keeps their share, at least this
LEVEL_YEARS_FLOOR = 0.4
#: An experience line naming more skills than this is about a stack, not years of each
YEARS_SKILLS_MAX = 4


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


@lru_cache(maxsize=4096)
def _years_of(lines: tuple[str, ...]) -> dict[str, int]:
    found: dict[str, int] = {}
    for line in lines:
        y = years_in(line)
        names = find_in_text(line) if y else []
        if y and 1 <= len(names) <= YEARS_SKILLS_MAX:
            for n in names:
                found[n.lower()] = max(found.get(n.lower(), 0), y)
    return found


def skill_years(o: Offer) -> dict[str, int]:
    """The years an advert asks for of a skill: "3+ years of experience with React and Node.js" -> react 3, node.js 3."""
    groups = getattr(o, "requirement_groups", None) or []
    lines = tuple(item for g in groups if g.get("kind") == "experience" for item in g.get("items") or [])
    return _years_of(lines) if lines else {}


def years_asked(o: Offer) -> int | None:
    """The years in the trade the advert asks for: its own word, or, where it names none, what adverts of its level
    commonly ask at the least. Of several levels the lowest counts (the advert takes such a person too); None when
    it names no level, or one that takes beginners."""
    stated = getattr(o, "experience_years", None)
    if stated:
        return stated
    levels = list(o.seniority or [])
    if not levels or any(level not in LEVEL_YEARS for level in levels):
        return None
    return min(LEVEL_YEARS[level] for level in levels)


def credit(have: set[str], name: str, years: dict[str, int] | None = None) -> float:
    """How much a skill the advert names counts for the person: 0-1."""
    n = name.lower()
    if n not in have:
        return getattr(have, "near", {}).get(n, 0.0)
    c = getattr(have, "credit", {}).get(n, 1.0)
    need = (years or {}).get(n)
    months = getattr(have, "months", {}).get(n)
    if need and months:
        c *= max(YEARS_FLOOR, min(1.0, months / (need * 12)))
    return c


def _weigh(have: set[str], names: list[str], years: dict[str, int]) -> tuple[float, float]:
    """What the person has of the names, and what the names weigh together."""
    common = getattr(have, "common", set())
    weights = [COMMON_WEIGHT if n.lower() in common else 1.0 for n in names]
    return sum(w * credit(have, n, years) for w, n in zip(weights, names, strict=True)), sum(weights)


def _share(have: set[str], names: list[str], years: dict[str, int]) -> float:
    got, of = _weigh(have, names, years)
    return got / of


def required_share(have: set[str], must: list[str], text: list[str], years: dict[str, int]) -> float:
    """How much of what the advert requires the person has, 0-1. `must`: the skills it tags as required; `text`: the
    ones only its requirements and tasks name."""
    if not must:
        # Nothing tagged: the text is all there is to go by, and it moves the flat share only as far as a text is sure
        return UNKNOWN_SHARE + TEXT_WEIGHT * (_share(have, text, years) - UNKNOWN_SHARE) if text else UNKNOWN_SHARE
    got, of = _weigh(have, must, years)
    if text:
        text_got, text_of = _weigh(have, text, years)
        # Each counts TEXT_WEIGHT of a tag; a long list of them is scaled down to its cap
        scale = min(TEXT_WEIGHT, TEXT_SHARE_MAX * of / text_of)
        got, of = got + scale * text_got, of + scale * text_of
    return got / of


def score(have: set[str], c: Criteria, o: Offer) -> Match:
    """`have`: the lower-cased names of the skills the person has (services.reading.Have tells more of each)."""
    years = skill_years(o)
    must = list(o.must_skills or [])
    # The advert's reading keeps them apart from the tags (services.ingest.apply_detail); a name must not count twice
    tagged = {n.lower() for n in must} | {n.lower() for n in o.nice_skills or []}
    text = [n for n in getattr(o, "text_skills", None) or [] if n.lower() not in tagged]
    p_must = 5 * required_share(have, must, text, years)
    nice = list(o.nice_skills or [])
    p_nice = _share(have, nice, years) if nice else 0.5

    covered = set().union(*(LEVEL_COVERS[lv] for lv in c.levels)) if c.levels else set(LEVELS)
    near = set().union(*(NEIGHBOURS[lv] for lv in c.levels)) if c.levels else set()
    sen = set(o.seniority or [])
    p_level = 1.5 if (not sen or sen & covered) else 0.9 if sen & near else 0.0
    it_years = getattr(have, "years", None)
    asked = years_asked(o) if it_years is not None else None
    if asked and it_years < asked:
        p_level *= max(LEVEL_YEARS_FLOOR, it_years / asked)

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
