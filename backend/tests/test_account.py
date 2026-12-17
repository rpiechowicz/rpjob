"""The account's own page, through the API: the invitations a person makes, the ways out (the other
sessions, the CV, the account), and where the offers come from."""

from datetime import UTC, datetime, timedelta

from sqlalchemy import select

from rpjob.api.account import OPEN_INVITES
from rpjob.models import Application, AuthSession, CvDocument, FetchRun, Invite, User
from rpjob.services import accounts
from tests.test_app import add_offer, ola, state, upload  # noqa: F401  (ola is a fixture)


def page(client) -> dict:
    r = client.get("/api/account")
    assert r.status_code == 200
    return r.json()


def test_the_page_says_who_is_signed_in(as_user):
    client = as_user()
    got = page(client)
    assert got["email"] == "ola@example.com" and got["sessions"] == 1 and got["since"] > 0
    assert got["invites"] == [] and got["invitesLeft"] == OPEN_INVITES
    assert [s["key"] for s in got["sources"]][0] == "nfj" and got["nextFetchAt"] > 0


def test_nobody_signed_in_sees_no_account(client):
    assert client.get("/api/account").status_code == 401
    assert client.post("/api/account/invites", json={}).status_code == 401
    assert client.delete("/api/account").status_code == 401


def test_an_invitation_is_a_link_shown_once(as_user, db):
    client = as_user()
    made = client.post("/api/account/invites", json={"note": "Kuba z pracy"})
    assert made.status_code == 200
    url = made.json()["url"]
    token = url.rsplit("/", 1)[-1].split("=")[-1]
    assert accounts.valid_invite(db, token) is not None
    listed = page(client)["invites"]
    assert len(listed) == 1 and listed[0]["state"] == "open" and listed[0]["note"] == "Kuba z pracy"
    # Only its hash is kept: the listing cannot give the link again
    assert token not in str(listed)
    assert page(client)["invitesLeft"] == OPEN_INVITES - 1


def test_an_invitation_can_be_kept_for_one_address(as_user, make_user):
    make_user("jan@example.com")
    client = as_user()
    assert client.post("/api/account/invites", json={"email": "to nie adres"}).status_code == 422
    # An address that has an account already gets no other answer than one that has none
    assert client.post("/api/account/invites", json={"email": "jan@example.com"}).status_code == 200
    made = client.post("/api/account/invites", json={"email": " Ewa@Example.com "})
    assert made.status_code == 200
    assert page(client)["invites"][0]["email"] == "ewa@example.com"


def test_only_so_many_invitations_are_made_in_a_day(as_user):
    from rpjob.api.account import INVITES_PER_DAY

    client = as_user()
    for _ in range(INVITES_PER_DAY):
        made = client.post("/api/account/invites", json={})
        assert made.status_code == 200
        client.delete(f"/api/account/invites/{made.json()['id']}")
    assert client.post("/api/account/invites", json={}).status_code == 429


def test_only_so_many_invitations_wait_at_once(as_user):
    client = as_user()
    for _ in range(OPEN_INVITES):
        assert client.post("/api/account/invites", json={}).status_code == 200
    assert client.post("/api/account/invites", json={}).status_code == 409
    first = page(client)["invites"][0]["id"]
    assert client.delete(f"/api/account/invites/{first}").status_code == 204
    assert client.post("/api/account/invites", json={}).status_code == 200


def test_an_invitation_taken_back_lets_nobody_in(as_user, db):
    client = as_user()
    made = client.post("/api/account/invites", json={}).json()
    token = made["url"].rsplit("/", 1)[-1].split("=")[-1]
    assert client.delete(f"/api/account/invites/{made['id']}").status_code == 204
    db.expire_all()
    assert accounts.valid_invite(db, token) is None
    assert page(client)["invites"][0]["state"] == "revoked"


def test_one_persons_invitations_are_not_anothers(as_user, db):
    ola_, jan = as_user(), as_user("jan@example.com")
    made = ola_.post("/api/account/invites", json={}).json()
    assert page(jan)["invites"] == []
    assert jan.delete(f"/api/account/invites/{made['id']}").status_code == 404
    db.expire_all()
    assert db.get(Invite, made["id"]).revoked_at is None


def test_the_other_sessions_can_be_ended(as_user, db):
    here, there = as_user(), as_user()
    assert page(here)["sessions"] == 2
    assert here.post("/api/account/sessions/end-others").status_code == 204
    assert page(here)["sessions"] == 1
    assert there.get("/api/account").status_code == 401


def test_the_cv_can_be_deleted_and_the_rest_stays(ola, db):  # noqa: F811
    offer = add_offer(db, 1)
    sent = {"reach": 0, "d": ["2026-11-03", None, None], "closed": "", "dc": None, "next": "", "term": "", "short": "", "when": "",
            "note": "", "ev": [["2026-11-03", "Wysłano CV", ""]]}
    assert ola.put(f"/api/applications/{offer.id}", json=sent).status_code == 204
    assert ola.delete("/api/account/cv").status_code == 204
    assert state(ola)["cv"] is None
    db.expire_all()
    assert db.scalar(select(CvDocument)) is None
    assert db.scalar(select(Application)) is not None
    # And the app takes a CV again
    assert upload(ola).status_code == 200


def test_the_account_can_be_deleted_for_good(ola, as_user, db):  # noqa: F811
    jan = as_user("jan@example.com")
    add_offer(db, 1)
    token = ola.post("/api/account/invites", json={}).json()["url"].rsplit("/", 1)[-1].split("=")[-1]
    assert accounts.valid_invite(db, token) is not None
    assert ola.delete("/api/account").status_code == 204
    assert ola.get("/api/account").status_code == 401
    db.expire_all()
    # The invitation it made and nobody used lets nobody in any more
    assert accounts.valid_invite(db, token) is None
    assert [u.email for u in db.scalars(select(User))] == ["jan@example.com"]
    assert db.scalar(select(CvDocument)) is None
    assert db.scalar(select(AuthSession).where(AuthSession.user_id != db.scalar(select(User.id)))) is None
    assert jan.get("/api/account").status_code == 200


def test_the_sources_say_how_the_last_fetch_went(as_user, db):
    now = datetime.now(UTC)
    add_offer(db, 1)
    db.add(FetchRun(source="nfj", started_at=now - timedelta(hours=9), finished_at=now - timedelta(hours=8), status="ok",
                    stats={"created": 12, "gone": 3}))
    db.add(FetchRun(source="nfj", started_at=now - timedelta(hours=1), finished_at=now - timedelta(minutes=59), status="failed", error="x"))
    db.commit()
    nfj = page(as_user())["sources"][0]
    assert nfj["name"] == "No Fluff Jobs" and nfj["adverts"] == 1
    assert nfj["status"] == "failed" and nfj["created"] == 12 and nfj["gone"] == 3
    assert 0 < nfj["goodAt"] < nfj["lastAt"]
