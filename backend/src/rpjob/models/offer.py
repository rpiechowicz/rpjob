"""Offers as we keep them: one row per job, however many portals and cities list it.

An Offer is the canonical job (company + title + pay). OfferSource is one posting of it on one
portal; NFJ alone lists the same job once per city, so one Offer usually has many sources.
Everything shown in the app is read from the Offer; the sources keep the portal's own data
(raw detail JSON included) so parsing can be re-run without fetching again.
"""

from datetime import datetime
from typing import Any

from sqlalchemy import JSON, Boolean, DateTime, ForeignKey, Integer, String, Text, UniqueConstraint
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column, relationship

from rpjob.models.base import Base, TimestampMixin

#: JSONB in Postgres, plain JSON elsewhere (the tests' SQLite)
JsonB = JSON().with_variant(JSONB(), "postgresql")


class Company(TimestampMixin, Base):
    __tablename__ = "companies"

    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(200))
    #: Lower-cased name without legal suffixes ("Sp. z o.o.", "S.A."): the dedupe key
    key: Mapped[str] = mapped_column(String(200), unique=True)
    size: Mapped[str | None] = mapped_column(String(40))
    logo_url: Mapped[str | None] = mapped_column(String(500))
    is_agency: Mapped[bool] = mapped_column(Boolean, default=False)

    offers: Mapped[list["Offer"]] = relationship(back_populates="company")


class Offer(TimestampMixin, Base):
    __tablename__ = "offers"

    id: Mapped[int] = mapped_column(primary_key=True)
    company_id: Mapped[int] = mapped_column(ForeignKey("companies.id"), index=True)
    #: company key + normalized title + pay: the same job on many portals/cities shares it
    dedupe_key: Mapped[str] = mapped_column(String(400), unique=True)

    title: Mapped[str] = mapped_column(String(300))
    category: Mapped[str | None] = mapped_column(String(40), index=True)
    #: ["Senior"], ["Mid", "Senior"], ...
    seniority: Mapped[list[str]] = mapped_column(JsonB, default=list)

    # Pay, monthly PLN. b2b = net, uop = gross. Both may be set (the employer offers either).
    b2b_min: Mapped[int | None] = mapped_column(Integer)
    b2b_max: Mapped[int | None] = mapped_column(Integer)
    uop_min: Mapped[int | None] = mapped_column(Integer)
    uop_max: Mapped[int | None] = mapped_column(Integer)
    #: The pay as the advert wrote it: {"b2b": {"period": "Hour", "min": 150, "max": 160}, ...}
    pay_raw: Mapped[dict[str, Any]] = mapped_column(JsonB, default=dict)
    #: True / False / None (the advert does not say)
    paid_leave: Mapped[bool | None] = mapped_column(Boolean)
    #: What it paid before each change, oldest first: [{"at": ISO moment of the change, "b2b_min": ..., "uop_max": ...}]
    pay_history: Mapped[list[dict[str, Any]]] = mapped_column(JsonB, default=list, server_default="[]")

    #: remote | hybrid | office
    mode: Mapped[str] = mapped_column(String(10), default="office")
    #: Days a week from home when the advert says (NFJ "remote")
    remote_days: Mapped[int | None] = mapped_column(Integer)
    cities: Mapped[list[str]] = mapped_column(JsonB, default=list)

    #: Canonical skill names (rpjob.taxonomy); noise ("AI", "Testing") left out
    must_skills: Mapped[list[str]] = mapped_column(JsonB, default=list)
    nice_skills: Mapped[list[str]] = mapped_column(JsonB, default=list)
    #: Skills named in the advert's text but not in its tags
    text_skills: Mapped[list[str]] = mapped_column(JsonB, default=list)
    #: [{"code": "en", "level": "B2", "must": true}]
    languages: Mapped[list[dict[str, Any]]] = mapped_column(JsonB, default=list)
    #: Lower bound of the years asked for, when the advert says
    experience_years: Mapped[int | None] = mapped_column(Integer)
    #: [{"kind": "experience|area|work|language|nice", "items": ["..."]}]
    requirement_groups: Mapped[list[dict[str, Any]]] = mapped_column(JsonB, default=list)
    tasks: Mapped[list[str]] = mapped_column(JsonB, default=list)
    #: [{"label": "Karta sportowa", "kind": "sport"}]
    benefits: Mapped[list[dict[str, str]]] = mapped_column(JsonB, default=list)
    perks: Mapped[list[str]] = mapped_column(JsonB, default=list)
    equipment: Mapped[str | None] = mapped_column(String(200))
    #: "ASAP" or an ISO date
    start: Mapped[str | None] = mapped_column(String(20))
    description: Mapped[str | None] = mapped_column(Text)

    posted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    renewed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    expires_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    first_seen_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    last_seen_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    #: Seen in the latest list of at least one portal
    active: Mapped[bool] = mapped_column(Boolean, default=True, index=True)
    #: Detail parsed at least once (requirements, tasks, ...)
    has_detail: Mapped[bool] = mapped_column(Boolean, default=False)

    company: Mapped[Company] = relationship(back_populates="offers")
    sources: Mapped[list["OfferSource"]] = relationship(back_populates="offer")


class OfferSource(TimestampMixin, Base):
    __tablename__ = "offer_sources"
    __table_args__ = (UniqueConstraint("source", "external_id"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    offer_id: Mapped[int] = mapped_column(ForeignKey("offers.id", ondelete="CASCADE"), index=True)
    #: "nfj" (later: "jjit", "pracuj", "ats:greenhouse", ...)
    source: Mapped[str] = mapped_column(String(30))
    external_id: Mapped[str] = mapped_column(String(300))
    url: Mapped[str] = mapped_column(String(600))
    city: Mapped[str | None] = mapped_column(String(100))
    renewed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    last_seen_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    active: Mapped[bool] = mapped_column(Boolean, default=True)
    #: The portal's detail JSON as fetched (parsing can be re-run from it)
    raw_detail: Mapped[dict[str, Any] | None] = mapped_column(JsonB)
    detail_fetched_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    #: The list's "renewed" when the detail was fetched: a newer one means fetch again
    detail_renewed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    #: What the portal's list last said of it, as the key an offer of its own would go by (normalize.dedupe_key). A
    #: posting joined to another portal's offer by its text (services.samejob) is found by it: that offer has another key
    list_key: Mapped[str | None] = mapped_column(String(400))

    offer: Mapped[Offer] = relationship(back_populates="sources")


class FetchRun(Base):
    __tablename__ = "fetch_runs"

    id: Mapped[int] = mapped_column(primary_key=True)
    source: Mapped[str] = mapped_column(String(30))
    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    #: running | ok | failed
    status: Mapped[str] = mapped_column(String(10), default="running")
    stats: Mapped[dict[str, Any]] = mapped_column(JsonB, default=dict)
    error: Mapped[str | None] = mapped_column(Text)
