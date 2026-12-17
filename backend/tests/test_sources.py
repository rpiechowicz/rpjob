"""The portals beside NFJ, read from answers saved from them: what a list says becomes a ListItem,
what a detail adds becomes a Detail, and a fetch run puts both into one offer."""

import json
from pathlib import Path

from sqlalchemy import select

from rpjob.models import Offer
from rpjob.services import ingest
from rpjob.sources import SOURCES, jjit, solid

FIXTURES = Path(__file__).parent / "fixtures"


def saved(name: str):
    return json.loads((FIXTURES / name).read_text(encoding="utf-8"))


def test_every_portal_has_the_same_face():
    assert list(SOURCES) == ["nfj", "jjit", "solid"]
    for portal in SOURCES.values():
        for part in ("SOURCE", "NAME", "BASE", "fetch_list", "list_items", "fetch_detail", "parse_detail", "pause", "_client"):
            assert hasattr(portal, part), (portal.SOURCE, part)


def test_justjoin_list_is_read():
    lead, hourly, front = jjit.list_items(saved("jjit_list.json")["data"])
    assert lead.external_id == "arval-competence-centre-warsaw-tech-lead-warszawa-java"
    assert lead.url == "https://justjoin.it/job-offer/" + lead.external_id
    assert (lead.company, lead.title) == ("Arval Competence Centre Warsaw", "Tech Lead")
    assert (lead.category, lead.seniority) == ("backend", ["Senior"])
    assert (lead.mode, lead.cities) == ("hybrid", ["Warszawa"])
    assert "Java" in lead.tags and lead.languages == [{"code": "en", "level": "C1", "must": True}]
    # No pay named: nothing is made up from the converted currencies
    assert lead.pay == {"pay_raw": {}, "paid_leave": None}
    assert lead.posted_at < lead.renewed_at and lead.expires_at.year == 2027
    # An hourly B2B rate becomes a month (168 hours)
    assert (hourly.pay["b2b_min"], hourly.pay["b2b_max"]) == (33600, 45360)
    assert hourly.pay["pay_raw"]["b2b"]["currency"] == "PLN"
    # Developers are filed by language there: the title says which side of the stack
    assert front.category == "frontend"


def test_justjoin_keeps_it_offers_only():
    offer = saved("jjit_list.json")["data"][0]
    assert list(jjit.list_items([{**offer, "category": {"key": "marketing"}}, {**offer, "slug": ""}])) == []
    assert jjit.category_of("java", "Senior Fullstack Engineer") == "fullstack"
    assert jjit.category_of("javascript", "Node.js Developer") == "backend"


def test_justjoin_detail_is_read():
    d = jjit.parse_detail(saved("jjit_detail.json"))
    assert "Java" in d.must and d.languages[0]["code"] == "en"
    assert d.mode == "hybrid" and d.cities == ["Warszawa"] and d.pay == {"pay_raw": {}, "paid_leave": None}
    assert "Spring Boot" in d.requirements_html


def test_solid_list_is_read():
    erp, backend = solid.list_items(saved("solid_list.json"))
    assert erp.external_id == "36117/teamquest-sap-abap-developer-sap-consultant-hcm"
    assert erp.url == "https://solid.jobs/offer/" + erp.external_id
    assert (erp.category, erp.seniority, erp.mode, erp.cities) == ("erp", ["Senior"], "remote", ["Poznań"])
    assert (erp.pay["b2b_min"], erp.pay["b2b_max"]) == (25000, 30000)
    assert erp.languages == [{"code": "pl", "level": "C1", "must": True}, {"code": "en", "level": "B2", "must": True}]
    assert (backend.category, backend.mode) == ("backend", "hybrid")
    assert "Kubernetes" in backend.tags and "Docker" in backend.nice and "Docker" not in backend.tags


def test_solid_detail_is_read():
    d = solid.parse_detail(saved("solid_detail.json")["jobOfferDetails"])
    assert d.must == ["SAP", "ABAP", "SAP HCM"] and d.company_size == "20+"
    assert "Opieka medyczna" in d.perks and d.pay["paid_leave"] is False
    assert "SAP HCM" in d.requirements_html


def test_a_run_puts_the_list_into_offers(db):
    run = ingest.run_source(db, "solid", skip_details=True, postings=saved("solid_list.json"))
    assert run.status == "ok" and run.stats["created"] == 2
    offer = db.scalar(select(Offer).where(Offer.title.like("Senior Backend%")))
    assert offer.active and offer.category == "backend" and (offer.b2b_min, offer.b2b_max) == (25200, 28600)
    assert "Docker" in offer.nice_skills and offer.languages and offer.expires_at is not None
    assert [s.source for s in offer.sources] == ["solid"]


def test_a_list_that_says_less_does_not_take_skills_away(db):
    from tests.test_ingest import item

    full = item("jjit", 1, tags=["React", "TypeScript", "Node.js", "PostgreSQL"], nice=["Docker"])
    ingest.upsert_list(db, [full], "jjit")
    ingest.upsert_list(db, [item("nfj", 1, tags=["React", "TypeScript"])], "nfj")
    db.commit()
    offer = db.scalar(select(Offer))
    assert len(offer.must_skills) == 4 and offer.nice_skills == ["Docker"]


def test_an_amount_is_read_for_the_period_its_size_says():
    from rpjob.services.normalize import pay_from_types

    def read(period: str, lo: float, hi: float, currency: str = "PLN") -> tuple:
        got = pay_from_types({"b2b": {"period": period, "range": [lo, hi]}}, currency)
        raw = got["pay_raw"].get("b2b", {})
        return got.get("b2b_min"), got.get("b2b_max"), raw.get("period"), raw.get("said")

    # An hourly rate under "a month", "a day" or "a week"
    assert read("Month", 120, 150) == (20_160, 25_200, "Hour", "Month")
    assert read("Day", 110, 130) == (18_480, 21_840, "Hour", "Day")
    assert read("Week", 80, 110) == (13_440, 18_480, "Hour", "Week")
    # A daily rate under "a month", thousands written short, a monthly pay under "a year" or "an hour"
    assert read("Month", 800, 1100) == (16_800, 23_100, "Day", "Month")
    assert read("Month", 19.8, 24) == (19_800, 24_000, "Month", None)
    assert read("Year", 18_000, 26_000) == (18_000, 26_000, "Month", "Year")
    assert read("Hour", 20_000, 24_360) == (20_000, 24_360, "Month", "Hour")
    # What is as it says stays as it is; another currency is not ours to read
    assert read("Hour", 150, 160) == (25_200, 26_880, "Hour", None)
    assert read("Day", 900, 1100) == (18_900, 23_100, "Day", None)
    assert read("Month", 20_000, 28_000) == (20_000, 28_000, "Month", None)
    assert read("Year", 240_000, 300_000) == (20_000, 25_000, "Year", None)
    assert read("Month", 120, 150, "EUR") == (None, None, "Month", None)
    # "0-0" names no pay
    assert pay_from_types({"permanent": {"period": "Month", "range": [0, 0]}}) == {"pay_raw": {}, "paid_leave": None}
