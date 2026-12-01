"""A fetch run against the database: what the portal's list and its detail pages may be like
without the offers, or the run, being lost."""

import time

import pytest
from sqlalchemy import func, select

from rpjob.models import Offer, OfferSource
from rpjob.services import ingest
from rpjob.sources import nfj


def posting(i: int, **over) -> dict:
    now = int(time.time() * 1000)
    base = {
        "id": f"job-{i}", "url": f"job-{i}", "name": f"Firma {i}", "title": f"Backend Developer {i}", "category": "backend",
        "seniority": ["Senior"], "posted": now, "renewed": now,
        "salary": {"type": "b2b", "period": "Month", "from": 20_000, "to": 25_000, "currency": "PLN"},
        "location": {"fullyRemote": True, "places": [{"city": "Kraków"}]},
        "tiles": {"values": [{"type": "requirement", "value": "Python"}]},
    }
    return {**base, **over}


def detail(**over) -> dict:
    base = {
        "requirements": {"musts": [{"value": "Python"}], "nices": [], "languages": [{"code": "en", "level": "B2"}]},
        "essentials": {"originalSalary": {"currency": "PLN", "types": {"b2b": {"period": "Month", "range": [20_000, 25_000]}}}},
        "location": {"remote": 5, "places": [{"city": "Kraków"}]},
        "specs": {"dailyTasks": ["Rozwój API"]},
        "company": {"size": "50-200"},
        "basics": {"seniority": ["Senior"], "category": "backend"},
    }
    return {**base, **over}


def active(db) -> int:
    return db.scalar(select(func.count()).select_from(Offer).where(Offer.active))


def run(db, postings: list[dict]):
    return ingest.run_nfj(db, skip_details=True, postings=postings)


def test_the_list_makes_offers_and_what_left_it_is_gone(db):
    assert run(db, [posting(i) for i in range(10)]).status == "ok"
    assert active(db) == 10
    # Few offers: the list may shrink as it likes
    r = run(db, [posting(i) for i in range(4)])
    assert r.status == "ok" and r.stats["gone"] == 6
    assert active(db) == 4


@pytest.mark.parametrize("left", [0, 1, 20])
def test_a_list_cut_short_is_refused_and_takes_nothing_away(db, left):
    run(db, [posting(i) for i in range(60)])
    r = run(db, [posting(i) for i in range(left)])
    assert r.status == "failed" and "ListRefused" in r.error
    assert active(db) == 60
    # The better part of it is a day's change
    assert run(db, [posting(i) for i in range(40)]).status == "ok"
    assert active(db) == 40


def test_an_answer_without_postings_is_not_an_empty_list():
    class Answer:
        def raise_for_status(self): ...
        def json(self):
            return {"error": "try later"}

    class Client:
        def get(self, url):
            return Answer()

    with pytest.raises(ValueError):
        nfj.fetch_list(Client())


def test_odd_postings_do_not_stop_the_run(db):
    odd = [
        posting(1, title="T" * 500),
        posting(2, name="N" * 400),
        posting(3, url="u" * 900),
        posting(4), posting(4),                       # the same id twice
        posting(5, id="x" * 400),                     # no usable id: left out
        posting(6, title="Zero\x00byte"),
        posting(7, location={"places": [{"city": "C" * 300}]}),
        posting(8, logo={"jobs_listing": "l" * 900}),
    ]
    r = run(db, odd)
    assert r.status == "ok", r.error
    assert active(db) == 7
    assert db.scalar(select(func.max(func.length(Offer.title)))) == 300


def test_one_bad_detail_page_does_not_stop_the_others(db, monkeypatch):
    run(db, [posting(i) for i in range(3)])
    pages = {
        "job-0": detail(company={"size": "s" * 90}, benefits={"equipment": {"computer": "c" * 400}}),  # too long for their columns
        "job-1": detail(details={"description": "zero\x00byte"}),                                       # Postgres refuses it whole
        "job-2": detail(),
    }
    monkeypatch.setattr(nfj, "fetch_detail", lambda external_id, client: pages[external_id])
    monkeypatch.setattr(nfj, "pause", lambda: None)
    stats = ingest.fetch_details(db)
    assert stats == {"details": 2, "detail_failed": 1, "detail_todo": 3}
    with_detail = {src.external_id for src in db.scalars(select(OfferSource)) if src.offer.has_detail}
    assert with_detail == {"job-0", "job-2"}
