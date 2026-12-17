"""No Fluff Jobs.

The site's own frontend reads two public JSON endpoints:
- GET /api/posting: every active posting (~17k, all of them, one request, ~135 MB unzipped)
- GET /api/posting/{id}: one posting's detail (requirements, tasks, benefits, all pay types)

NFJ lists a job once per city ("...-Krakow", "...-Warszawa-19"): the ingest folds those into one
offer by company + title + pay. Only IT postings are kept (by category: every posting has the
"it" flavor, sales and HR too).
"""

import logging
import random
import time
import urllib.parse
from collections.abc import Iterator
from typing import Any

import httpx

from rpjob.config import get_settings
from rpjob.services import normalize as nz
from rpjob.sources.base import Detail, ListItem
from rpjob.taxonomy.roles import IT_CATEGORIES

log = logging.getLogger(__name__)

SOURCE = "nfj"
NAME = "No Fluff Jobs"
BASE = "https://nofluffjobs.com"
LOGO_BASE = "https://static.nofluffjobs.com/"


def _client() -> httpx.Client:
    s = get_settings()
    return httpx.Client(
        timeout=s.http_timeout_s,
        headers={"User-Agent": s.user_agent, "Accept": "application/json"},
        follow_redirects=True,
    )


def fetch_list(client: httpx.Client | None = None) -> list[dict[str, Any]]:
    own = client is None
    client = client or _client()
    try:
        r = client.get(f"{BASE}/api/posting")
        r.raise_for_status()
        postings = r.json().get("postings")
        if not isinstance(postings, list):
            # An answer of another shape is not "no adverts today": the ingest must not read it as one
            raise ValueError("nfj: the list answer has no postings")
        return postings
    finally:
        if own:
            client.close()


def is_it(posting: dict[str, Any]) -> bool:
    """Every NFJ posting has the "it" flavor, sales and HR too: the category decides."""
    return posting.get("category") in IT_CATEGORIES


def _text(value: Any, limit: int) -> str:
    """A text of the portal's, as long as its column lets it be (and without what Postgres refuses)."""
    return str(value or "").replace("\x00", "").strip()[:limit]


def to_list_item(p: dict[str, Any]) -> ListItem:
    loc = p.get("location") or {}
    logo = (p.get("logo") or {}).get("jobs_listing_2x") or (p.get("logo") or {}).get("jobs_listing")
    logo_url = LOGO_BASE + logo if logo else None
    tags = [t["value"] for t in (p.get("tiles") or {}).get("values", []) if t.get("type") == "requirement"]
    return ListItem(
        source=SOURCE,
        external_id=p["id"],
        url=f"{BASE}/pl/job/{p.get('url') or p['id']}"[:600],
        company=_text(p.get("name"), 200),
        title=_text(p.get("title"), 300),
        category=p.get("category"),
        seniority=list(p.get("seniority") or []),
        pay=nz.pay_from_list_salary(p.get("salary")),
        mode=nz.mode_of(loc),
        cities=nz.cities_of(loc),
        posted_at=nz.ms_to_dt(p.get("posted")),
        renewed_at=nz.ms_to_dt(p.get("renewed") or p.get("posted")),
        tags=tags,
        logo_url=logo_url if logo_url and len(logo_url) <= 500 else None,
    )


def list_items(postings: list[dict[str, Any]]) -> Iterator[ListItem]:
    seen: set[str] = set()
    for p in postings:
        if not is_it(p) or not p.get("id") or not p.get("title"):
            continue
        # An id is the posting's key here: one that is not a usable one, or comes a second time, is left out
        if not isinstance(p["id"], str) or len(p["id"]) > 300 or "\x00" in p["id"] or p["id"] in seen:
            continue
        seen.add(p["id"])
        try:
            yield to_list_item(p)
        except Exception:  # one odd posting must not stop the run
            log.exception("nfj: could not read posting %s", p.get("id"))


def fetch_detail(external_id: str, client: httpx.Client) -> dict[str, Any] | None:
    url = f"{BASE}/api/posting/{urllib.parse.quote(external_id)}"
    r = client.get(url)
    if r.status_code == 404:
        return None
    r.raise_for_status()
    return r.json()


def pause() -> None:
    s = get_settings()
    time.sleep(random.uniform(s.http_min_delay_s, s.http_max_delay_s))


def parse_detail(d: dict[str, Any]) -> Detail:
    req = d.get("requirements") or {}
    ess = d.get("essentials") or {}
    sal = ess.get("originalSalary") or {}
    loc = d.get("location") or {}
    specs = d.get("specs") or {}
    remote_days = loc.get("remote") if isinstance(loc.get("remote"), int) else None
    benefits, perks = nz.benefits_of(d.get("benefits"), (specs.get("details") or {}).get("flexibleHours"))
    pay = nz.pay_from_types(sal.get("types") or {}, sal.get("currency") or "PLN") if sal.get("types") else None
    return Detail(
        pay=pay,
        must=[m["value"] for m in req.get("musts") or [] if m.get("value")],
        nice=[m["value"] for m in req.get("nices") or [] if m.get("value")],
        languages=nz.languages_of(req.get("languages")),
        requirements_html=req.get("description"),
        tasks=[nz.tidy_item(t) for t in specs.get("dailyTasks") or [] if t and t.strip()],
        description_html=(d.get("details") or {}).get("description"),
        benefits=benefits,
        perks=perks,
        equipment=nz.equipment_of((d.get("benefits") or {}).get("equipment")),
        start=nz.start_label((ess.get("contract") or {}).get("start")),
        remote_days=remote_days,
        mode=nz.mode_of({**loc, "fullyRemote": (remote_days or 0) >= 5}, remote_days),
        cities=nz.cities_of(loc),
        company_size=(d.get("company") or {}).get("size") or None,
        expires_at=nz.iso_to_dt(d.get("expiresAt")),
        seniority=list((d.get("basics") or {}).get("seniority") or []),
        category=(d.get("basics") or {}).get("category"),
    )
