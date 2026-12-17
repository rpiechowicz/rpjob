"""Applications: the adverts a CV went to, and what happened with each since. The app keeps one as
a whole (stage, days, what comes next, the note, the history) and sends it whole when it changes;
the list itself comes with the app's first answer (api.app)."""

import csv
import io
from datetime import date
from typing import Literal

from fastapi import APIRouter, HTTPException, Response
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import joinedload, selectinload

from rpjob.api.deps import CurrentUser, DbSession, one_at_a_time
from rpjob.models import Application, Offer
from rpjob.services.offerview import _pay_short
from rpjob.services.users import CLOSED, STAGE

router = APIRouter(prefix="/applications", tags=["applications"])


class ApplicationIn(BaseModel):
    #: 0 sent, 1 in talks, 2 an offer
    reach: Literal[0, 1, 2] = 0
    #: The day each stage was reached; the first is the day the CV went out
    d: tuple[date, date | None, date | None]
    closed: Literal["", "rejected", "withdrawn", "accepted", "declined"] = ""
    dc: date | None = None
    next: str = Field("", max_length=200)
    term: str = Field("", max_length=80)
    short: str = Field("", max_length=40)
    when: str = Field("", max_length=200)
    note: str = Field("", max_length=8000)
    #: History, newest first: [day, what happened, a word more]
    ev: list[tuple[date, str, str]] = Field(default_factory=list, max_length=200)


def _safe(text: str) -> str:
    """A cell a spreadsheet will not run as a formula."""
    # A spreadsheet looks past the spaces before a formula, and a tab or a line's end can start one too
    return "'" + text if text[:1] in ("\t", "\r", "\n") or text.lstrip()[:1] in ("=", "+", "-", "@") else text


@router.get("/export.csv")
def export_csv(s: DbSession, user: CurrentUser) -> Response:
    """Every application as a spreadsheet's row: the advert, how it stands, the days, the note."""
    mine = select(Application).where(Application.user_id == user.id).order_by(Application.sent_on.desc(), Application.offer_id)
    rows = list(s.scalars(mine))
    theirs = [a.offer_id for a in rows] or [0]
    with_all = select(Offer).options(joinedload(Offer.company), selectinload(Offer.sources)).where(Offer.id.in_(theirs))
    offers = {o.id: o for o in s.scalars(with_all)}
    out = io.StringIO()
    w = csv.writer(out, delimiter=";", lineterminator="\r\n")
    w.writerow(["Firma", "Stanowisko", "Stawka", "Etap", "Zakończenie", "CV wysłane", "Rozmowa", "Oferta", "Zamknięta",
                "Co dalej", "Termin", "Notatka", "Ogłoszenie", "Historia"])
    for a in rows:
        o = offers[a.offer_id]
        url = next((x.url for x in sorted(o.sources, key=lambda x: (not x.active, x.id))), "")
        days = [d.isoformat() if d else "" for d in (a.sent_on, a.talk_on, a.offer_on, a.closed_on)]
        story = " | ".join(" ".join(x for x in e if x) for e in reversed(a.events or []))
        w.writerow([_safe(str(x)) for x in (o.company.name, o.title, _pay_short(o), STAGE[min(a.reach, 2)], CLOSED.get(a.closed or "", ""),
                                            *days, a.next or "", a.term or a.answer_by or "", a.note or "", url, story)])
    # The BOM lets Excel read the Polish letters
    body = ("\ufeff" + out.getvalue()).encode("utf-8")
    return Response(body, media_type="text/csv; charset=utf-8",
                    headers={"Content-Disposition": f'attachment; filename="rpjob-aplikacje-{date.today().isoformat()}.csv"'})


@router.put("/{offer_id}", status_code=204)
def put_application(offer_id: int, body: ApplicationIn, s: DbSession, user: CurrentUser) -> None:
    if not 0 < offer_id < 2**31 or s.get(Offer, offer_id) is None:
        raise HTTPException(404, "Nie ma takiej oferty")
    one_at_a_time(s, user)
    a = s.get(Application, (user.id, offer_id))
    if a is None:
        a = Application(user_id=user.id, offer_id=offer_id)
        s.add(a)
    a.reach = body.reach
    a.sent_on, a.talk_on, a.offer_on = body.d
    a.closed, a.closed_on = body.closed or None, body.dc if body.closed else None
    a.next, a.term, a.short, a.answer_by = body.next or None, body.term or None, body.short or None, body.when or None
    a.note = body.note
    a.events = [[day.isoformat(), what[:200], note[:500]] for day, what, note in body.ev]
    s.commit()


@router.delete("/{offer_id}", status_code=204)
def delete_application(offer_id: int, s: DbSession, user: CurrentUser) -> None:
    """Taken back: the CV did not go out after all."""
    if not 0 < offer_id < 2**31:
        return
    a = s.get(Application, (user.id, offer_id))
    if a is not None:
        s.delete(a)
        s.commit()
