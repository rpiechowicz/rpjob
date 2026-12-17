"""What the app keeps for a person, through the API: the CV and its reading, the first run's
state, the search and its offers, the marks, the applications."""

import io
from datetime import UTC, datetime, timedelta

import pytest
from fastapi.testclient import TestClient
from pydantic import SecretStr
from sqlalchemy import select

from rpjob.api.dev import SAMPLE_CV
from rpjob.config import get_settings
from rpjob.main import create_app
from rpjob.models import Company, CvDocument, Offer, OfferSource, User
from rpjob.services import accounts

SAMPLE = SAMPLE_CV.read_text(encoding="utf-8")
DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
JAN = "jan@example.com"
#: The sample CV's search: what its reading hands to the requirements
SEARCH = {"techs": ["React", "TypeScript"], "roles": ["Fullstack", "Frontend"], "levels": ["Senior"], "cities": ["Kraków"],
          "langs": {"pl": 7, "en": 5}}


def docx(text: str) -> bytes:
    from docx import Document

    doc = Document()
    for line in text.splitlines():
        doc.add_paragraph(line)
    buf = io.BytesIO()
    doc.save(buf)
    return buf.getvalue()


def upload(client: TestClient, text: str = SAMPLE, name: str = "CV_Ola.docx", pending: bool = False):
    return client.post("/api/cv", params={"pending": pending}, files={"file": (name, docx(text), DOCX)})


def add_offer(db, n: int, **over) -> Offer:
    """A remote senior fullstack job: React and Node.js required, Docker welcome, 20-28 thousand on B2B, English B2."""
    now = datetime.now(UTC)
    company = Company(name=f"Firma {n}", key=f"firma-{n}")
    db.add(company)
    db.flush()
    fields = {
        "title": f"Fullstack Developer {n}", "category": "fullstack", "seniority": ["Senior"], "b2b_min": 20_000, "b2b_max": 28_000,
        "pay_raw": {"b2b": {"min": 20_000.0, "max": 28_000.0, "period": "Month", "currency": "PLN"}},
        "mode": "remote", "cities": ["Kraków"], "must_skills": ["React", "Node.js"], "nice_skills": ["Docker"],
        "languages": [{"code": "en", "level": "B2", "must": True}], "posted_at": now - timedelta(days=2),
        "expires_at": now + timedelta(days=20), **over,
    }
    offer = Offer(company_id=company.id, dedupe_key=f"offer-{n}", first_seen_at=now, last_seen_at=now, **fields)
    db.add(offer)
    db.flush()
    db.add(OfferSource(offer_id=offer.id, source="nfj", external_id=f"nfj-{n}", url=f"https://example.com/job/{n}", last_seen_at=now))
    db.commit()
    return offer


@pytest.fixture
def ola(as_user) -> TestClient:
    """Ola, signed in, her CV on file."""
    client = as_user()
    assert upload(client).status_code == 200
    return client


def state(client: TestClient) -> dict:
    r = client.get("/api/app")
    assert r.status_code == 200
    return r.json()


# --- the account and the CV -------------------------------------------------------------------


def test_a_new_account_has_nothing_yet(as_user):
    s = state(as_user())
    assert s["user"] == {"email": "ola@example.com", "name": None}
    assert (s["cv"], s["search"], s["last"], s["flow"], s["applications"]) == (None, None, None, {}, [])
    assert (s["searchedAt"], s["seenAt"]) == (0, 0)
    assert s["marks"] == {"seen": [], "saved": [], "gone": []}
    assert {"React", "TypeScript", "PostgreSQL"} <= set(s["techs"])  # the names the requirements are typed from
    assert s["adverts"] == 0
    assert s["fetch"]["nextAt"] > datetime.now(UTC).timestamp() * 1000


def test_an_uploaded_cv_is_read_and_kept(as_user):
    client = as_user()
    r = upload(client)
    assert r.status_code == 200
    cv = r.json()["cv"]
    assert cv["file"]["name"] == "CV_Ola.docx" and cv["file"]["kind"] == "DOCX"
    assert cv["facts"] == {"techs": ["React", "TypeScript"], "roles": ["Fullstack", "Frontend"], "level": "Senior", "city": "Kraków",
                           "langs": {"en": 5, "pl": 7}, "near": ["REST API", "SQL"]}
    assert cv["profile"]["name"] == "Rafał P." and cv["profile"]["positions"] == 3
    assert [k["name"] for k in cv["skills"]][:2] == ["React", "TypeScript"]
    assert [c["names"] for c in cv["checks"]] == [["Vue.js"]]  # named once, with "trochę": the person is asked
    assert [section["title"] for section in cv["paper"]] == ["Doświadczenie", "Umiejętności", "Języki", "Edukacja"]
    assert state(client)["cv"] == cv


def test_what_cannot_be_a_cv_is_refused_in_the_apps_words(as_user, monkeypatch):
    client = as_user()
    r = client.post("/api/cv", files={"file": ("cv.txt", SAMPLE.encode(), "text/plain")})
    assert (r.status_code, r.json()["detail"]) == (422, "Obsługujemy PDF i DOCX")
    r = upload(client, "Jan K.")
    assert r.status_code == 422 and "prawie nie ma tekstu" in r.json()["detail"]
    r = client.post("/api/cv", files={"file": ("cv.pdf", b"not a pdf at all", "application/pdf")})
    assert r.status_code == 422
    monkeypatch.setattr("rpjob.api.cv.MAX_BYTES", 1000)
    r = upload(client)
    assert (r.status_code, r.json()["detail"]) == (413, "Plik jest większy niż 5 MB")
    assert state(client)["cv"] is None


def test_the_first_runs_state_is_kept_until_another_cv_starts_it_again(ola):
    flow = {"picks": ["React"], "checks": {"hedge-Vue.js": True}, "draft": {"techs": ["React"]}, "seed": ["React"], "sel": 3,
            "done": {"0": True, "1": True}}
    assert ola.put("/api/flow", json=flow).status_code == 204
    assert state(ola)["flow"] == flow
    assert ola.put("/api/flow", json={**flow, "sel": 9}).status_code == 422
    assert ola.put("/api/flow", json={**flow, "draft": {"x": "y" * 20_000}}).status_code == 413
    assert upload(ola).status_code == 200
    assert state(ola)["flow"] == {}


# --- the search and its offers ----------------------------------------------------------------


def test_nothing_is_searched_before_the_requirements_are_saved(ola):
    assert ola.get("/api/offers").status_code == 409
    assert ola.post("/api/search/run").status_code == 409
    assert ola.put("/api/search/notify", json={"on": False}).status_code == 409


def test_the_search_is_saved_as_the_sheet_says_it(ola):
    r = ola.put("/api/search", json={**SEARCH, "techs": ["react", "TS", "React"], "excl": ["php"], "minPay": 18_000, "contracts": ["b2b"]})
    assert r.status_code == 200
    saved = r.json()
    assert saved == {"techs": ["React", "TypeScript"], "all": False, "roles": ["Fullstack", "Frontend"], "levels": ["Senior"],
                     "remote": True, "hybrid": True, "office": True, "cities": ["Kraków"], "minPay": 18_000, "noPay": False,
                     "contracts": ["b2b"], "langs": {"en": 5, "pl": 7}, "excl": ["PHP"]}
    s = state(ola)
    assert s["search"] == saved
    assert (s["searchedAt"], s["last"]) == (0, None)  # saved is not yet searched
    # Saved again, it replaces the one before: a person has one search
    assert ola.put("/api/search", json={**SEARCH, "levels": ["Mid"]}).json()["levels"] == ["Mid"]


def test_running_the_search_counts_the_funnel_and_gives_the_offers(ola, db):
    best = add_offer(db, 1, must_skills=["React", "TypeScript"], nice_skills=["Docker"])
    good = add_offer(db, 2, must_skills=["React", "Java", "Kubernetes"], nice_skills=[])
    add_offer(db, 3, must_skills=["Java"], nice_skills=[])             # no React, no TypeScript
    add_offer(db, 4, title="Backend Developer 4", category="backend")  # another role
    add_offer(db, 5, languages=[{"code": "de", "level": "B2", "must": True}])  # German required
    add_offer(db, 6, active=False)                                    # no longer listed
    assert ola.put("/api/search", json=SEARCH).status_code == 200
    run = ola.post("/api/search/run").json()
    assert run["funnel"] == [5, 4, 3, 3, 3, 3, 3, 2, 2]
    # The second lacks Java and Kubernetes: Docker in the CV is close to Kubernetes (half of it), and React and Java, named by
    # most of these adverts, weigh less than Kubernetes
    assert run["scores"] == [10.0, 7.0]
    assert (run["companies"], run["remotePct"], run["source"]) == (2, 100, "No Fluff Jobs, JustJoin.it, solid.jobs · branża IT")
    s = state(ola)
    assert s["searchedAt"] > 0 and s["last"] == {"left": 2, "of": 5} and s["adverts"] == 5
    assert s["techs"][:2] == ["React", "Docker"]  # what the adverts name most often comes first

    answer = ola.get("/api/offers").json()
    first, second = answer["offers"]
    assert (first["id"], second["id"]) == (best.id, good.id)
    assert (first["t"], first["c"], first["s"], first["parts"]) == ("Fullstack Developer 1", "Firma 1", 10.0, [5.0, 1.0, 1.5, 1.5, 1.0])
    assert first["mu"] == [["React", 1], ["TypeScript", 1]] and second["mu"] == [["React", 1], ["Java", 0], ["Kubernetes", 0]]
    assert first["pay"][0][0] == "20 000 – 28 000 zł" and first["top"] == 28_000
    assert (first["mode"], first["lv"], first["la"], first["u"]) == ("zdalnie", "Senior", ["angielski B2"], "https://example.com/job/1")
    assert (first["d"], first["left"], first["nw"]) == (2, 20, 0)
    # What these offers ask for and the CV has not: the CV tab shows it
    assert answer["gaps"]["offers"] == 2
    assert [(g["name"], g["offers"], g["required"]) for g in answer["gaps"]["items"]] == [("Java", 1, 1), ("Kubernetes", 1, 1)]


def test_a_skill_the_person_confirmed_counts_like_one_the_cv_gave(ola, db):
    add_offer(db, 1, must_skills=["React", "Vue.js"], nice_skills=[])
    ola.put("/api/search", json=SEARCH)
    assert ola.post("/api/search/run").json()["scores"] == [7.0]
    ola.put("/api/flow", json={"checks": {"hedge-Vue.js": True}})
    # Confirmed, it counts like a skill the CV lists without dates (0.85 of one used in a job lately)
    assert ola.post("/api/search/run").json()["scores"] == [9.1]
    assert ola.get("/api/offers").json()["offers"][0]["mu"] == [["React", 1], ["Vue.js", 1]]


def test_marks_are_left_on_offers_one_by_one(ola, db):
    a, b = add_offer(db, 1), add_offer(db, 2)
    marks = lambda: state(ola)["marks"]  # noqa: E731
    changes = [{"id": a.id, "seen": True, "saved": True}, {"id": b.id, "gone": True}, {"id": 999, "seen": True}]
    r = ola.post("/api/offers/marks", json={"changes": changes})
    assert r.status_code == 204
    assert marks() == {"seen": [a.id], "saved": [a.id], "gone": [b.id]}  # an offer that is not there is passed over
    # Only what is given changes
    ola.post("/api/offers/marks", json={"changes": [{"id": a.id, "saved": False}, {"id": b.id, "gone": False, "seen": True}]})
    assert {k: sorted(v) for k, v in marks().items()} == {"seen": [a.id, b.id], "saved": [], "gone": []}


def test_an_open_offer_gets_its_whole_description(ola, db):
    text = "\n".join(f"Akapit {i}: " + "słowo " * 30 for i in range(20))
    o = add_offer(db, 1, description=text)
    ola.put("/api/search", json=SEARCH)
    ola.post("/api/search/run")
    view = ola.get("/api/offers").json()["offers"][0]
    assert view["dx"] == 1 and len("\n".join(view["de"])) < len(text)  # the list sends only the start
    assert ola.get(f"/api/offers/{o.id}/about").json() == {"text": text}
    assert ola.get("/api/offers/999999/about").status_code == 404


def test_opening_the_list_is_remembered_for_the_next_visit(ola):
    ola.put("/api/search", json=SEARCH)
    assert state(ola)["seenAt"] == 0
    assert ola.post("/api/offers/opened").status_code == 204
    assert state(ola)["seenAt"] > 0
    assert state(ola)["notify"] is True
    assert ola.put("/api/search/notify", json={"on": False}).status_code == 204
    assert state(ola)["notify"] is False


# --- applications -----------------------------------------------------------------------------


def test_an_application_is_kept_whole_and_can_be_taken_back(ola, db):
    offer = add_offer(db, 1)
    ola.put("/api/search", json=SEARCH)
    sent = {"reach": 0, "d": ["2026-11-03", None, None], "closed": "", "dc": None, "next": "", "term": "", "short": "", "when": "",
            "note": "", "ev": [["2026-11-03", "Wysłano CV", ""]]}
    assert ola.put(f"/api/applications/{offer.id}", json=sent).status_code == 204
    (kept,) = state(ola)["applications"]
    assert kept["id"] == str(offer.id) and {k: kept[k] for k in sent} == sent
    assert kept["offer"] == {"t": "Fullstack Developer 1", "c": "Firma 1", "sz": "", "s": 10.0, "mode": "zdalnie", "lv": "Senior",
                             "u": "https://example.com/job/1", "pay": kept["offer"]["pay"]}
    assert kept["offer"]["pay"]["short"] == "20–28 tys."

    talks = {**sent, "reach": 1, "d": ["2026-11-03", "2026-11-09", None], "next": "Rozmowa techniczna", "term": "12 lis, 10:00",
             "short": "12 lis", "note": "Pytać o zespół", "ev": [["2026-11-09", "Zaproszenie na rozmowę", "telefon"], *sent["ev"]]}
    assert ola.put(f"/api/applications/{offer.id}", json=talks).status_code == 204
    (kept,) = state(ola)["applications"]
    assert {k: kept[k] for k in talks} == talks

    assert ola.put("/api/applications/999", json=sent).status_code == 404
    assert ola.put(f"/api/applications/{offer.id}", json={**sent, "closed": "lost"}).status_code == 422
    assert ola.delete(f"/api/applications/{offer.id}").status_code == 204
    assert state(ola)["applications"] == []
    assert ola.delete(f"/api/applications/{offer.id}").status_code == 204  # taken back twice is taken back


# --- a newer CV -------------------------------------------------------------------------------


NEWER = SAMPLE.replace("praca w zespole Scrum.", "wdrożenia na Kubernetes.").replace(", Git, Linux, Tailwind", ", Git, Tailwind, Java")
assert NEWER.count("Kubernetes") == 1 and NEWER.count("Java") == 3  # JavaScript twice, and the one added


def test_a_newer_cv_waits_beside_the_one_on_file_until_it_is_taken(ola, db):
    add_offer(db, 1, must_skills=["React", "Kubernetes"], nice_skills=["Java"])
    ola.put("/api/search", json=SEARCH)
    ola.put("/api/flow", json={"checks": {"hedge-Vue.js": True, "gone-with-the-old-cv": True}})
    before = state(ola)["cv"]

    r = upload(ola, NEWER, "CV_Ola_2.docx", pending=True)
    assert r.status_code == 200
    body = r.json()
    assert body["cv"]["file"]["name"] == "CV_Ola_2.docx"
    new = {line["name"]: line for line in body["diff"]["lines"] if line["kind"] == "new"}
    assert set(new) == {"Kubernetes", "Java"}
    assert body["diff"]["fresh"] == {"Kubernetes": "nowa", "Java": "nowa"}
    assert body["diff"]["note"].startswith("Kubernetes albo Java wymienia 1 z 1 Twoich ofert. Przestaną")
    assert "poziom Senior" in body["diff"]["same"]  # what the newer CV leaves as it was, in a sentence
    assert state(ola)["cv"] == before  # nothing changes until the person says so

    taken = ola.post("/api/cv/accept")
    assert taken.status_code == 200 and taken.json()["cv"]["file"]["name"] == "CV_Ola_2.docx"
    s = state(ola)
    assert s["cv"]["file"]["name"] == "CV_Ola_2.docx"
    assert s["flow"]["checks"] == {"hedge-Vue.js": True}  # still asked about; the other question went with the old CV
    assert s["search"] is not None  # the search stays as it was
    assert ola.get("/api/offers").json()["offers"][0]["mu"] == [["React", 1], ["Kubernetes", 1]]
    assert ola.post("/api/cv/accept").status_code == 404


def test_a_newer_cv_can_be_left(ola, db):
    assert upload(ola, NEWER, "CV_Ola_2.docx", pending=True).status_code == 200
    assert ola.delete("/api/cv/pending").status_code == 204
    assert ola.post("/api/cv/accept").status_code == 404
    assert state(ola)["cv"]["file"]["name"] == "CV_Ola.docx"
    assert db.scalar(select(CvDocument).where(CvDocument.pending)) is None


def test_the_same_cv_again_changes_nothing(ola):
    diff = upload(ola, SAMPLE, "CV_Ola_kopia.docx", pending=True).json()["diff"]
    assert (diff["lines"], diff["fresh"], diff["note"]) == ([], {}, "")


def test_there_is_nothing_to_compare_a_first_cv_with(as_user):
    assert upload(as_user(), pending=True).status_code == 409


# --- whose is whose ---------------------------------------------------------------------------


def test_what_is_one_persons_is_not_anothers(ola, as_user, db):
    offer = add_offer(db, 1)
    ola.put("/api/search", json=SEARCH)
    ola.post("/api/search/run")
    ola.post("/api/offers/marks", json={"changes": [{"id": offer.id, "saved": True}]})
    ola.put(f"/api/applications/{offer.id}", json={"d": ["2026-11-03", None, None]})
    jan = as_user(JAN)
    s = state(jan)
    assert (s["cv"], s["search"], s["applications"], s["marks"]["saved"]) == (None, None, [], [])
    assert jan.get("/api/offers").status_code == 409
    jan.delete(f"/api/applications/{offer.id}")
    assert len(state(ola)["applications"]) == 1


# --- the local tools --------------------------------------------------------------------------


def test_the_local_tools_are_not_there_unless_switched_on(client, monkeypatch):
    assert client.post("/api/dev/demo", json={}).status_code in (401, 404)
    settings = get_settings()
    monkeypatch.setattr(settings, "dev_tools", True)
    monkeypatch.setattr(settings, "app_url", "https://rpjob.example.com")
    monkeypatch.setattr(settings, "secret_key", SecretStr("s" * 43))
    accounts.server_secret.cache_clear()
    try:
        with pytest.raises(RuntimeError, match="DEV_TOOLS"):
            create_app()
    finally:
        accounts.server_secret.cache_clear()  # the secret read for "production" is not the tests' own


def test_the_local_tools_put_the_sample_account_in_place(db, _clean_tables, monkeypatch):
    settings = get_settings()
    monkeypatch.setattr(settings, "dev_tools", True)
    browser = TestClient(create_app(), headers={"Origin": settings.app_url})
    assert browser.post("/api/dev/demo", json={"email": "someone@elsewhere.org"}).status_code == 422
    assert browser.post("/api/dev/demo", json={}).status_code == 204
    s = state(browser)
    assert s["user"]["email"] == "rafal@example.com" and s["cv"]["file"] == {**s["cv"]["file"], "name": "CV_Rafal_2026.pdf", "pages": 2}
    browser.put("/api/search", json=SEARCH)
    browser.post("/api/search/run")
    assert browser.post("/api/dev/age", json={"days": 3}).status_code == 204
    s = state(browser)
    ago = datetime.now(UTC).timestamp() * 1000 - s["searchedAt"]
    assert 2.9 * 86_400_000 < ago < 3.1 * 86_400_000 and s["seenAt"] == s["searchedAt"]
    # Asked for again, the account starts from nothing
    assert browser.post("/api/dev/demo", json={}).status_code == 204
    assert state(browser)["search"] is None
    assert db.scalar(select(User).where(User.email == "rafal@example.com")) is not None
    # The signed-in account can be set back to its first day: still there and signed in, with nothing of its own
    browser.put("/api/search", json=SEARCH)
    assert state(browser)["search"] is not None
    assert browser.post("/api/dev/reset", json={}).status_code == 204
    s = state(browser)
    assert s["user"]["email"] == "rafal@example.com" and s["cv"] is None and s["search"] is None and s["applications"] == []
    assert browser.post("/api/dev/demo", json={}).status_code == 204
    # A made-up account can be taken away whole; a real address is never touched
    assert browser.post("/api/dev/forget", json={"email": "someone@elsewhere.org"}).status_code == 422
    assert browser.post("/api/dev/forget", json={}).status_code == 204
    db.expire_all()
    assert db.scalar(select(User).where(User.email == "rafal@example.com")) is None
    assert browser.get("/api/app").status_code == 401
    # The sign-in counters can be set back, so a walk through the gate can be repeated
    for _ in range(10):
        browser.post("/api/auth/email/start", json={"email": "rafal@example.com"})
    assert browser.post("/api/auth/email/start", json={"email": "rafal@example.com"}).status_code == 429
    assert browser.post("/api/dev/unlimit", json={}).status_code == 204
    assert browser.post("/api/auth/email/start", json={"email": "rafal@example.com"}).status_code == 204


# --- what the offers say beyond the advert ----------------------------------------------------


def test_the_offers_say_which_requirement_holds_back_the_most(ola, db):
    add_offer(db, 1)
    add_offer(db, 2, b2b_min=9_000, b2b_max=11_000)
    add_offer(db, 3, b2b_min=9_000, b2b_max=12_000)
    add_offer(db, 4, seniority=["Junior"], b2b_min=5_000, b2b_max=6_000)
    ola.put("/api/search", json={**SEARCH, "minPay": 18_000})
    got = ola.get("/api/offers").json()
    assert len(got["offers"]) == 1
    # Two adverts fail on pay alone; the junior one fails twice, so letting one requirement go would not bring it
    assert got["loosen"] == [{"key": "pay", "more": 2}]


def test_an_offer_says_its_portals_its_history_and_its_company(ola, db):
    from rpjob.services.ingest import _apply_pay

    offer = add_offer(db, 1)
    other = add_offer(db, 2, title="Fullstack Engineer")
    other.company_id = offer.company_id
    # The company's advert the search does not find is not shown
    outside = add_offer(db, 3, title="Java Developer", category="backend")
    outside.company_id = offer.company_id
    now = datetime.now(UTC)
    offer.first_seen_at, offer.posted_at, offer.renewed_at = now - timedelta(days=20), now - timedelta(days=20), now - timedelta(days=3)
    _apply_pay(offer, {"b2b_min": 22_000, "b2b_max": 30_000}, override=True)
    db.add(OfferSource(offer_id=offer.id, source="jjit", external_id="jj-1", url="https://example.com/jj/1", last_seen_at=now))
    db.commit()
    ola.put("/api/search", json=SEARCH)
    sent = {"reach": 1, "d": ["2026-11-03", "2026-11-09", None], "closed": "", "dc": None, "next": "", "term": "", "short": "", "when": "",
            "note": "", "ev": []}
    assert ola.put(f"/api/applications/{other.id}", json=sent).status_code == 204
    view = next(v for v in ola.get("/api/offers").json()["offers"] if v["id"] == offer.id)
    assert view["src"] == [["No Fluff Jobs", "https://example.com/job/1"], ["JustJoin.it", "https://example.com/jj/1"]]
    assert view["hist"][0].startswith("U nas od") and "(20 dni)" in view["hist"][0]
    assert view["hist"][1].startswith("Odnowione") and view["hist"][2].startswith("Stawka podniesiona")
    assert "było 20–28 tys. B2B" in view["hist"][2]
    assert view["de"] == [] and view["dx"] == 0
    assert view["co"]["n"] == 1 and view["co"]["of"][0][:2] == [other.id, "Fullstack Engineer"]
    assert view["co"]["ap"] == [["Fullstack Engineer", "rozmowy · 3.11.2026"]]


def test_the_applications_come_out_as_a_spreadsheet(ola, as_user, db):
    offer = add_offer(db, 1)
    sent = {"reach": 0, "d": ["2026-11-03", None, None], "closed": "", "dc": None, "next": "", "term": "", "short": "", "when": "",
            "note": "=1+1; pytać o zespół", "ev": [["2026-11-03", "Wysłano CV", ""]]}
    assert ola.put(f"/api/applications/{offer.id}", json=sent).status_code == 204
    r = ola.get("/api/applications/export.csv")
    assert r.status_code == 200 and r.headers["content-type"].startswith("text/csv")
    assert "attachment" in r.headers["content-disposition"]
    head, row = r.content.decode("utf-8-sig").strip().split("\r\n")
    assert head.startswith("Firma;Stanowisko;Stawka;Etap")
    assert row.startswith("Firma 1;Fullstack Developer 1;20–28 tys. B2B;CV wysłane;;2026-11-03;")
    # A note that looks like a formula is not one in the spreadsheet
    assert "\"'=1+1; pytać o zespół\"" in row and "https://example.com/job/1" in row
    # Another person's export has the heading only
    assert as_user(JAN).get("/api/applications/export.csv").content.decode("utf-8-sig").strip().count("\n") == 0


def test_a_formula_behind_a_space_or_a_tab_is_no_formula_either():
    from rpjob.api.applications import _safe

    tab = chr(9)
    assert _safe(" =1+1") == "' =1+1" and _safe(tab + "=1+1") == "'" + tab + "=1+1" and _safe(tab + "x") == "'" + tab + "x"
    assert _safe("Firma 1") == "Firma 1" and _safe("2026-11-03") == "2026-11-03" and _safe("") == ""


def test_each_change_of_pay_is_told_against_the_pay_that_followed():
    from zoneinfo import ZoneInfo

    from rpjob.services.offerview import history

    now = datetime.now(UTC)
    offer = Offer(first_seen_at=now - timedelta(days=12), b2b_min=24_000, b2b_max=30_000, pay_history=[
        {"at": (now - timedelta(days=9)).isoformat(), "b2b_min": 20_000, "b2b_max": 25_000},
        {"at": (now - timedelta(days=4)).isoformat(), "b2b_min": 16_000, "b2b_max": 20_000},
    ])
    lines = history(offer, now, ZoneInfo("Europe/Warsaw"))
    # 25 -> 20 -> 30: the first change took pay down, though the advert pays more now than it did at the start
    assert lines[1].startswith("Stawka obniżona") and "było 20–25 tys. B2B" in lines[1]
    assert lines[2].startswith("Stawka podniesiona") and "było 16–20 tys. B2B" in lines[2]


def test_an_advert_with_no_pay_gets_a_guess_from_similar_ones(ola, db):
    from rpjob.services import payguess

    for n in range(1, payguess.MIN_SAMPLE + 1):
        add_offer(db, n, b2b_min=18_000 + n * 100, b2b_max=24_000 + n * 100)
    bare = add_offer(db, 99, b2b_min=None, b2b_max=None, pay_raw={})
    ola.put("/api/search", json=SEARCH)
    views = {v["id"]: v for v in ola.get("/api/offers").json()["offers"]}
    est = [x.replace(chr(160), " ") for x in views[bare.id]["est"]]
    # The medians of the twelve lower and upper bounds, to the nearest 500 zł
    assert views[bare.id]["pay"] == [] and views[bare.id]["top"] == 0
    assert est[0] == "18 500 – 24 500 zł" and est[1] == "szacunek · netto miesięcznie · B2B"
    assert est[2] == "z 12 podobnych ofert: Fullstack, Senior" and est[3:] == ["~18,5–24,5 tys.", "szacunek · B2B", "≈ 110–146 zł / h"]
    # An advert that names its pay gets no guess
    assert all(v["est"] is None for i, v in views.items() if i != bare.id)


def test_too_few_similar_adverts_make_no_guess(ola, db):
    add_offer(db, 1)
    bare = add_offer(db, 2, b2b_min=None, b2b_max=None, pay_raw={})
    ola.put("/api/search", json=SEARCH)
    assert next(v for v in ola.get("/api/offers").json()["offers"] if v["id"] == bare.id)["est"] is None


def test_the_sheet_gets_the_start_of_the_adverts_description():
    from rpjob.services.offerview import ABOUT_CHARS, about

    assert about(None) == ([], 0)
    assert about("Pierwszy akapit.\n\nDrugi akapit.") == (["Pierwszy akapit.", "Drugi akapit."], 0)
    lines, more = about("słowo " * 400)
    assert more == 1 and lines[0].endswith("…") and len(lines[0]) <= ABOUT_CHARS + 1
