"""JustJoin.it.

The site's own frontend reads a public JSON API:
- GET /api/candidate-api/offers?from=N&itemsCount=1000: the list, a thousand a request. One walk
  reaches 10 000 offers at most, so the list is walked once per experience level.
- GET /api/candidate-api/offers/{slug}: one offer; it adds the advert's text and the company's size.

The list already says nearly everything (required and welcome skills, languages, pay per contract,
work mode, the day it expires), so an offer is whole before its detail is read.
"""

import logging
import re
import urllib.parse
from collections.abc import Iterator
from typing import Any

import httpx

from rpjob.config import get_settings
from rpjob.services import normalize as nz
from rpjob.sources.base import Detail, ListItem
from rpjob.sources.nfj import pause  # noqa: F401  (the same pause between detail pages)
from rpjob.taxonomy.roles import city_name

log = logging.getLogger(__name__)

SOURCE = "jjit"
NAME = "JustJoin.it"
BASE = "https://justjoin.it"
API = f"{BASE}/api/candidate-api/offers"
PAGE = 1000
#: One walk's reach (the API refuses from + itemsCount over it)
REACH = 10_000
LEVELS = ["intern", "junior", "mid", "senior", "manager", "c_level"]
#: The advert's text adds little here: it is read for these categories only, a few hundred a run, the newest first
DETAIL_CATEGORIES = ["backend", "fullstack", "frontend"]
MAX_DETAILS_PER_RUN = 400

#: JustJoin's category -> ours (NFJ's names). One not listed is not kept (HR, marketing, sales, "other")
CATEGORY = {
    "java": "backend", "php": "backend", "python": "backend", "net": "backend", "ruby": "backend", "go": "backend",
    "scala": "backend", "c": "backend", "javascript": "frontend", "html": "frontend", "mobile": "mobile",
    "testing": "testing", "devops": "devops", "admin": "sysAdministrator", "data": "data", "analytics": "businessIntelligence",
    "ai": "artificialIntelligence", "ux": "ux", "pm": "projectManager", "game": "gameDev", "security": "security",
    "architecture": "architecture", "support": "support", "erp": "erp",
}
SENIORITY = {"intern": "Trainee", "junior": "Junior", "mid": "Mid", "senior": "Senior", "manager": "Lead", "c_level": "Head"}
#: "any" names no contract; in IT adverts that is nearly always a B2B rate
CONTRACT = {"b2b": "b2b", "permanent": "permanent", "any": "b2b"}

_FULL = re.compile(r"full[\s-]?stack", re.IGNORECASE)
_FRONT = re.compile(r"front[\s-]?end", re.IGNORECASE)
_BACK = re.compile(r"back[\s-]?end", re.IGNORECASE)


def _client() -> httpx.Client:
    s = get_settings()
    return httpx.Client(timeout=s.http_timeout_s, headers={"User-Agent": s.user_agent, "Accept": "application/json"}, follow_redirects=True)


def fetch_list(client: httpx.Client | None = None) -> list[dict[str, Any]]:
    """Every offer, each once (an offer is in one level's walk only, but the lists move while they are read)."""
    own = client is None
    client = client or _client()
    seen: dict[str, dict[str, Any]] = {}
    try:
        for level in LEVELS:
            start = 0
            while start < REACH:
                r = client.get(API, params={"from": start, "itemsCount": PAGE, "experienceLevels": level})
                r.raise_for_status()
                body = r.json()
                data = body.get("data") or []
                for offer in data:
                    if offer.get("guid"):
                        seen.setdefault(offer["guid"], offer)
                total = int((body.get("meta") or {}).get("totalItems") or 0)
                start += PAGE
                if not data or start >= total:
                    break
                pause()
            if start >= REACH:
                log.warning("jjit: level %s has more offers than one walk reaches", level)
    finally:
        if own:
            client.close()
    return list(seen.values())


def category_of(key: str | None, title: str) -> str | None:
    ours = CATEGORY.get(key or "")
    if ours in ("backend", "frontend"):
        # The portal files developers by language: the title says which side of the stack
        if _FULL.search(title):
            return "fullstack"
        if _FRONT.search(title):
            return "frontend"
        if _BACK.search(title) or re.search(r"\bnode", title, re.IGNORECASE):
            return "backend"
    return ours


def pay_of(types: list[dict[str, Any]] | None) -> dict[str, Any]:
    """employmentTypes -> our pay fields. Each contract comes once per currency: the one the company named is kept."""
    out: dict[str, Any] = {"pay_raw": {}, "paid_leave": None}
    for t in types or []:
        if t.get("currencySource") != "original" or t.get("type") not in CONTRACT:
            continue
        low, high = t.get("fromPerUnit"), t.get("toPerUnit")
        unit = (t.get("unit") or "month").lower()
        if low is None and high is None:
            low, high, unit = t.get("from"), t.get("to"), "month"
        if low is None and high is None:
            continue
        one = nz.pay_from_types({CONTRACT[t["type"]]: {"period": unit.capitalize(), "range": [low, high]}}, t.get("currency") or "PLN")
        for k, v in one.items():
            if k == "pay_raw":
                for kind, raw in v.items():
                    out["pay_raw"].setdefault(kind, raw)
            elif k != "paid_leave" and out.get(k) is None:
                out[k] = v
    return out


def _cities(o: dict[str, Any]) -> list[str]:
    out: list[str] = []
    for place in o.get("locations") or [{"city": o.get("city")}]:
        city = city_name(place.get("city") or "")
        if city and city.lower() not in ("remote", "zdalnie") and city not in out:
            out.append(city)
    return out


def _languages(o: dict[str, Any]) -> list[dict[str, Any]]:
    return [{"code": x["code"].lower(), "level": (x.get("level") or None), "must": True} for x in o.get("languages") or [] if x.get("code")]


def _names(skills: list[dict[str, Any]] | None) -> list[str]:
    return [s["name"] for s in skills or [] if s.get("name")]


def _logo(url: str | None) -> str | None:
    """The thumbnail's address wraps the picture's own after "/plain/": the picture's own is kept."""
    if not url:
        return None
    return url.split("/plain/", 1)[-1]


def to_list_item(o: dict[str, Any]) -> ListItem:
    title = (o.get("title") or "").strip()
    level = SENIORITY.get(o.get("experienceLevel") or "")
    # Two dates, either of which may be the later one: the first showing and the last
    seen = [d for d in (nz.iso_to_dt(o.get("publishedAt")), nz.iso_to_dt(o.get("lastPublishedAt"))) if d]
    return ListItem(
        source=SOURCE,
        external_id=o["slug"],
        url=f"{BASE}/job-offer/{o['slug']}",
        company=(o.get("companyName") or "").strip(),
        title=title,
        category=category_of((o.get("category") or {}).get("key"), title),
        seniority=[level] if level else [],
        pay=pay_of(o.get("employmentTypes")),
        mode=o.get("workplaceType") if o.get("workplaceType") in ("remote", "hybrid", "office") else "office",
        cities=_cities(o),
        posted_at=min(seen, default=None),
        renewed_at=max(seen, default=None),
        tags=_names(o.get("requiredSkills")),
        logo_url=_logo(o.get("companyLogoThumbUrl")),
        nice=_names(o.get("niceToHaveSkills")),
        languages=_languages(o),
        expires_at=nz.iso_to_dt(o.get("expiredAt")),
    )


def list_items(offers: list[dict[str, Any]]) -> Iterator[ListItem]:
    for o in offers:
        if not o.get("slug") or not o.get("title") or not o.get("companyName"):
            continue
        if category_of((o.get("category") or {}).get("key"), o["title"]) is None:
            continue
        try:
            yield to_list_item(o)
        except Exception:  # one odd offer must not stop the run
            log.exception("jjit: could not read offer %s", o.get("slug"))


def fetch_detail(external_id: str, client: httpx.Client) -> dict[str, Any] | None:
    r = client.get(f"{API}/{urllib.parse.quote(external_id)}")
    if r.status_code == 404:
        return None
    r.raise_for_status()
    return r.json()


def parse_detail(d: dict[str, Any]) -> Detail:
    days = (d.get("hybridWorkSchedule") or {}).get("remoteDays")
    return Detail(
        pay=pay_of(d.get("employmentTypes")) if d.get("employmentTypes") else None,
        must=_names(d.get("requiredSkills")),
        nice=_names(d.get("niceToHaveSkills")),
        languages=_languages(d),
        # The advert is one text: the requirements are read out of it
        requirements_html=d.get("body"),
        description_html=d.get("body"),
        remote_days=days if isinstance(days, int) else None,
        mode=d.get("workplaceType") if d.get("workplaceType") in ("remote", "hybrid", "office") else None,
        cities=_cities(d),
        company_size=d.get("companySize") or None,
        expires_at=nz.iso_to_dt(d.get("expiredAt")),
    )
