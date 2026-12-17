"""The offers the person's search finds, and the marks they leave on them."""

from datetime import UTC, datetime
from typing import Any
from zoneinfo import ZoneInfo

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import select

from rpjob.api.deps import CurrentUser, DbSession, one_at_a_time
from rpjob.config import get_settings
from rpjob.models import Offer, UserOffer
from rpjob.services import reading
from rpjob.services.users import cv_of, result_of, search_of, skills_of

router = APIRouter(prefix="/offers", tags=["offers"])


@router.get("")
def list_offers(s: DbSession, user: CurrentUser) -> dict[str, Any]:
    """Every offer that passes the requirements, best match first, each ready to print; and beside
    them what these offers ask for that the CV lacks (the CV tab shows it)."""
    now = datetime.now(UTC)
    result = result_of(s, user.id, now, ZoneInfo(get_settings().timezone))
    if result is None:
        raise HTTPException(409, "Najpierw wymagania")
    cv = cv_of(s, user.id)
    a = cv.analysis if cv else {}
    listed = [x["name"] for x in a.get("skills", [])] + list(a.get("no_dates", []))
    return {
        "offers": result.views,
        "gaps": reading.gaps(skills_of(s, user.id), result.offers, listed),
        #: Which requirement holds back the most adverts: [{"key": "pay", "more": 41}, ...]
        "loosen": result.loosen,
    }


@router.get("/{offer_id}/about")
def about(offer_id: int, s: DbSession, _: CurrentUser) -> dict[str, str]:
    """The advert's whole description, as its portal gives it. The list sends only its start; the open offer asks for the rest."""
    row = s.execute(select(Offer.id, Offer.description).where(Offer.id == offer_id)).first()
    if row is None:
        raise HTTPException(404, "Nie ma takiej oferty")
    return {"text": row.description or ""}


class Mark(BaseModel):
    id: int = Field(gt=0, lt=2**31)
    seen: bool | None = None
    saved: bool | None = None
    gone: bool | None = None


class MarksIn(BaseModel):
    changes: list[Mark] = Field(max_length=500)


@router.post("/marks", status_code=204)
def set_marks(body: MarksIn, s: DbSession, user: CurrentUser) -> None:
    """Marks changed on some offers: only what is given changes."""
    one_at_a_time(s, user)
    ids = {m.id for m in body.changes}
    known = set(s.scalars(select(Offer.id).where(Offer.id.in_(ids)))) if ids else set()
    mine = select(UserOffer).where(UserOffer.user_id == user.id, UserOffer.offer_id.in_(ids))
    rows = {uo.offer_id: uo for uo in s.scalars(mine)} if ids else {}
    now = datetime.now(UTC)
    for m in body.changes:
        if m.id not in known:
            continue
        uo = rows.get(m.id)
        if uo is None:
            uo = rows[m.id] = UserOffer(user_id=user.id, offer_id=m.id, saved=False, gone=False)
            s.add(uo)
        if m.seen is not None:
            uo.seen_at = (uo.seen_at or now) if m.seen else None
        if m.saved is not None:
            uo.saved = m.saved
        if m.gone is not None:
            uo.gone = m.gone
    s.commit()


@router.post("/opened", status_code=204)
def opened(s: DbSession, user: CurrentUser) -> None:
    """The list was opened: the next visit counts what is new from now."""
    se = search_of(s, user.id)
    if se is not None:
        se.last_viewed_at = datetime.now(UTC)
        s.commit()
