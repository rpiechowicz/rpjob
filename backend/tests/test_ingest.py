"""A fetch run: the same job on two portals is one offer, an offer leaves when its last advert
does, a broken answer marks nothing gone, and a worker that was off makes up for it."""

import contextlib
import threading
from datetime import UTC, datetime, timedelta

from sqlalchemy import select

from rpjob.models import FetchRun, Offer, OfferSource
from rpjob.services import ingest
from rpjob.sources.base import Detail, ListItem

PAY = {"b2b_min": 20_000, "b2b_max": 28_000, "pay_raw": {"b2b": {"min": 20_000.0, "max": 28_000.0}}}


def item(source: str, n: int, company: str = "Acme Sp. z o.o.", title: str = "Senior Fullstack Developer", **over) -> ListItem:
    now = datetime.now(UTC)
    fields = {
        "source": source, "external_id": f"{source}-{n}", "url": f"https://example.com/{source}/{n}", "company": company, "title": title,
        "category": "fullstack", "seniority": ["Senior"], "pay": PAY, "mode": "remote", "cities": ["Kraków"], "posted_at": now,
        "renewed_at": now, "tags": ["React"], **over,
    }
    return ListItem(**fields)


def test_the_same_job_on_two_portals_is_one_offer(db):
    ingest.upsert_list(db, [item("nfj", 1)], "nfj")
    ingest.upsert_list(db, [item("jjit", 1, company="ACME")], "jjit")
    db.commit()
    offers = db.scalars(select(Offer)).all()
    assert len(offers) == 1
    assert sorted(s.source for s in offers[0].sources) == ["jjit", "nfj"]


def test_an_offer_leaves_when_its_last_advert_does(db):
    ingest.upsert_list(db, [item("nfj", 1), item("nfj", 2, title="Backend Developer")], "nfj")
    ingest.upsert_list(db, [item("jjit", 1)], "jjit")
    db.commit()
    # NFJ's next list has neither; the first job is still on the other portal
    stats = ingest.upsert_list(db, [item("nfj", 3, title="DevOps Engineer")], "nfj")
    db.commit()
    db.expire_all()
    assert stats["gone"] == 2
    live = {o.title: o.active for o in db.scalars(select(Offer))}
    assert live == {"Senior Fullstack Developer": True, "Backend Developer": False, "DevOps Engineer": True}
    # And it is back when the portal lists it again
    ingest.upsert_list(db, [item("nfj", 2, title="Backend Developer"), item("nfj", 3, title="DevOps Engineer")], "nfj")
    db.commit()
    db.expire_all()
    assert all(o.active for o in db.scalars(select(Offer)))


def test_an_empty_list_is_a_failed_run_and_marks_nothing_gone(db):
    ingest.upsert_list(db, [item("nfj", 1)], "nfj")
    db.commit()
    run = ingest.run_source(db, "nfj", skip_details=True, postings=[])
    assert run.status == "failed" and "empty" in run.error
    db.expire_all()
    assert db.scalar(select(OfferSource)).active and db.scalar(select(Offer)).active


def test_a_portal_is_due_when_it_has_no_good_run_since_the_last_hour(db):
    now = datetime.now(UTC)
    since = now - timedelta(hours=3)
    assert "nfj" in ingest.due_sources(db, since)
    db.add(FetchRun(source="nfj", started_at=now - timedelta(hours=10), finished_at=now - timedelta(hours=9), status="ok"))
    db.add(FetchRun(source="nfj", started_at=now - timedelta(hours=1), finished_at=now, status="failed"))
    db.commit()
    assert "nfj" in ingest.due_sources(db, since)
    db.add(FetchRun(source="nfj", started_at=now - timedelta(hours=2), finished_at=now, status="ok"))
    db.commit()
    assert "nfj" not in ingest.due_sources(db, since)


def test_a_fetch_under_way_is_not_started_again_and_a_cut_off_one_is_closed(db):
    now = datetime.now(UTC)
    db.add(FetchRun(source="nfj", started_at=now - timedelta(hours=4), status="running"))
    db.commit()
    assert "nfj" not in ingest.due_sources(db, now - timedelta(hours=1))
    assert ingest.close_cut_off_runs(db) == 0
    run = db.scalar(select(FetchRun))
    run.started_at = now - timedelta(hours=7)
    db.commit()
    assert ingest.close_cut_off_runs(db) == 1
    assert db.scalar(select(FetchRun)).status == "failed"
    assert "nfj" in ingest.due_sources(db, now - timedelta(hours=1))


def test_an_advert_that_changes_its_pay_stays_the_same_offer(db):
    ingest.upsert_list(db, [item("nfj", 1)], "nfj")
    db.commit()
    first = db.scalar(select(Offer))
    first_id, seen = first.id, first.first_seen_at
    raised = {"b2b_min": 22_000, "b2b_max": 30_000, "pay_raw": {"b2b": {"min": 22_000.0, "max": 30_000.0}}}
    stats = ingest.upsert_list(db, [item("nfj", 1, pay=raised)], "nfj")
    db.commit()
    db.expire_all()
    offers = db.scalars(select(Offer)).all()
    assert stats["created"] == 0 and [o.id for o in offers] == [first_id] and offers[0].active
    assert offers[0].b2b_max == 30_000 and offers[0].first_seen_at == seen
    assert [(was["b2b_min"], was["b2b_max"]) for was in offers[0].pay_history] == [(20_000, 28_000)]


def test_two_portals_words_on_one_job_are_put_together(db):
    ingest.upsert_list(db, [item("nfj", 1, cities=["Kraków", "Warszawa"])], "nfj")
    ingest.upsert_list(db, [item("jjit", 1, company="ACME", mode="hybrid", cities=["Kraków"], seniority=["Mid"])], "jjit")
    db.commit()
    offer = db.scalar(select(Offer))
    assert offer.mode == "remote" and offer.cities == ["Kraków", "Warszawa"] and offer.seniority == ["Senior", "Mid"]
    # Alone on its portal, an offer says what that portal's list says today
    ingest.upsert_list(db, [item("solid", 1, title="Backend Developer")], "solid")
    ingest.upsert_list(db, [item("solid", 1, title="Backend Developer", mode="office", cities=["Gdańsk"])], "solid")
    db.commit()
    alone = db.scalar(select(Offer).where(Offer.title == "Backend Developer"))
    assert alone.mode == "office" and alone.cities == ["Gdańsk"]


def test_the_first_reading_of_the_page_is_no_change_of_pay_and_a_later_one_is(db):
    ingest.upsert_list(db, [item("nfj", 1)], "nfj")
    offer = db.scalar(select(Offer))
    # The page rounds the pay otherwise than the list did
    ingest.apply_detail(db, offer, Detail(pay={"b2b_min": 20_160, "b2b_max": 28_000}))
    assert offer.b2b_min == 20_160 and offer.pay_history == []
    ingest.apply_detail(db, offer, Detail(pay={"b2b_min": 22_000, "b2b_max": 30_000}))
    assert [(was["b2b_min"], was["b2b_max"]) for was in offer.pay_history] == [(20_160, 28_000)]


class OnePage:
    """A portal whose every advert's page says the same."""

    def __init__(self) -> None:
        self.asked: list[str] = []

    def _client(self):
        return contextlib.nullcontext()

    def fetch_detail(self, external_id: str, client) -> dict:
        self.asked.append(external_id)
        return {"id": external_id}

    def parse_detail(self, raw: dict) -> Detail:
        return Detail(tasks=["Nowe zadanie"])

    def pause(self) -> None:
        pass


def test_an_offer_is_described_anew_by_the_portal_it_is_still_on(db, monkeypatch):
    ingest.upsert_list(db, [item("nfj", 1)], "nfj")
    ingest.upsert_list(db, [item("jjit", 1, company="ACME")], "jjit")
    offer = db.scalar(select(Offer))
    first = next(x for x in offer.sources if x.source == "nfj")
    first.raw_detail, first.detail_fetched_at, offer.has_detail = {"id": 1}, datetime.now(UTC), True
    db.commit()
    portal = OnePage()
    monkeypatch.setitem(ingest.SOURCES, "jjit", portal)
    # While the advert that described it is up, the other portal's page is not read
    assert ingest.fetch_details(db, source="jjit")["details"] == 0 and portal.asked == []
    first.active = False
    db.commit()
    assert ingest.fetch_details(db, source="jjit")["details"] == 1 and portal.asked == ["jjit-1"]
    assert offer.tasks == ["Nowe zadanie"]


def test_the_worker_fetches_one_thing_at_a_time(monkeypatch):
    from rpjob import worker

    ran = threading.Event()
    monkeypatch.setattr(worker, "_fetch", lambda only: ran.set())
    with worker._one_fetch:
        other = threading.Thread(target=worker.fetch_job)
        other.start()
        # The catching up holds the lock: the hour's fetch waits for it
        assert not ran.wait(0.2)
    other.join(5)
    assert ran.is_set()


def test_what_does_not_fit_is_left_out_and_the_run_goes_on(db):
    long_logo = item("jjit", 1, logo_url="https://example.com/" + "x" * 600)
    long_id = item("jjit", 2, title="Backend Developer", external_id="y" * 400)
    stats = ingest.upsert_list(db, [long_logo, long_id, item("jjit", 3, title="T" * 400)], "jjit")
    db.commit()
    assert stats["postings"] == 2
    offers = db.scalars(select(Offer).order_by(Offer.id)).all()
    assert len(offers) == 2 and offers[0].company.logo_url is None and len(offers[1].title) == 300
