"""solid.jobs.

The site's own frontend reads a public JSON API; it answers only to the media type that frontend
asks for (plain application/json gets a 404):
- GET /api/offers?division=it: every IT offer in one answer (about 1 300), each with its pay
- GET /api/offers/{id}/{slug}: one offer; it adds the advert's text, the benefits, the company's size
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

SOURCE = "solid"
NAME = "solid.jobs"
BASE = "https://solid.jobs"
API = f"{BASE}/api/offers"


def _accept(name: str) -> str:
    return f"application/vnd.solidjobs.{name}+json, application/json, text/plain, */*"


BACKEND = {"Java", "PHP", "Python", ".NET", "Golang", "C/C++", "Scala", "Ruby", "Node.js", "Pozostali programiści"}
FRONTEND = {"React", "Angular", "JavaScript", "Vue"}
MOBILE = {"Android", "iOS"}
MAIN = {
    "Analityk": "businessAnalyst", "Data Science": "data", "Architekt": "architecture", "DevOps": "devops", "Tester": "testing",
    "Support": "support", "UX/UI Designer": "ux", "Security": "security", "Administrator": "sysAdministrator",
}
SUB = {"ERP": "erp", "Product Owner": "productManagement", "Product Manager": "productManagement", "Scrum Master": "agile"}
SENIORITY = {"Staż": "Trainee", "Junior": "Junior", "Regular": "Mid", "Senior": "Senior"}
REMOTE = {"W całości", "Możliwa w całości", "Dowolnie", "Stacjonarnie lub zdalnie"}
HYBRID = {"Hybrydowo", "Możliwa częściowo"}
LANGUAGE = {"Polski": "pl", "Angielski": "en", "Niemiecki": "de", "Francuski": "fr", "Hiszpański": "es", "Włoski": "it",
            "Ukraiński": "uk", "Rosyjski": "ru", "Niderlandzki": "nl", "Czeski": "cs"}
#: The portal's three steps, as the levels the other portals name
LANGUAGE_LEVEL = {"Basic": "A2", "Advanced": "B2", "Expert": "C1"}
CONTRACT = {"B2B": "b2b", "Umowa o pracę": "permanent"}
BENEFITS = {
    "trainingBudget": "Budżet szkoleniowy", "inHouseTrainings": "Szkolenia wewnętrzne", "conferenceBudget": "Budżet na konferencje",
    "medicalCare": "Opieka medyczna", "insurance": "Ubezpieczenie", "sportSubscription": "Karta sportowa",
    "languageClasses": "Lekcje języków", "freeLunch": "Darmowe obiady", "carParking": "Parking", "bikeParking": "Parking dla rowerów",
    "relocationPackage": "Pakiet relokacyjny",
}

_FULL = re.compile(r"full[\s-]?stack", re.IGNORECASE)
_FRONT = re.compile(r"front[\s-]?end", re.IGNORECASE)


def _client() -> httpx.Client:
    s = get_settings()
    headers = {"User-Agent": s.user_agent, "Accept": _accept("jobofferdetails")}
    return httpx.Client(timeout=s.http_timeout_s, headers=headers, follow_redirects=True)


def fetch_list(client: httpx.Client | None = None) -> list[dict[str, Any]]:
    own = client is None
    client = client or _client()
    try:
        r = client.get(API, params={"division": "it", "sortOrder": "default"}, headers={"Accept": _accept("jobofferlist")})
        r.raise_for_status()
        data = r.json()
        return data if isinstance(data, list) else []
    finally:
        if own:
            client.close()


def category_of(main: str | None, sub: str | None, title: str) -> str | None:
    if main == "Programista":
        if _FULL.search(title):
            return "fullstack"
        if sub in FRONTEND or _FRONT.search(title):
            return "frontend"
        if sub in MOBILE:
            return "mobile"
        return "backend" if sub in BACKEND else None
    if sub in SUB:
        return SUB[sub]
    if main == "Manager/Agile":
        return "projectManager"
    return MAIN.get(main or "")


def pay_of(o: dict[str, Any]) -> dict[str, Any]:
    rng = o.get("salaryRange") or {}
    kind = CONTRACT.get(rng.get("employmentType") or "")
    if not kind or (rng.get("lowerBound") is None and rng.get("upperBound") is None):
        return {"pay_raw": {}, "paid_leave": None}
    types = {kind: {"period": rng.get("salaryPeriod") or "Month", "range": [rng.get("lowerBound"), rng.get("upperBound")]}}
    out = nz.pay_from_types(types, rng.get("currency") or "PLN")
    leave = (o.get("benefits") or {}).get("b2bPaidVacationLeave")
    out["paid_leave"] = True if kind == "permanent" else (bool(leave) if leave is not None else None)
    return out


def mode_of(o: dict[str, Any]) -> str:
    how = o.get("remotePossible") or ""
    return "remote" if how in REMOTE else "hybrid" if how in HYBRID else "office"


def _skills(o: dict[str, Any]) -> tuple[list[str], list[str]]:
    must, nice = [], []
    for s in o.get("requiredSkills") or []:
        if s.get("name"):
            (nice if s.get("skillLevel") == "NiceToHave" else must).append(s["name"])
    return must, nice


def _languages(o: dict[str, Any]) -> list[dict[str, Any]]:
    out = []
    for lang in o.get("requiredLanguages") or []:
        code = LANGUAGE.get(lang.get("name") or "")
        if code:
            level = lang.get("skillLevel")
            out.append({"code": code, "level": LANGUAGE_LEVEL.get(level), "must": level != "NiceToHave"})
    return out


def _cities(o: dict[str, Any]) -> list[str]:
    out: list[str] = []
    for raw in [x.get("city") for x in o.get("locations") or []] or [o.get("companyCity")]:
        city = city_name(raw or "")
        if city and city not in out:
            out.append(city)
    return out


def to_list_item(o: dict[str, Any]) -> ListItem:
    title = (o.get("jobTitle") or "").strip()
    must, nice = _skills(o)
    level = SENIORITY.get(o.get("experienceLevel") or "")
    key = f"{o['id']}/{o['jobOfferUrl']}"
    return ListItem(
        source=SOURCE,
        external_id=key,
        url=f"{BASE}/offer/{key}",
        company=(o.get("companyName") or "").strip(),
        title=title,
        category=category_of(o.get("mainCategory"), o.get("subCategory"), title),
        seniority=[level] if level else [],
        pay=pay_of(o),
        mode=mode_of(o),
        cities=_cities(o),
        posted_at=nz.iso_to_dt(o.get("validFrom")),
        renewed_at=nz.iso_to_dt(o.get("validFrom")),
        tags=must,
        logo_url=o.get("companyLogoUrl") or None,
        nice=nice,
        languages=_languages(o),
        expires_at=nz.iso_to_dt(o.get("validTo")),
    )


def list_items(offers: list[dict[str, Any]]) -> Iterator[ListItem]:
    for o in offers:
        if not o.get("id") or not o.get("jobOfferUrl") or not o.get("jobTitle") or not o.get("companyName"):
            continue
        if category_of(o.get("mainCategory"), o.get("subCategory"), o["jobTitle"]) is None:
            continue
        try:
            yield to_list_item(o)
        except Exception:  # one odd offer must not stop the run
            log.exception("solid: could not read offer %s", o.get("id"))


def fetch_detail(external_id: str, client: httpx.Client) -> dict[str, Any] | None:
    number, _, slug = external_id.partition("/")
    r = client.get(f"{API}/{urllib.parse.quote(number)}/{urllib.parse.quote(slug)}")
    if r.status_code == 404:
        return None
    r.raise_for_status()
    body = r.json()
    if not body.get("isFound") or body.get("isExpired") or not body.get("jobOfferDetails"):
        return None
    return body["jobOfferDetails"]


def parse_detail(d: dict[str, Any]) -> Detail:
    must, nice = _skills(d)
    text = "".join(x for x in (d.get("jobDescription"), d.get("candidateProfile")) if x)
    # The portal keeps the candidate's profile apart: it is the requirements, whatever heading it opens with (or none)
    profile = "<h2>Wymagania</h2>" + d["candidateProfile"] if d.get("candidateProfile") else ""
    read = (d.get("jobDescription") or "") + profile
    perks = [name for key, name in BENEFITS.items() if (d.get("benefits") or {}).get(key)]
    if d.get("workHours") and "lastyczn" in d["workHours"]:
        perks.append("Elastyczne godziny")
    return Detail(
        pay=pay_of(d) if d.get("salaryRange") else None,
        must=must,
        nice=nice,
        languages=_languages(d),
        requirements_html=read or None,
        whole=True,
        description_html=text or None,
        perks=perks,
        mode=None,
        cities=_cities(d),
        company_size=d.get("companySize") or None,
        expires_at=nz.iso_to_dt(d.get("validTo")),
    )
