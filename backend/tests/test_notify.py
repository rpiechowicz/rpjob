"""The mail about new offers: only what came since the last one, what the search finds, not rejected,
not applied to; nothing new, no mail; the switch off, no mail."""

from datetime import UTC, datetime, timedelta

from sqlalchemy import select

from rpjob.models import Search
from rpjob.services import mail, notify
from tests.test_app import SEARCH, add_offer, ola  # noqa: F401  (ola is a fixture)


def sent_mails(monkeypatch) -> list[tuple[str, str, str]]:
    box: list[tuple[str, str, str]] = []
    monkeypatch.setattr(mail, "send", lambda to, subject, text: box.append((to, subject, text)) or True)
    return box


def test_a_fetch_that_brings_new_matches_sends_one_mail(ola, db, monkeypatch):  # noqa: F811
    box = sent_mails(monkeypatch)
    old = add_offer(db, 1)
    ola.put("/api/search", json=SEARCH)
    search = db.scalar(select(Search))
    search.searched_at = datetime.now(UTC) - timedelta(hours=1)
    old.first_seen_at = datetime.now(UTC) - timedelta(days=2)
    db.commit()
    add_offer(db, 2, title="Senior React Developer")
    rejected = add_offer(db, 3, title="Frontend Developer 3")
    assert ola.post("/api/offers/marks", json={"changes": [{"id": rejected.id, "gone": True}]}).status_code == 204
    assert notify.notify_new(db) == 1
    (to, subject, text), = box
    assert to == "ola@example.com" and subject == "rpjob: 1 nowa oferta dla Ciebie"
    assert "Senior React Developer" in text and "Fullstack Developer 1" not in text and "Frontend Developer 3" not in text
    assert "doszła 1 nowa oferta, pasująca" in text and "20–28 tys." in text
    # The next fetch brings nothing: no second mail
    assert notify.notify_new(db) == 0 and len(box) == 1


def test_the_switch_off_means_no_mail(ola, db, monkeypatch):  # noqa: F811
    box = sent_mails(monkeypatch)
    ola.put("/api/search", json=SEARCH)
    search = db.scalar(select(Search))
    search.searched_at, search.notify = datetime.now(UTC) - timedelta(hours=1), False
    db.commit()
    add_offer(db, 1)
    assert notify.notify_new(db) == 0 and box == []


def test_many_new_offers_name_the_best_few():
    views = [{"id": i, "t": f"Oferta {i}", "c": "Firma", "mode": "zdalnie", "s": 9 - i / 10, "pay": [], "est": None} for i in range(9)]
    subject, text = notify.message(views)
    assert subject == "rpjob: 9 nowych ofert dla Ciebie"
    assert "doszło 9 nowych ofert, pasujących" in text and "Oferta 5" in text and "Oferta 6" not in text and "i 3 więcej." in text
    assert "bez stawki" in text
