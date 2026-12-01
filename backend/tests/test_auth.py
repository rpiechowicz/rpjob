"""Signing in: the guard on every route, invites, e-mailed codes, sessions, the local dev code.

The app's rows are read through the `db` session, which keeps what it has loaded: after the app
changed a row, ask for its columns again (or `db.refresh(row)`) rather than trusting the object.
"""

import asyncio
import logging
import re
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta

import httpx
import pytest
from fastapi.routing import APIRoute, iter_route_contexts
from fastapi.testclient import TestClient
from pydantic import SecretStr, ValidationError
from sqlalchemy import func, select, update
from starlette.requests import Request
from typer.testing import CliRunner

from rpjob.api import cv
from rpjob.api.auth import PUBLIC_PATHS, client_of, current_user
from rpjob.config import Settings, get_settings
from rpjob.db import get_sessionmaker
from rpjob.main import app, create_app
from rpjob.models import AuthEvent, AuthSession, Invite, LoginCode, RateLimit, User
from rpjob.models.base import utcnow
from rpjob.services import accounts, mail

OLA = "ola@example.com"
JAN = "jan@example.com"
ORIGIN = {"Origin": get_settings().app_url}


@pytest.fixture
def mailbox(monkeypatch) -> list[tuple[str, str, str]]:
    """E-mails sent, instead of the API's log: (to, subject, text)."""
    sent: list[tuple[str, str, str]] = []
    monkeypatch.setattr("rpjob.services.mail.send", lambda to, subject, text: sent.append((to, subject, text)) or True)
    return sent


@pytest.fixture
def one_window(monkeypatch) -> None:
    """The limits' clock stopped: a test that counts up to a limit must not meet the turn of a
    window on its way."""
    now = utcnow()
    monkeypatch.setattr("rpjob.services.limits.utcnow", lambda: now)


@pytest.fixture
def production(monkeypatch):
    """The settings as in production (an https address), the server's secret read anew."""
    settings = get_settings()
    monkeypatch.setattr(settings, "app_url", "https://rpjob.example.com")
    monkeypatch.setattr(settings, "secret_key", SecretStr("s" * 43))
    accounts.server_secret.cache_clear()
    yield settings
    accounts.server_secret.cache_clear()


def _code(mail: tuple[str, str, str]) -> str:
    return mail[1].rsplit(" ", 1)[-1]


def _wrong(code: str) -> str:
    return f"{(int(code) + 1) % 1_000_000:06d}"


def _browser() -> TestClient:
    """Another browser with nobody signed in."""
    return TestClient(app, headers=ORIGIN)


def _start(client: TestClient, email: str = OLA, invite: str | None = None):
    return client.post("/api/auth/email/start", json={"email": email, "invite": invite})


def _verify(client: TestClient, code: str, email: str = OLA):
    return client.post("/api/auth/email/verify", json={"email": email, "code": code})


def _invite(db, email: str | None = None) -> str:
    _, token = accounts.create_invite(db, email=email)
    db.commit()
    return token


# --- the guard --------------------------------------------------------------------------------


def _dependencies(dependant):
    for sub in dependant.dependencies:
        yield sub.call
        yield from _dependencies(sub)


def _api_routes():
    return [ctx for ctx in iter_route_contexts(app.routes) if isinstance(ctx.original_route, APIRoute)]


def test_every_route_needs_a_session_but_the_ways_in():
    """A new route is closed unless it is put on the list of ways in on purpose."""
    open_paths = {ctx.path for ctx in _api_routes() if current_user not in set(_dependencies(ctx.dependant))}
    assert open_paths == PUBLIC_PATHS


def test_without_a_session_every_other_route_answers_401(client):
    asked = 0
    for ctx in _api_routes():
        if ctx.path in PUBLIC_PATHS:
            continue
        path = re.sub(r"\{[^}]+\}", "1", ctx.path)
        for method in ctx.methods - {"HEAD", "OPTIONS"}:
            assert client.request(method, path).status_code == 401, f"{method} {ctx.path}"
            asked += 1
    assert asked  # the list of routes was not empty
    assert client.get("/api/health").status_code == 200


def test_a_forged_or_stale_cookie_signs_nobody_in(client):
    client.cookies.set(get_settings().session_cookie, "made-up")
    assert client.get("/api/auth/me").status_code == 401


def test_writes_only_from_the_apps_own_pages(as_user):
    client = as_user()
    assert client.post("/api/auth/logout", headers={"Origin": "https://evil.example.com"}).status_code == 403
    client.headers.pop("Origin")
    assert client.post("/api/auth/logout").status_code == 403
    # Refused before it reached the route: still signed in
    assert client.get("/api/auth/me").status_code == 200
    # The other address the app is opened at locally (cors_origins) is its own page too
    assert client.post("/api/auth/logout", headers={"Origin": "http://127.0.0.1:5173"}).status_code == 204


def _post_cv(size: int, *, declared: bool) -> tuple[int, int]:
    """A file of this size posted to /api/cv by nobody signed in, handed over piece by piece as a
    server does: the answer's status, and how many bytes the API took before it answered."""
    body = (b'--b\r\nContent-Disposition: form-data; name="file"; filename="cv.pdf"\r\nContent-Type: application/pdf\r\n\r\n'
            + b"x" * size + b"\r\n--b--\r\n")
    pieces = [body[at:at + 65536] for at in range(0, len(body), 65536)]
    headers = [(b"origin", ORIGIN["Origin"].encode()), (b"content-type", b"multipart/form-data; boundary=b")]
    if declared:
        headers.append((b"content-length", str(len(body)).encode()))
    scope = {"type": "http", "asgi": {"version": "3.0"}, "http_version": "1.1", "method": "POST", "scheme": "http",
             "path": "/api/cv", "raw_path": b"/api/cv", "root_path": "", "query_string": b"", "headers": headers,
             "client": ("127.0.0.1", 50000), "server": ("127.0.0.1", 8000)}
    taken, sent = 0, []

    async def receive() -> dict:
        nonlocal taken
        if not pieces:
            return {"type": "http.disconnect"}
        piece = pieces.pop(0)
        taken += len(piece)
        return {"type": "http.request", "body": piece, "more_body": bool(pieces)}

    async def send(message: dict) -> None:
        sent.append(message)

    asyncio.run(app(scope, receive, send))
    return next(message["status"] for message in sent if message["type"] == "http.response.start"), taken


def test_a_request_longer_than_a_cv_is_refused_before_it_is_read():
    # No database: the refusal comes before anything asks who is there. Without it the whole
    # upload was taken (and put on the disk) before the route could say 401 or 413
    huge = 4 * cv.MAX_BYTES
    assert _post_cv(huge, declared=True) == (413, 0)
    status, taken = _post_cv(huge, declared=False)  # no length given (chunked): counted as it comes
    assert status == 413 and taken <= cv.MAX_BODY + 65536
    # A CV of the full size, in its form wrapping, still reaches the route (which wants a session)
    for declared in (True, False):
        status, taken = _post_cv(cv.MAX_BYTES, declared=declared)
        assert status == 401 and cv.MAX_BYTES < taken <= cv.MAX_BODY


def test_every_answer_carries_the_safety_headers(client):
    health = client.get("/api/health")
    assert health.headers["x-content-type-options"] == "nosniff"
    assert health.headers["x-frame-options"] == "DENY"
    assert "cache-control" not in health.headers
    assert client.get("/api/auth/me").headers["cache-control"] == "no-store"


def test_the_clients_address_comes_from_a_proxy_header_only_when_one_is_named(monkeypatch):
    def asked_from(header: bytes, value: bytes) -> str | None:
        return client_of(Request({"type": "http", "headers": [(header, value)], "client": ("10.0.0.7", 4711)})).ip

    assert asked_from(b"cf-connecting-ip", b"203.0.113.9") == "10.0.0.7"
    monkeypatch.setattr(get_settings(), "client_ip_header", "cf-connecting-ip")
    assert asked_from(b"cf-connecting-ip", b"203.0.113.9") == "203.0.113.9"
    assert asked_from(b"cf-connecting-ip", b"not an address") == "10.0.0.7"
    assert asked_from(b"x-forwarded-for", b"203.0.113.9") == "10.0.0.7"


# --- e-mailed codes ---------------------------------------------------------------------------


def test_signing_in_with_an_e_mailed_code(client, db, make_user, mailbox):
    make_user(name="Ola")

    assert _start(client, " Ola@Example.com ").status_code == 204
    assert [m[0] for m in mailbox] == [OLA]
    code = _code(mailbox[0])
    assert mailbox[0][1] == f"Kod do rpjob: {code}"
    assert f"w rpjob: {code[:3]} {code[3:]}" in mailbox[0][2] and "10 minut" in mailbox[0][2]

    signed = _verify(client, f"{code[:3]} {code[3:]}")  # typed as the mail shows it
    assert signed.status_code == 200
    assert signed.json() == {"email": OLA, "name": "Ola"}
    cookie = signed.headers["set-cookie"]
    assert cookie.startswith("rpjob_session=") and "HttpOnly" in cookie and "SameSite=lax" in cookie and "Path=/" in cookie

    assert client.get("/api/auth/me").json() == {"email": OLA, "name": "Ola"}
    assert db.scalar(select(User.last_login_at)) is not None
    assert db.scalars(select(AuthEvent.kind).order_by(AuthEvent.id)).all() == ["account_created", "code_sent", "login"]


def test_the_database_keeps_no_code_or_token_in_clear(client, db, mailbox):
    invite = _invite(db)
    _start(client, invite=invite)
    code = _code(mailbox[0])
    assert _verify(client, code).status_code == 200
    token = client.cookies[get_settings().session_cookie]

    stored_code = db.scalars(select(LoginCode.code_hash)).one()
    assert re.fullmatch(r"[0-9a-f]{64}", stored_code) and code not in stored_code
    assert stored_code != accounts.sha256(f"{OLA}:{code}")  # keyed with the server's secret, not a bare hash
    assert db.scalars(select(AuthSession.token_hash)).one() == accounts.sha256(token)
    assert db.scalars(select(Invite.token_hash)).one() == accounts.sha256(invite)
    # ...and the address is counted under its hash, the log says nothing of codes
    assert not [key for key in db.scalars(select(RateLimit.key)) if OLA in key]
    everything = " ".join(str(detail) for detail in db.scalars(select(AuthEvent.detail)))
    assert code not in everything and token not in everything and invite not in everything


def test_no_code_goes_to_an_address_without_account_or_invite(client, db, make_user, mailbox):
    make_user(JAN)
    known = _start(client, JAN)
    unknown = _start(client, OLA)
    # The same answer, so it tells nobody who has an account
    assert (unknown.status_code, unknown.content) == (known.status_code, known.content) == (204, b"")
    assert [m[0] for m in mailbox] == [JAN]
    assert db.scalars(select(LoginCode.email)).all() == [JAN]
    assert _verify(client, "123456").status_code == 400


def test_not_an_address_is_said_so(client, mailbox):
    assert _start(client, "ola").status_code == 422
    assert _verify(client, "123456", "ola").status_code == 400
    assert mailbox == []


def test_an_invite_makes_one_account(client, db, mailbox):
    token = _invite(db)
    seen = client.get(f"/api/auth/invite/{token}").json()
    assert (seen["valid"], seen["email"]) == (True, None)
    assert seen["expires_at"]  # the page says until when it works

    assert _start(client, invite=token).status_code == 204
    signed = _verify(client, _code(mailbox[0]))
    assert signed.status_code == 200
    assert signed.json() == {"email": OLA, "name": None}
    # The cookie works, and the account is there: made from the invite, no admin
    assert client.get("/api/auth/me").json()["email"] == OLA
    user_id, is_admin = db.execute(select(User.id, User.is_admin)).one()
    assert not is_admin
    assert db.execute(select(Invite.used_by, Invite.used_at.is_not(None))).one() == (user_id, True)

    # Used up: nobody else gets in with it
    other = _browser()
    assert _start(other, JAN, token).status_code == 204
    assert len(mailbox) == 1
    assert other.get(f"/api/auth/invite/{token}").json() == {"valid": False, "email": None, "expires_at": None}
    # ...and the account signs in again without it
    again = _browser()
    _start(again)
    assert _verify(again, _code(mailbox[1])).status_code == 200
    assert db.scalar(select(func.count()).select_from(User)) == 1


def test_an_invite_expires(client, db, mailbox):
    token = _invite(db)
    _start(client, invite=token)  # asked for in time...
    db.execute(update(Invite).values(expires_at=utcnow() - timedelta(seconds=1)))
    db.commit()
    assert client.get(f"/api/auth/invite/{token}").json()["valid"] is False
    # ...the code comes too late, and a new one is not sent
    assert _verify(client, _code(mailbox[0])).status_code == 403
    _start(_browser(), JAN, token)
    assert len(mailbox) == 1
    assert db.scalar(select(func.count()).select_from(User)) == 0


def test_an_invite_lasts_seven_days(db):
    invite, _ = accounts.create_invite(db)
    assert invite.expires_at - invite.created_at == timedelta(days=7)


def test_an_invite_taken_back_lets_nobody_in(client, db, mailbox):
    token = _invite(db)
    db.execute(update(Invite).values(revoked_at=utcnow()))
    db.commit()
    assert client.get(f"/api/auth/invite/{token}").json()["valid"] is False
    _start(client, invite=token)
    assert mailbox == []


def test_an_invite_for_one_address_lets_in_only_that_one(client, db, mailbox):
    token = _invite(db, OLA)
    seen = client.get(f"/api/auth/invite/{token}").json()
    assert (seen["valid"], seen["email"]) == (True, OLA)
    assert _start(client, JAN, token).status_code == 204
    assert mailbox == []
    assert _start(client, OLA, token).status_code == 204
    assert [m[0] for m in mailbox] == [OLA]
    assert client.get("/api/auth/invite/made-up").json()["valid"] is False


def test_an_invite_used_meanwhile_makes_no_second_account(db, mailbox):
    """Two people asked for codes on one invite; the first one in uses it up."""
    token = _invite(db)
    first, second = _browser(), _browser()
    _start(first, OLA, token)
    _start(second, JAN, token)
    assert _verify(first, _code(mailbox[0]), OLA).status_code == 200
    assert _verify(second, _code(mailbox[1]), JAN).status_code == 403
    assert db.scalars(select(User.email)).all() == [OLA]


def test_two_sign_ins_on_one_invite_at_the_same_moment_make_one_account(db):
    """The invite's row is locked while an account is made from it: the other sign-in waits, reads
    the invite again and finds it used."""
    _invite(db)
    invite_id = db.scalar(select(Invite.id))
    seen, go = threading.Event(), threading.Event()

    def the_other() -> str:
        with get_sessionmaker()() as s:
            invite = s.get(Invite, invite_id)  # read while nobody has used it yet
            seen.set()
            go.wait(10)
            try:
                accounts._create_user(s, JAN, invite, accounts.Client())
            except accounts.NoAccess:
                return "no access"
            s.commit()
            return "account made"

    with ThreadPoolExecutor(1) as pool:
        other = pool.submit(the_other)
        try:
            assert seen.wait(10)
            accounts._create_user(db, OLA, db.get(Invite, invite_id), accounts.Client())
            go.set()
            time.sleep(0.5)
            assert not other.done()  # held back by the lock until the first one is through
            db.commit()
        finally:
            # Whatever happened above, the lock goes and the other one ends
            go.set()
            db.rollback()
        assert other.result(timeout=10) == "no access"
    assert db.scalars(select(User.email)).all() == [OLA]


def test_a_code_stops_working_after_five_wrong_tries(client, db, make_user, mailbox):
    make_user()
    _start(client)
    code = _code(mailbox[0])
    for tries in range(1, accounts.CODE_ATTEMPTS + 1):
        assert _verify(client, _wrong(code)).status_code == 400
        assert db.scalar(select(LoginCode.attempts)) == tries
    assert _verify(client, code).status_code == 400
    assert client.get("/api/auth/me").status_code == 401


def test_ten_wrong_tries_a_day_close_the_address(client, make_user, mailbox, one_window):
    make_user()
    for _ in range(2):
        _start(client)
        for _ in range(accounts.CODE_ATTEMPTS):
            _verify(client, _wrong(_code(mailbox[-1])))
    _start(client)
    assert _verify(client, _code(mailbox[-1])).status_code == 400


def test_a_new_code_ends_the_one_before(client, make_user, mailbox):
    make_user()
    _start(client)
    _start(client)
    old, new = _code(mailbox[0]), _code(mailbox[1])
    if old != new:
        assert _verify(client, old).status_code == 400
    assert _verify(client, new).status_code == 200
    # Used once, it is gone
    assert _verify(_browser(), new).status_code == 400


def test_an_expired_code_does_not_work(client, db, make_user, mailbox):
    make_user()
    _start(client)
    created, expires = db.execute(select(LoginCode.created_at, LoginCode.expires_at)).one()
    assert expires - created == timedelta(minutes=10)
    db.execute(update(LoginCode).values(expires_at=utcnow() - timedelta(seconds=1)))
    db.commit()
    assert _verify(client, _code(mailbox[0])).status_code == 400


def test_three_codes_per_address_in_a_quarter_of_an_hour(client, make_user, mailbox, one_window):
    make_user()
    for _ in range(4):
        assert _start(client).status_code == 204
    assert len(mailbox) == 3


def test_ten_code_requests_an_hour_from_one_place(client, mailbox, one_window):
    answers = [_start(client, f"x{i}@example.com").status_code for i in range(11)]
    assert answers == [204] * 10 + [429]


def test_new_accounts_stop_after_ten_in_a_day(client, db, make_user, mailbox):
    for i in range(accounts.NEW_ACCOUNTS_PER_DAY):
        make_user(f"u{i}@example.com")
    _start(client, invite=_invite(db))
    assert _verify(client, _code(mailbox[0])).status_code == 503
    assert db.scalar(select(func.count()).select_from(User)) == accounts.NEW_ACCOUNTS_PER_DAY


def test_signing_in_can_be_paused(client, monkeypatch, make_user, mailbox):
    make_user()
    monkeypatch.setattr(get_settings(), "auth_paused", True)
    assert _start(client).status_code == 503
    assert _verify(client, "123456").status_code == 503
    assert mailbox == []


# --- sessions ---------------------------------------------------------------------------------


def test_the_fixtures_sign_in_the_account_they_made(db, make_user, as_user):
    user = make_user(admin=True)
    assert (user.email, user.is_admin) == (OLA, True)
    assert as_user().get("/api/auth/me").json() == {"email": OLA, "name": None}
    assert as_user(JAN).get("/api/auth/me").json()["email"] == JAN  # made on the way
    assert db.scalars(select(User.email).order_by(User.id)).all() == [OLA, JAN]


def test_signing_out_ends_the_session_for_good(client, make_user, mailbox):
    make_user()
    _start(client)
    _verify(client, _code(mailbox[0]))
    name = get_settings().session_cookie
    token = client.cookies[name]
    out = client.post("/api/auth/logout")
    assert out.status_code == 204
    assert out.headers["set-cookie"].startswith(f'{name}=""') and "Max-Age=0" in out.headers["set-cookie"]
    assert name not in client.cookies  # the browser dropped it
    # ...and the token is dead for whoever kept it
    reused = TestClient(app, cookies={name: token})
    assert reused.get("/api/auth/me").status_code == 401
    # Signing out with nothing to sign out of is no error
    assert client.post("/api/auth/logout").status_code == 204


def test_a_disabled_account_is_out_and_stays_out(client, db, make_user, as_user, mailbox):
    user = make_user()
    signed_in = as_user()
    _start(client)  # a code asked for while the account was open
    accounts.set_disabled(db, user, True)
    db.commit()

    assert signed_in.get("/api/auth/me").status_code == 401
    assert _verify(client, _code(mailbox[0])).status_code == 403
    assert _start(client).status_code == 204  # the same answer, and nothing sent
    assert len(mailbox) == 1

    accounts.set_disabled(db, user, False)
    db.commit()
    _start(client)
    assert _verify(client, _code(mailbox[1])).status_code == 200


def test_a_session_unused_for_a_month_ends(db, as_user):
    client = as_user()
    db.execute(update(AuthSession).values(last_seen_at=utcnow() - timedelta(days=31)))
    db.commit()
    assert client.get("/api/auth/me").status_code == 401


def test_a_session_ends_ninety_days_after_signing_in(db, as_user):
    client = as_user()
    created, expires = db.execute(select(AuthSession.created_at, AuthSession.expires_at)).one()
    assert expires - created == timedelta(days=90)
    db.execute(update(AuthSession).values(expires_at=utcnow() - timedelta(seconds=1)))
    db.commit()
    assert client.get("/api/auth/me").status_code == 401


def test_a_session_in_use_is_marked_seen_now_and_then(db, as_user):
    client = as_user()
    first = db.scalar(select(AuthSession.last_seen_at))
    client.get("/api/auth/me")
    assert db.scalar(select(AuthSession.last_seen_at)) == first  # not on every request
    db.execute(update(AuthSession).values(last_seen_at=utcnow() - timedelta(minutes=11)))
    db.commit()
    client.get("/api/auth/me")
    assert db.scalar(select(AuthSession.last_seen_at)) >= first


def test_lockdown_puts_everyone_out(client, db, make_user, as_user, mailbox):
    make_user()
    signed_in = as_user()
    _start(client)
    token = _invite(db)

    assert accounts.lockdown(db) == (1, 1, 1)
    assert signed_in.get("/api/auth/me").status_code == 401
    assert _verify(client, _code(mailbox[0])).status_code == 400
    assert client.get(f"/api/auth/invite/{token}").json()["valid"] is False


# --- production -------------------------------------------------------------------------------


def test_in_production_the_cookie_is_bound_to_the_host_and_https(client, make_user, mailbox, production):
    make_user()
    _start(client)
    signed = _verify(client, _code(mailbox[0]))
    assert signed.status_code == 200
    cookie = signed.headers["set-cookie"]
    assert cookie.startswith("__Host-rpjob_session=") and "Secure" in cookie and "Path=/" in cookie and "Domain" not in cookie
    # Taken away with the same attributes, or the browser would not take the answer
    gone = client.post("/api/auth/logout").headers["set-cookie"]
    assert gone.startswith('__Host-rpjob_session=""') and "Secure" in gone and "Max-Age=0" in gone


def test_production_does_not_start_without_a_secret(monkeypatch, production):
    monkeypatch.setattr(production, "secret_key", None)
    with pytest.raises(RuntimeError, match="SECRET_KEY"):
        create_app()


def test_production_hides_the_schema(production):
    def paths(of) -> set[str | None]:
        return {ctx.path for ctx in iter_route_contexts(of.routes)}

    assert not paths(create_app()) & {"/docs", "/redoc", "/openapi.json"}
    assert {"/docs", "/openapi.json"} <= paths(app)  # locally they are there


def test_empty_values_in_the_environment_count_as_unset():
    settings = Settings(_env_file=None, secret_key="", resend_api_key=" ", client_ip_header="", dev_login_code="")
    assert (settings.secret_key, settings.resend_api_key, settings.client_ip_header, settings.dev_login_code) == (None,) * 4


# --- the local dev code -----------------------------------------------------------------------


@pytest.fixture
def dev_code(monkeypatch) -> str:
    monkeypatch.setattr(get_settings(), "dev_login_code", "424242")
    return "424242"


def test_the_dev_code_signs_in_instead_of_the_mailed_one(client, db, make_user, mailbox, dev_code):
    make_user()
    _start(client)
    assert _verify(client, "٤٢٤٢٤٢").status_code == 400  # the same digits in another script are not it
    assert _verify(client, dev_code).status_code == 200
    assert client.get("/api/auth/me").json()["email"] == OLA
    # It used the code up, like the mailed digits would have
    assert _verify(_browser(), _code(mailbox[0])).status_code == 400
    assert _verify(_browser(), dev_code).status_code == 400

    # From an invite it makes the account too
    other = _browser()
    _start(other, JAN, _invite(db))
    assert _verify(other, dev_code, JAN).json() == {"email": JAN, "name": None}


def test_the_dev_code_opens_nothing_by_itself(client, db, make_user, mailbox, dev_code):
    # No code asked for
    make_user()
    assert _verify(client, dev_code).status_code == 400
    # An address that may not sign in: asking sends nothing, so there is nothing to stand in for
    _start(client, JAN)
    assert _verify(client, dev_code, JAN).status_code == 400
    assert db.scalar(select(func.count()).select_from(User)) == 1
    # An expired code
    _start(client)
    db.execute(update(LoginCode).values(expires_at=utcnow() - timedelta(seconds=1)))
    db.commit()
    assert _verify(client, dev_code).status_code == 400
    # A code out of tries
    _start(client)
    for _ in range(accounts.CODE_ATTEMPTS):
        assert _verify(client, _wrong(dev_code)).status_code == 400
    assert _verify(client, dev_code).status_code == 400


def test_the_dev_code_is_no_code_when_not_set(client, make_user, mailbox):
    make_user()
    _start(client)
    stand_in = "424242" if _code(mailbox[0]) != "424242" else "242424"
    assert _verify(client, stand_in).status_code == 400


def test_the_dev_code_must_be_six_digits():
    assert Settings(_env_file=None, dev_login_code="424242").dev_login_code == "424242"
    for bad in ("4242", "abcdef", "424 242"):
        with pytest.raises(ValidationError, match="six digits"):
            Settings(_env_file=None, dev_login_code=bad)


def test_production_does_not_start_with_the_dev_code(monkeypatch, production):
    create_app()  # as production is set up here, it starts
    monkeypatch.setattr(production, "dev_login_code", "424242")
    with pytest.raises(RuntimeError, match="DEV_LOGIN_CODE"):
        create_app()
    # ...and were it started some other way, the code would still open nothing there
    assert accounts._is_dev_code("424242", "login") is False


# --- e-mail -----------------------------------------------------------------------------------


def test_locally_the_mail_goes_to_the_log(caplog):
    with caplog.at_level(logging.WARNING, logger="rpjob.services.mail"):
        assert mail.send(OLA, "Kod do rpjob: 123456", "Twój kod") is True
    assert "123456" in caplog.text and OLA in caplog.text


def test_in_production_no_code_is_ever_logged(caplog, production):
    with caplog.at_level(logging.DEBUG):
        assert mail.send(OLA, "Kod do rpjob: 123456", "Twój kod do zalogowania w rpjob: 123 456") is False
    assert "not sent" in caplog.text
    assert "123456" not in caplog.text and "123 456" not in caplog.text


def test_mail_through_resend(monkeypatch, caplog, production):
    monkeypatch.setattr(production, "mail_backend", "resend")
    sent = []

    def post(url, *, headers, json, timeout):
        sent.append((url, headers, json))
        return httpx.Response(200, json={"id": "1"}, request=httpx.Request("POST", url))

    monkeypatch.setattr("rpjob.services.mail.httpx.post", post)
    # No key: nothing is sent, and it is said
    assert mail.send(OLA, "Kod do rpjob: 123456", "Twój kod") is False
    assert sent == []

    monkeypatch.setattr(production, "resend_api_key", SecretStr("re_key"))
    assert mail.send(OLA, "Kod do rpjob: 123456", "Twój kod") is True
    url, headers, body = sent[0]
    assert url == "https://api.resend.com/emails" and headers == {"Authorization": "Bearer re_key"}
    assert body == {"from": production.mail_from, "to": [OLA], "subject": "Kod do rpjob: 123456", "text": "Twój kod"}

    # Resend refusing is no error for the caller, and the log gets no code
    def refused(url, **_):
        return httpx.Response(403, text="Kod do rpjob: 123456", request=httpx.Request("POST", url))

    monkeypatch.setattr("rpjob.services.mail.httpx.post", refused)
    caplog.clear()
    assert mail.send(OLA, "Kod do rpjob: 123456", "Twój kod") is False
    assert "403" in caplog.text and "123456" not in caplog.text


# --- the commands -----------------------------------------------------------------------------


def test_the_commands_make_an_account_and_an_invite(client, db, mailbox):
    from rpjob.cli import app as cli

    runner = CliRunner()
    added = runner.invoke(cli, ["user-add", "Ola@Example.com", "--name", "Ola", "--admin"])
    assert added.exit_code == 0, added.output
    assert db.execute(select(User.email, User.name, User.is_admin)).all() == [(OLA, "Ola", True)]
    assert runner.invoke(cli, ["user-add", OLA]).exit_code != 0  # there already
    assert runner.invoke(cli, ["user-add", "ola"]).exit_code != 0  # not an address

    invited = runner.invoke(cli, ["invite", "--email", JAN, "--note", "kolega z pracy", "--days", "3"])
    assert invited.exit_code == 0, invited.output
    link = invited.output.strip().splitlines()[-1]
    assert link.startswith(f"{get_settings().app_url}/zaproszenie/")
    token = link.rsplit("/", 1)[-1]
    assert client.get(f"/api/auth/invite/{token}").json()["email"] == JAN
    email, note, lasts, by = db.execute(select(Invite.email, Invite.note, Invite.expires_at - Invite.created_at, Invite.created_by)).one()
    assert (email, note, lasts) == (JAN, "kolega z pracy", timedelta(days=3))
    assert by == db.scalar(select(User.id))  # the admin's

    out = runner.invoke(cli, ["lockdown"])
    assert out.exit_code == 0 and "1 invites" in out.output
    assert client.get(f"/api/auth/invite/{token}").json()["valid"] is False
