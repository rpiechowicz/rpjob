"""What the app loads when it opens: who is signed in and everything of theirs that is small (the
CV's reading, the first run's state, the search, the marks, the applications). The offers
themselves are a separate answer (api.offers): they are the heavy part and not every visit needs them.
"""

import json
from datetime import UTC, date, datetime
from typing import Any
from zoneinfo import ZoneInfo

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import select

from rpjob.api.deps import CurrentUser, DbSession, one_at_a_time
from rpjob.api.system import next_fetch
from rpjob.config import get_settings
from rpjob.models import Application, FetchRun, Flow, Search, UserOffer
from rpjob.services import reading
from rpjob.services.offerview import application_offer, offer_view
from rpjob.services.search import Criteria, funnel, load_facts, named_in
from rpjob.services.users import cv_of, flow_of, offers_by_id, search_of, skills_of
from rpjob.taxonomy import SKILLS

router = APIRouter(tags=["app"])

#: The first run's state is the app's own notes: kept as they come, but not without a limit
FLOW_MAX_BYTES = 16_000


def ms(dt: datetime | None) -> int:
    return int(dt.timestamp() * 1000) if dt else 0


def search_out(se: Search) -> dict[str, Any]:
    """The search as the requirements sheet keeps it."""
    return {
        "techs": list(se.techs or []), "all": se.techs_all, "roles": list(se.roles or []), "levels": list(se.levels or []),
        "remote": se.remote, "hybrid": se.hybrid, "office": se.office, "cities": list(se.cities or []),
        "minPay": se.min_pay, "noPay": se.no_pay, "contracts": list(se.contracts or []),
        "langs": dict(se.languages or {}), "excl": list(se.excluded or []),
    }


def _iso(d: date | None) -> str | None:
    return d.isoformat() if d else None


def application_out(a: Application, offer: dict[str, Any]) -> dict[str, Any]:
    return {
        "id": str(a.offer_id), "offer": offer, "reach": a.reach, "d": [_iso(a.sent_on), _iso(a.talk_on), _iso(a.offer_on)],
        "closed": a.closed or "", "dc": _iso(a.closed_on), "next": a.next or "", "term": a.term or "", "short": a.short or "",
        "when": a.answer_by or "", "note": a.note or "", "ev": a.events or [],
    }


@router.get("/app")
def app_state(s: DbSession, user: CurrentUser):
    settings = get_settings()
    tz = ZoneInfo(settings.timezone)
    now = datetime.now(UTC)
    cv = cv_of(s, user.id)
    flow = flow_of(s, user.id)
    search = search_of(s, user.id)
    c = Criteria.of(search) if search else Criteria()
    have = skills_of(s, user.id)

    last = None
    if search is not None and search.searched_at:
        counts, _ = funnel(c, load_facts(s))
        last = {"left": counts[-1], "of": counts[0]}

    marks = {"seen": [], "saved": [], "gone": []}
    for uo in s.scalars(select(UserOffer).where(UserOffer.user_id == user.id)):
        if uo.seen_at:
            marks["seen"].append(uo.offer_id)
        if uo.saved:
            marks["saved"].append(uo.offer_id)
        if uo.gone:
            marks["gone"].append(uo.offer_id)

    mine = select(Application).where(Application.user_id == user.id)
    rows = list(s.scalars(mine.order_by(Application.sent_on.desc(), Application.offer_id)))
    offers = {o.id: o for o in offers_by_id(s, [a.offer_id for a in rows])}
    applications = [application_out(a, application_offer(offer_view(offers[a.offer_id], have, c, now, tz))) for a in rows]

    named = named_in(s)
    fetched = s.scalar(select(FetchRun).where(FetchRun.status == "ok").order_by(FetchRun.finished_at.desc()).limit(1))
    return {
        "user": {"email": user.email, "name": user.name},
        "cv": reading.view(cv) if cv else None,
        "flow": flow,
        "search": search_out(search) if search else None,
        "searchedAt": ms(search.searched_at) if search else 0,
        "seenAt": ms(search.last_viewed_at) if search else 0,
        "notify": search.notify if search else True,
        "last": last,
        "marks": marks,
        "applications": applications,
        "fetch": {"lastAt": ms(fetched.finished_at) if fetched else 0, "nextAt": ms(next_fetch(now))},
        #: How many adverts there are to search (the search view says it before it has its answer)
        "adverts": len(load_facts(s)),
        #: The technology names the requirements can be typed from: the ones adverts name most often first
        "techs": sorted(SKILLS, key=lambda name: (-named.get(name.lower(), 0), name.lower())),
    }


class FlowIn(BaseModel):
    picks: list[str] | None = Field(default=None, max_length=20)
    checks: dict[str, bool] = Field(default_factory=dict)
    draft: dict[str, Any] | None = None
    seed: list[str] | None = Field(default=None, max_length=20)
    sel: int = Field(0, ge=0, le=7)
    done: dict[str, bool] = Field(default_factory=dict)


@router.put("/flow", status_code=204)
def put_flow(body: FlowIn, s: DbSession, user: CurrentUser) -> None:
    data = body.model_dump()
    if len(json.dumps(data)) > FLOW_MAX_BYTES:
        raise HTTPException(413, "Za dużo naraz")
    one_at_a_time(s, user)
    flow = s.get(Flow, user.id)
    if flow is None:
        flow = Flow(user_id=user.id)
        s.add(flow)
    flow.data = data
    s.commit()
