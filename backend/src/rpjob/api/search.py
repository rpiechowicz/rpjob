"""The person's search: saving the eight requirements, and running them over the adverts.

Nothing is counted while the requirements are being set: the numbers appear only when the search
runs (the search view counts them down), and the offers come after it.
"""

from datetime import UTC, datetime
from typing import Any

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

from rpjob.api.app import search_out
from rpjob.api.deps import CurrentUser, DbSession, one_at_a_time
from rpjob.models import Search
from rpjob.services.matching import score
from rpjob.services.search import Criteria, funnel, load_facts
from rpjob.services.users import offers_by_id, search_of, skills_of
from rpjob.sources import SOURCES
from rpjob.taxonomy import canonical

router = APIRouter(prefix="/search", tags=["search"])



class SearchIn(BaseModel):
    techs: list[str] = Field(default_factory=list, max_length=30)
    all: bool = False
    roles: list[str] = Field(default_factory=list, max_length=30)
    levels: list[str] = Field(default_factory=list, max_length=10)
    remote: bool = True
    hybrid: bool = True
    office: bool = True
    cities: list[str] = Field(default_factory=list, max_length=40)
    minPay: int = Field(0, ge=0, le=200_000)
    noPay: bool = False
    contracts: list[str] = Field(default_factory=list, max_length=4)
    #: Language code -> level (2 A2 ... 6 C2, 7 native)
    langs: dict[str, int] = Field(default_factory=dict)
    excl: list[str] = Field(default_factory=list, max_length=60)


def _canonical(names: list[str]) -> list[str]:
    out: list[str] = []
    for name in names:
        c = canonical(name)
        if c and c not in out:
            out.append(c)
    return out


@router.put("")
def save_search(body: SearchIn, s: DbSession, user: CurrentUser) -> dict[str, Any]:
    """The requirements as the sheet says them become the person's search."""
    c = Criteria.of({
        "techs": _canonical(body.techs), "techs_all": body.all, "roles": body.roles, "levels": body.levels,
        "remote": body.remote, "hybrid": body.hybrid, "office": body.office, "cities": [x.strip()[:100] for x in body.cities if x.strip()],
        "min_pay": body.minPay, "no_pay": body.noPay, "contracts": body.contracts,
        "languages": {code[:8]: level for code, level in body.langs.items() if 1 <= level <= 7}, "excluded": _canonical(body.excl),
    })
    one_at_a_time(s, user)
    se = search_of(s, user.id)
    if se is None:
        se = Search(user_id=user.id)
        s.add(se)
    se.techs, se.techs_all, se.roles, se.levels = list(c.techs), c.techs_all, list(c.roles), list(c.levels)
    se.remote, se.hybrid, se.office, se.cities = c.remote, c.hybrid, c.office, list(c.cities)
    se.min_pay, se.no_pay, se.contracts = c.min_pay, c.no_pay, list(c.contracts)
    se.languages, se.excluded = dict(c.languages), list(c.excluded)
    s.commit()
    return search_out(se)


@router.post("/run")
def run_search(s: DbSession, user: CurrentUser) -> dict[str, Any]:
    """Runs the saved search: what each requirement leaves, and the scores of the offers that stay.
    From now on the first run is over: the app opens on the offers."""
    se = search_of(s, user.id)
    if se is None:
        raise HTTPException(409, "Najpierw wymagania")
    c = Criteria.of(se)
    counts, left = funnel(c, load_facts(s))
    have = skills_of(s, user.id)
    scores = sorted((score(have, c, o).score for o in offers_by_id(s, [f.id for f in left])), reverse=True)
    se.searched_at = datetime.now(UTC)
    s.commit()
    remote = sum(1 for f in left if f.mode == "remote")
    return {
        "source": ", ".join(p.NAME for p in SOURCES.values()) + " · branża IT",
        "funnel": counts,
        "scores": scores,
        "companies": len({f.company_id for f in left}),
        "remotePct": round(remote / len(left) * 100) if left else 0,
    }


class NotifyIn(BaseModel):
    on: bool


@router.put("/notify", status_code=204)
def set_notify(body: NotifyIn, s: DbSession, user: CurrentUser) -> None:
    se = search_of(s, user.id)
    if se is None:
        raise HTTPException(409, "Najpierw wymagania")
    se.notify = body.on
    s.commit()
