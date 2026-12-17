"""What is a person's, read from the database: the CV on file, the first run's state, the search,
the skills offers are compared with, and the offers the search finds."""

import logging
from dataclasses import dataclass
from datetime import datetime
from typing import Any
from zoneinfo import ZoneInfo

from sqlalchemy import select
from sqlalchemy.orm import Session, joinedload, selectinload
from sqlalchemy.orm.attributes import flag_modified

from rpjob.models import Application, CvDocument, Flow, Offer, Search
from rpjob.services import payguess, reading
from rpjob.services.cv import ANALYSIS_VERSION, analyze, read_cv
from rpjob.services.offerview import company_of, offer_view
from rpjob.services.search import Criteria, funnel, load_facts, loosen, named_in

log = logging.getLogger(__name__)


def cv_of(s: Session, user_id: int, *, pending: bool = False) -> CvDocument | None:
    """The CV on file (or the newer one waiting beside it), read with the current rules."""
    cv = s.scalar(select(CvDocument).where(CvDocument.user_id == user_id, CvDocument.pending == pending))
    if cv is not None and (cv.analysis or {}).get("version") != ANALYSIS_VERSION:
        # Read with older rules: read it again, from the file itself (the reading of files improves too)
        try:
            cv.text, cv.pages, cv.analysis = read_cv(cv.data, cv.filename)
        except Exception:
            log.exception("re-reading the CV of user %s failed; reading its stored text", user_id)
            try:
                cv.analysis = analyze(cv.text, cv.pages, cv.filename)
            except Exception:
                log.exception("analysing the stored text failed too; the old analysis stays")
                return cv
        # The day the CV came is its updated_at: a re-reading must not move it
        flag_modified(cv, "updated_at")
        s.commit()
    return cv


def flow_of(s: Session, user_id: int) -> dict[str, Any]:
    flow = s.get(Flow, user_id)
    return dict(flow.data) if flow else {}


def search_of(s: Session, user_id: int) -> Search | None:
    return s.scalar(select(Search).where(Search.user_id == user_id))


def skills_of(s: Session, user_id: int) -> reading.Have:
    cv = cv_of(s, user_id)
    return reading.skills_of(cv.analysis if cv else None, reading.confirmed_of(flow_of(s, user_id)), named_in(s), len(load_facts(s)))


def offers_by_id(s: Session, ids: list[int]) -> list[Offer]:
    """Offers with what their view needs (company, sources) loaded."""
    if not ids:
        return []
    return list(s.scalars(select(Offer).options(joinedload(Offer.company), selectinload(Offer.sources)).where(Offer.id.in_(ids))))


@dataclass
class Result:
    """What the person's search finds right now."""

    #: Adverts left after each requirement (the first number: all of them)
    counts: list[int]
    offers: list[Offer]
    #: The offers as the app prints them, best match first
    views: list[dict[str, Any]]
    #: The requirements that hold back the most (services.search.loosen)
    loosen: list[dict[str, Any]]


STAGE = ("CV wysłane", "rozmowy", "oferta")
CLOSED = {"rejected": "odmowa", "withdrawn": "rezygnacja", "accepted": "przyjęta", "declined": "odrzucona przez Ciebie"}


def companies_of(s: Session, user_id: int, offers: list[Offer]) -> dict[int, dict[str, Any]]:
    """For each of the offers the search found: its company's other offers among them, and the person's applications
    to that company. An advert the search does not find is not shown (the owner, 2026-12-01: "pokazuj tylko to, co może
    być dla mnie interesujące")."""
    ids = {o.company_id for o in offers}
    if not ids:
        return {}
    live: dict[int, list[Offer]] = {}
    for x in offers:
        live.setdefault(x.company_id, []).append(x)
    applied: dict[int, list[tuple[int, str, str]]] = {}
    mine = select(Application, Offer.company_id, Offer.title).join(Offer, Offer.id == Application.offer_id)
    there = mine.where(Application.user_id == user_id, Offer.company_id.in_(ids)).order_by(Application.sent_on.desc())
    for a, company_id, title in s.execute(there):
        state = CLOSED.get(a.closed or "", "") or STAGE[min(a.reach, 2)]
        applied.setdefault(company_id, []).append((a.offer_id, title, f"{state} · {a.sent_on.day}.{a.sent_on.month:02d}.{a.sent_on.year}"))
    return {
        o.id: company_of(o, live.get(o.company_id, []), [(t, st) for oid, t, st in applied.get(o.company_id, []) if oid != o.id])
        for o in offers
    }


def result_of(s: Session, user_id: int, now: datetime, tz: ZoneInfo) -> Result | None:
    """None before any search was saved."""
    search = search_of(s, user_id)
    if search is None:
        return None
    c = Criteria.of(search)
    facts = load_facts(s)
    counts, left = funnel(c, facts)
    offers = offers_by_id(s, [f.id for f in left])
    have = skills_of(s, user_id)
    companies = companies_of(s, user_id, offers)
    views = sorted(
        (offer_view(o, have, c, now, tz, companies.get(o.id), payguess.guess(s, o)) for o in offers), key=lambda v: (-v["s"], v["id"])
    )
    return Result(counts, offers, views, loosen(c, facts))
