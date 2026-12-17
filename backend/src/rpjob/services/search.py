"""What a search finds: the eight requirements of the sheet "SZUKAM", checked in its order.

    technologies, role, level, where, pay, contract, language, not wanted

The role is what the advert's title names (taxonomy.roles.role_of), the portal's category where it names none.

An empty choice lets everything through. The funnel says how many adverts are left after each
requirement, which is what the search view counts down; the adverts that pass all eight are the
person's offers. Offers are read into plain facts once and cached until the offers table changes
(a fetch).
"""

from collections import Counter
from dataclasses import dataclass
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from rpjob.models import Offer, Search
from rpjob.taxonomy.roles import LEVEL_COVERS, ROLES, role_of

_SENIORITY_LEVEL = {s: lv for lv, ss in LEVEL_COVERS.items() for s in ss}
STEPS = ("tech", "role", "level", "where", "pay", "contract", "language", "excluded")
#: Language levels as numbers, so "at least B2" is a comparison; 0 = the advert names no level
LANGUAGE_LEVEL = {"A1": 1, "A2": 2, "B1": 3, "B2": 4, "C1": 5, "C2": 6, "NATIVE": 7}


@dataclass(frozen=True)
class Criteria:
    techs: tuple[str, ...] = ()
    techs_all: bool = False
    roles: tuple[str, ...] = ()
    levels: tuple[str, ...] = ()
    remote: bool = True
    hybrid: bool = True
    office: bool = True
    cities: tuple[str, ...] = ()
    min_pay: int = 0
    no_pay: bool = False
    contracts: tuple[str, ...] = ()
    #: The languages the person knows: (code, level 1-7)
    languages: tuple[tuple[str, int], ...] = ()
    #: Technologies they will not work with
    excluded: tuple[str, ...] = ()

    @classmethod
    def of(cls, x: Search | dict[str, Any]) -> "Criteria":
        get = (lambda k, d: x.get(k, d)) if isinstance(x, dict) else (lambda k, d: getattr(x, k, d))
        languages = get("languages", {}) or {}
        return cls(
            techs=tuple(get("techs", []) or []),
            techs_all=bool(get("techs_all", False)),
            roles=tuple(r for r in get("roles", []) or [] if r in ROLES),
            levels=tuple(lv for lv in get("levels", []) or [] if lv in LEVEL_COVERS),
            remote=bool(get("remote", True)),
            hybrid=bool(get("hybrid", True)),
            office=bool(get("office", True)),
            cities=tuple(get("cities", []) or []),
            min_pay=max(0, int(get("min_pay", 0) or 0)),
            no_pay=bool(get("no_pay", False)),
            contracts=tuple(c for c in get("contracts", []) or [] if c in ("b2b", "uop")),
            languages=tuple(sorted((str(code), int(level)) for code, level in dict(languages).items() if level)),
            excluded=tuple(get("excluded", []) or []),
        )


@dataclass(frozen=True)
class Facts:
    """One offer as the requirements read it."""

    id: int
    company_id: int
    role: str
    levels: frozenset[str]
    mode: str
    cities: frozenset[str]
    b2b_top: int
    uop_top: int
    #: Lower-cased: required, nice-to-have and in-text skills
    skills: frozenset[str]
    #: Lower-cased: the required ones alone
    must: frozenset[str]
    #: The languages the advert requires: (code, level; 0 when it names none)
    languages: tuple[tuple[str, int], ...]

    def top(self, contracts: tuple[str, ...]) -> int:
        vals = [v for k, v in (("b2b", self.b2b_top), ("uop", self.uop_top)) if v and (not contracts or k in contracts)]
        return max(vals) if vals else 0

    @property
    def contract_kinds(self) -> set[str]:
        return {k for k, v in (("b2b", self.b2b_top), ("uop", self.uop_top)) if v}


def facts_of(o: Offer) -> Facts:
    musts, nices, texts = list(o.must_skills or []), list(o.nice_skills or []), list(o.text_skills or [])
    return Facts(
        id=o.id,
        company_id=o.company_id,
        role=role_of(o.category, o.title),
        levels=frozenset(_SENIORITY_LEVEL[s] for s in o.seniority or [] if s in _SENIORITY_LEVEL),
        mode=o.mode,
        cities=frozenset(o.cities or []),
        b2b_top=o.b2b_max or o.b2b_min or 0,
        uop_top=o.uop_max or o.uop_min or 0,
        skills=frozenset(x.lower() for x in musts + nices + texts),
        must=frozenset(x.lower() for x in musts),
        languages=tuple(
            (str(lang.get("code")), LANGUAGE_LEVEL.get(str(lang.get("level") or "").upper(), 0))
            for lang in o.languages or []
            if lang.get("must") and lang.get("code")
        ),
    )


_cache: dict[str, Any] = {"key": None, "facts": [], "named": {}}


def load_facts(s: Session) -> list[Facts]:
    """Every active offer's facts, read again only when the offers changed."""
    key = tuple(s.execute(select(func.count(), func.max(Offer.updated_at)).where(Offer.active)).one())
    if _cache["key"] != key:
        offers = s.scalars(select(Offer).where(Offer.active))
        facts = [facts_of(o) for o in offers]
        _cache["facts"] = facts
        _cache["named"] = Counter(name for f in facts for name in f.skills)
        _cache["key"] = key
    return _cache["facts"]


def named_in(s: Session) -> dict[str, int]:
    """Lower-cased skill name -> how many active adverts name it."""
    load_facts(s)
    return _cache["named"]


def _tests(c: Criteria):
    techs = [t.lower() for t in c.techs]
    roles, levels, cities, contracts = set(c.roles), set(c.levels), set(c.cities), set(c.contracts)
    known = dict(c.languages)
    excluded = {t.lower() for t in c.excluded}

    def tech(f: Facts) -> bool:
        if not techs:
            return True
        hits = [t in f.skills for t in techs]
        return all(hits) if c.techs_all else any(hits)

    def role(f: Facts) -> bool:
        return not roles or f.role in roles

    def level(f: Facts) -> bool:
        return not levels or not f.levels or bool(f.levels & levels)

    def where(f: Facts) -> bool:
        if f.mode == "remote":
            return c.remote
        wanted = c.hybrid if f.mode == "hybrid" else c.office
        return wanted and (not cities or bool(f.cities & cities))

    def pay(f: Facts) -> bool:
        if not c.min_pay:
            return True
        top = f.top(c.contracts)
        return c.no_pay if not top else top >= c.min_pay

    def contract(f: Facts) -> bool:
        kinds = f.contract_kinds
        return not contracts or not kinds or bool(kinds & contracts)

    def language(f: Facts) -> bool:
        # Every language the advert requires is one the person knows, at that level or better
        return all(known.get(code, 0) and known[code] >= need for code, need in f.languages)

    def not_wanted(f: Facts) -> bool:
        return not (excluded & f.must)

    return (tech, role, level, where, pay, contract, language, not_wanted)


def funnel(c: Criteria, facts: list[Facts]) -> tuple[list[int], list[Facts]]:
    """How many adverts are left after each requirement (the first number: all of them), and the
    ones that pass every one."""
    tests = _tests(c)
    counts = [0] * (len(tests) + 1)
    left: list[Facts] = []
    for f in facts:
        k = 0
        while k < len(tests) and tests[k](f):
            k += 1
        for i in range(k + 1):
            counts[i] += 1
        if k == len(tests):
            left.append(f)
    return counts, left


def loosen(c: Criteria, facts: list[Facts]) -> list[dict[str, Any]]:
    """Which requirement holds back the most: for each one, how many more adverts would pass if it
    alone were let go. The ones that hold back nothing are left out; the tightest comes first."""
    tests = _tests(c)
    more = [0] * len(tests)
    for f in facts:
        failed = [i for i, test in enumerate(tests) if not test(f)]
        if len(failed) == 1:
            more[failed[0]] += 1
    out = [{"key": STEPS[i], "more": n} for i, n in enumerate(more) if n]
    return sorted(out, key=lambda x: -x["more"])


def matches(c: Criteria, facts: list[Facts]) -> list[Facts]:
    return funnel(c, facts)[1]
