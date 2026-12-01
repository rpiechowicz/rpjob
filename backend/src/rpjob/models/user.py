"""People, and what is theirs: the CV, the search, the marks on the offers, the applications.

The search (the sheet "SZUKAM": eight requirements) decides which offers are shown. How well each
fits is counted from the CV's reading (services.reading): there is no profile edited by hand.
"""

from datetime import date, datetime
from typing import Any

from sqlalchemy import Boolean, Date, DateTime, ForeignKey, Integer, LargeBinary, SmallInteger, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from rpjob.models.base import Base, TimestampMixin
from rpjob.models.offer import JsonB


class User(TimestampMixin, Base):
    __tablename__ = "users"

    id: Mapped[int] = mapped_column(primary_key=True)
    email: Mapped[str] = mapped_column(String(320), unique=True)
    name: Mapped[str | None] = mapped_column(String(120))
    is_admin: Mapped[bool] = mapped_column(Boolean, default=False)
    #: Set to close the account: no sign-in, and the sessions it has stop working (services.accounts)
    disabled_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    last_login_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class Flow(Base):
    """Where the person is in the app's first run, and what they chose on the way: the technologies
    ticked in the analysis, the unsure skills they confirmed, the requirements being edited. The app
    writes it as it goes and reads it back on the next visit; the server itself reads only `checks`
    (services.reading.confirmed_of)."""

    __tablename__ = "flows"

    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    #: {"picks": [...] | null, "checks": {key: true}, "draft": {...} | null, "seed": [...] | null, "sel": 0, "done": {...}}
    data: Mapped[dict[str, Any]] = mapped_column(JsonB, default=dict)


class Search(TimestampMixin, Base):
    """The person's search: the eight requirements. Empty lists mean "any". One per person."""

    __tablename__ = "searches"

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), unique=True)
    #: Canonical skill names; the offer has any of them (or all, with techs_all)
    techs: Mapped[list[str]] = mapped_column(JsonB, default=list)
    techs_all: Mapped[bool] = mapped_column(Boolean, default=False)
    #: Our role names (taxonomy.roles.ROLES)
    roles: Mapped[list[str]] = mapped_column(JsonB, default=list)
    #: Junior, Mid, Senior, Lead
    levels: Mapped[list[str]] = mapped_column(JsonB, default=list)
    #: The three ways of working that count; hybrid and office ones in these cities (empty: any city)
    remote: Mapped[bool] = mapped_column(Boolean, default=True)
    hybrid: Mapped[bool] = mapped_column(Boolean, default=True)
    office: Mapped[bool] = mapped_column(Boolean, default=True)
    cities: Mapped[list[str]] = mapped_column(JsonB, default=list)
    #: The pay's upper bound must reach this (monthly PLN; 0 = any)
    min_pay: Mapped[int] = mapped_column(Integer, default=0)
    #: With a minimum, offers that give no pay still count
    no_pay: Mapped[bool] = mapped_column(Boolean, default=False)
    #: ["b2b", "uop"]; empty = any
    contracts: Mapped[list[str]] = mapped_column(JsonB, default=list)
    #: The languages the person knows: {"en": 5} (2 A2 ... 6 C2, 7 native). An offer requiring another
    #: language or a higher level is not shown
    languages: Mapped[dict[str, int]] = mapped_column(JsonB, default=dict)
    #: Technologies they will not work with: an offer requiring one is not shown
    excluded: Mapped[list[str]] = mapped_column(JsonB, default=list)
    #: Mail when a fetch brings new matches
    notify: Mapped[bool] = mapped_column(Boolean, default=True)
    #: When the search last ran to its end (null: saved, never run: the first run is not over)
    searched_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    #: When the list of offers was last opened: what came since is "new" on the next visit
    last_viewed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    #: When the last mail about new offers went (services.notify): the next one tells what came since
    notified_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class UserOffer(TimestampMixin, Base):
    """The marks one person left on one offer. No row = untouched."""

    __tablename__ = "user_offers"

    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    offer_id: Mapped[int] = mapped_column(ForeignKey("offers.id", ondelete="CASCADE"), primary_key=True)
    #: Opened at least once
    seen_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    saved: Mapped[bool] = mapped_column(Boolean, default=False)
    #: Rejected by the person: out of every list
    gone: Mapped[bool] = mapped_column(Boolean, default=False)


class Application(TimestampMixin, Base):
    """An advert the person sent their CV to (they say so in the app: applying itself happens on the
    advert's page), and what happened since."""

    __tablename__ = "applications"

    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    offer_id: Mapped[int] = mapped_column(ForeignKey("offers.id", ondelete="CASCADE"), primary_key=True)
    #: 0 sent, 1 in talks, 2 an offer
    reach: Mapped[int] = mapped_column(SmallInteger, default=0)
    #: The day each stage was reached
    sent_on: Mapped[date] = mapped_column(Date)
    talk_on: Mapped[date | None] = mapped_column(Date)
    offer_on: Mapped[date | None] = mapped_column(Date)
    #: How it ended, if it did: rejected | withdrawn | accepted | declined
    closed: Mapped[str | None] = mapped_column(String(12))
    closed_on: Mapped[date | None] = mapped_column(Date)
    #: In talks: what comes next, its date as the person typed it, the date's short form for the list
    next: Mapped[str | None] = mapped_column(String(200))
    term: Mapped[str | None] = mapped_column(String(80))
    short: Mapped[str | None] = mapped_column(String(40))
    #: With an offer: until when to answer
    answer_by: Mapped[str | None] = mapped_column(String(200))
    #: Private note
    note: Mapped[str] = mapped_column(Text, default="")
    #: History, newest first: [["2026-11-25", "Oferta od firmy", "24 500 zł netto"], ...]
    events: Mapped[list[list[str]]] = mapped_column(JsonB, default=list)


class CvDocument(TimestampMixin, Base):
    """A CV: the file, its text and what the rules found in it. A person has one on file; a newer one
    they are looking at before deciding (the CV tab's "Wgraj nowe CV") waits beside it as `pending`."""

    __tablename__ = "cv_documents"
    __table_args__ = (UniqueConstraint("user_id", "pending"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    pending: Mapped[bool] = mapped_column(Boolean, default=False)
    filename: Mapped[str] = mapped_column(String(255))
    content_type: Mapped[str] = mapped_column(String(120))
    size: Mapped[int] = mapped_column(Integer)
    data: Mapped[bytes] = mapped_column(LargeBinary)
    pages: Mapped[int] = mapped_column(Integer, default=1)
    text: Mapped[str] = mapped_column(Text)
    analysis: Mapped[dict[str, Any]] = mapped_column(JsonB)
