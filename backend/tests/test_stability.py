"""What the API must stand: bodies too large, files that unpack to far more than they weigh,
writes that arrive together, and data the database refuses."""

import io
import zipfile
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime

import pytest
from sqlalchemy import delete, func, select

from rpjob.models import Company, LoginCode, Offer, RateLimit
from rpjob.services import cv as cv_service
from rpjob.services import cvfacts

# --- the size of a request ---------------------------------------------------------------------


def test_a_body_that_says_it_is_too_long_is_turned_away_unread(client):
    r = client.put("/api/flow", content=b"x" * (600 * 1024), headers={"Content-Type": "application/json"})
    assert r.status_code == 413
    # The upload may be as large as a CV may, and no larger
    big = client.post("/api/cv", files={"file": ("cv.pdf", b"%PDF-" + b"0" * (7 * 1024 * 1024), "application/pdf")})
    assert big.status_code == 413


def test_a_body_of_unsaid_length_is_counted_as_it_comes(client):
    def chunks():
        for _ in range(700):
            yield b"x" * 1024

    r = client.put("/api/flow", content=chunks(), headers={"Content-Type": "application/json"})
    assert r.status_code == 413


def test_an_ordinary_request_is_not_in_the_way(as_user):
    assert as_user().put("/api/flow", json={"picks": ["React"], "sel": 1}).status_code == 204


# --- files that are more than they weigh -------------------------------------------------------


def docx_with(parts: dict[str, bytes]) -> bytes:
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
        for name, data in parts.items():
            z.writestr(name, data)
    return buf.getvalue()


BODY = b'<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body/></w:document>'


def test_a_docx_that_unpacks_to_too_much_is_refused_before_it_is_unpacked():
    data = docx_with({"word/document.xml": b" " * (cvfacts.DOCX_BODY_MAX + 1)})
    assert len(data) < 100_000
    with pytest.raises(ValueError, match="Za duży dokument"):
        cv_service.extract_candidates(data, "cv.docx")


def test_a_docx_header_that_unpacks_to_too_much_is_left_unread():
    # The body is the CV; a page header past its limit is skipped, not unpacked, and the file is still read
    data = docx_with({"word/document.xml": BODY, "word/header1.xml": b" " * (cvfacts.DOCX_PART_MAX + 1)})
    assert len(data) < 100_000
    texts, _pages = cv_service.extract_candidates(data, "cv.docx")
    assert texts == [""]


def test_a_pdf_of_too_many_pages_is_not_read():
    from pypdf import PdfWriter

    writer = PdfWriter()
    for _ in range(cv_service.MAX_PDF_PAGES + 1):
        writer.add_blank_page(width=200, height=200)
    buf = io.BytesIO()
    writer.write(buf)
    with pytest.raises(ValueError, match="stron"):
        cv_service.extract_candidates(buf.getvalue(), "cv.pdf")


# --- writes that arrive together ---------------------------------------------------------------


def together(*calls):
    with ThreadPoolExecutor(len(calls)) as pool:
        return [f.result().status_code for f in [pool.submit(c) for c in calls]]


def test_two_first_writes_at_once_both_succeed(as_user, db):
    company = Company(name="Firma", key="firma")
    db.add(company)
    db.flush()
    now = datetime.now(UTC)
    db.add(Offer(dedupe_key="k", company_id=company.id, title="T", mode="remote", active=True, first_seen_at=now, last_seen_at=now))
    db.commit()
    offer = db.scalar(select(Offer.id))
    writes = [
        ("put", "/api/flow", {"picks": ["React"], "sel": 1}, 204),
        ("post", "/api/offers/marks", {"changes": [{"id": offer, "seen": True}]}, 204),
        ("put", "/api/search", {"techs": ["React"]}, 200),
        ("put", f"/api/applications/{offer}", {"d": ["2026-11-01", None, None], "ev": []}, 204),
    ]
    for i in range(8):
        me = as_user(f"u{i}@example.com")
        calls = [(lambda me=me, w=w: me.request(w[0], w[1], json=w[2])) for w in writes for _ in range(2)]
        assert together(*calls) == [w[3] for w in writes for _ in range(2)], i


# --- data the database refuses -----------------------------------------------------------------


def test_what_the_database_cannot_hold_is_the_requests_fault(as_user, client, db):
    me = as_user()
    assert client.post("/api/auth/email/start", json={"email": "a\x00b@example.com"}).status_code == 422
    assert me.put("/api/applications/1099511627776", json={"d": ["2026-11-01", None, None]}).status_code == 404
    assert me.delete("/api/applications/1099511627776").status_code == 204
    assert me.post("/api/offers/marks", json={"changes": [{"id": 2**70, "seen": True}]}).status_code == 422
    assert me.put("/api/flow", json={"draft": {"city": "zero\x00byte"}}).status_code == 422
    assert me.put("/api/search", json={"cities": ["zero\x00byte"]}).status_code == 422


# --- the limits of signing in ------------------------------------------------------------------


def test_addresses_that_get_no_code_do_not_use_up_the_codes_of_those_that_do(client, make_user, db):
    make_user("ola@example.com")
    for i in range(110):
        if i % 10 == 0:
            # Each asker may ask ten times an hour: the next ten come from someone else
            db.execute(delete(RateLimit).where(RateLimit.key.like("email-start:ip:%")))
            db.commit()
        assert client.post("/api/auth/email/start", json={"email": f"nobody{i}@example.com"}).status_code == 204
    db.execute(delete(RateLimit).where(RateLimit.key.like("email-start:ip:%")))
    db.commit()
    assert client.post("/api/auth/email/start", json={"email": "ola@example.com"}).status_code == 204
    assert db.scalar(select(func.count()).select_from(LoginCode)) == 1


def test_one_ipv6_network_is_one_asker():
    from rpjob.api.auth import _counted_as

    assert _counted_as("2001:db8:1:2::1") == _counted_as("2001:db8:1:2:ffff::9") == "2001:db8:1:2::/64"
    assert _counted_as("2001:db8:1:3::1") != _counted_as("2001:db8:1:2::1")
    assert _counted_as("203.0.113.7") == "203.0.113.7"
    assert _counted_as(None) is None
