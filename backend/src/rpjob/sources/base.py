"""What every source hands to the ingest: list items, then parsed details."""

from dataclasses import dataclass, field
from datetime import datetime
from typing import Any


@dataclass
class ListItem:
    source: str
    external_id: str
    url: str
    company: str
    title: str
    category: str | None
    seniority: list[str]
    #: Our pay fields (b2b_min, ..., pay_raw, paid_leave) from the list
    pay: dict[str, Any]
    mode: str
    cities: list[str]
    posted_at: datetime | None
    renewed_at: datetime | None
    #: Skill tags shown in the list (NFJ: the top three musts)
    tags: list[str] = field(default_factory=list)
    logo_url: str | None = None
    #: What a portal's list says beyond NFJ's: the welcome skills, the languages, the day the advert ends
    nice: list[str] = field(default_factory=list)
    languages: list[dict[str, Any]] = field(default_factory=list)
    expires_at: datetime | None = None


@dataclass
class Detail:
    """Everything a detail page adds. Fields left None are not touched."""

    pay: dict[str, Any] | None = None
    must: list[str] = field(default_factory=list)
    nice: list[str] = field(default_factory=list)
    languages: list[dict[str, Any]] = field(default_factory=list)
    requirements_html: str | None = None
    #: The requirements' text is the whole advert (the portal has no field for them): they are looked for under its headings
    whole: bool = False
    tasks: list[str] = field(default_factory=list)
    description_html: str | None = None
    benefits: list[dict[str, str]] = field(default_factory=list)
    perks: list[str] = field(default_factory=list)
    equipment: str | None = None
    start: str | None = None
    remote_days: int | None = None
    mode: str | None = None
    cities: list[str] = field(default_factory=list)
    company_size: str | None = None
    expires_at: datetime | None = None
    seniority: list[str] = field(default_factory=list)
    category: str | None = None
