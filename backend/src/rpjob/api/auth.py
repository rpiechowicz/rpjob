"""Signing in and out, and what stands around every other route.

Everything under /api needs a session (api.deps.current_user) except the few routes that let
someone sign in (PUBLIC_PATHS, checked by tests/test_auth.py). Writes must also come from the app's
own pages (OriginCheck), so a page elsewhere cannot make the browser act with our cookie.
"""

import contextlib
import ipaddress
import logging
from datetime import datetime, timedelta

from fastapi import APIRouter, HTTPException, Request, Response
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field
from starlette.datastructures import Headers, MutableHeaders
from starlette.requests import HTTPConnection
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from rpjob.api.deps import CurrentUser, DbSession, current_user
from rpjob.config import get_settings
from rpjob.models import User
from rpjob.services import accounts, limits
from rpjob.services.accounts import Client

__all__ = ["PUBLIC_PATHS", "BodyLimit", "CurrentUser", "OriginCheck", "SecurityHeaders", "client_of", "current_user", "router"]

log = logging.getLogger(__name__)

router = APIRouter(prefix="/auth", tags=["auth"])

#: Reachable without a session: the ways in, and the health check
PUBLIC_PATHS = {
    "/api/health",
    "/api/auth/email/start",
    "/api/auth/email/verify",
    "/api/auth/invite/{token}",
    "/api/auth/logout",
}


# --- schemas ----------------------------------------------------------------------------------


class MeOut(BaseModel):
    email: str
    name: str | None


class EmailStart(BaseModel):
    email: str = Field(max_length=320)
    invite: str | None = Field(default=None, max_length=100)


class EmailVerify(BaseModel):
    email: str = Field(max_length=320)
    code: str = Field(max_length=20)


class InviteOut(BaseModel):
    valid: bool
    #: The only address that may use it, if it is for one
    email: str | None = None
    #: Until when it works
    expires_at: datetime | None = None


# --- the guard --------------------------------------------------------------------------------


def client_of(conn: HTTPConnection) -> Client:
    # A proxy's header only when the settings name one: whoever reaches the API past the proxy
    # could write any address into it (and walk around the limits counted per address)
    header = get_settings().client_ip_header
    ip = _an_address(conn.headers.get(header)) if header else None
    ip = ip or (conn.client.host if conn.client else None)
    agent = conn.headers.get("user-agent")
    return Client(ip=ip[:45] if ip else None, user_agent=agent[:300] if agent else None)


def _an_address(text: str | None) -> str | None:
    """The address the proxy wrote, if it is one (anything else is ignored, not stored)."""
    try:
        return str(ipaddress.ip_address(text.strip())) if text else None
    except ValueError:
        return None


def _counted_as(ip: str | None) -> str | None:
    """Whose tries an address's tries are. One IPv6 customer has a whole /64 of addresses to ask
    from: counted one by one, no limit would hold them."""
    try:
        address = ipaddress.ip_address(ip) if ip else None
    except ValueError:
        return ip
    if isinstance(address, ipaddress.IPv6Address) and address.ipv4_mapped is None:
        return str(ipaddress.ip_network((address, 64), strict=False))
    return ip


class OriginCheck:
    """Writes only from the app's own pages. Browsers send Origin with every POST, PUT, PATCH
    and DELETE; one from elsewhere, or none, is turned away before it reaches a route."""

    UNSAFE = frozenset({"POST", "PUT", "PATCH", "DELETE"})

    def __init__(self, app: ASGIApp, allowed: set[str]) -> None:
        self.app = app
        self.allowed = allowed

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] == "http" and scope["method"] in self.UNSAFE:
            origin = Headers(scope=scope).get("origin")
            if origin not in self.allowed:
                response = JSONResponse({"detail": "Request from another site refused"}, 403)
                await response(scope, receive, send)
                return
        await self.app(scope, receive, send)


class _TooLarge(Exception):
    pass


class BodyLimit:
    """No request brings more than its route could want. A body is read before the route (and so
    before anyone is asked who they are), and an upload is on the disk whole before its route sees
    it: a size checked in the route is checked too late, and without this anyone could have the
    server keep gigabytes. What says its length is turned away unread; what does not is counted as
    it comes, and the reading stops at the limit."""

    #: Everything but the upload is JSON: an application with its history and note is the longest
    OTHER = 512 * 1024
    TOO_LARGE = "Za duże zapytanie"

    def __init__(self, app: ASGIApp, upload_path: str, upload_max: int, upload_detail: str) -> None:
        self.app = app
        #: The one route that takes a file, the longest request it may get, and what it says of a longer one
        self.upload_path = upload_path
        self.upload_max = upload_max
        self.upload_detail = upload_detail

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        upload = scope["path"].rstrip("/") == self.upload_path
        limit, detail = (self.upload_max, self.upload_detail) if upload else (self.OTHER, self.TOO_LARGE)
        refusal = JSONResponse({"detail": detail}, 413, headers={"Connection": "close"})
        declared = Headers(scope=scope).get("content-length")
        if declared is not None and (not (declared.isascii() and declared.isdigit()) or int(declared) > limit):
            await refusal(scope, receive, send)
            return
        got = 0
        over = False
        started = False

        async def counted() -> Message:
            nonlocal got, over
            message = await receive()
            if message["type"] == "http.request":
                got += len(message.get("body", b""))
                if got > limit:
                    over = True
                    raise _TooLarge
            return message

        async def watched(message: Message) -> None:
            nonlocal started
            # Whatever the app makes of a body cut off, the answer is ours
            if over and not started:
                return
            started = started or message["type"] == "http.response.start"
            await send(message)

        with contextlib.suppress(_TooLarge):
            await self.app(scope, counted, watched)
        if over and not started:
            await refusal(scope, receive, send)


class SecurityHeaders:
    """What every answer says about itself: never sniffed for another type, never framed, the
    address kept to ourselves; sign-in answers never cached; HTTPS only, in production."""

    def __init__(self, app: ASGIApp, production: bool) -> None:
        self.app = app
        self.production = production

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        auth = scope["path"].startswith("/api/auth/")

        async def with_headers(message: Message) -> None:
            if message["type"] == "http.response.start":
                headers = MutableHeaders(scope=message)
                headers.setdefault("X-Content-Type-Options", "nosniff")
                headers.setdefault("X-Frame-Options", "DENY")
                headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
                if auth:
                    headers["Cache-Control"] = "no-store"
                if self.production:
                    headers.setdefault("Strict-Transport-Security", "max-age=31536000; includeSubDomains")
            await send(message)

        await self.app(scope, receive, with_headers)


# --- helpers ----------------------------------------------------------------------------------


def _set_session_cookie(response: Response, token: str) -> None:
    settings = get_settings()
    response.set_cookie(
        settings.session_cookie,
        token,
        max_age=int(accounts.SESSION_MAX.total_seconds()),
        httponly=True,
        secure=settings.production,
        samesite="lax",
        path="/",
    )


def _too_many() -> HTTPException:
    return HTTPException(429, "Too many attempts, try again later")


def _paused() -> None:
    if get_settings().auth_paused:
        raise HTTPException(503, "Signing in is paused")


def _me(user: User) -> MeOut:
    return MeOut(email=user.email, name=user.name)


# --- routes -----------------------------------------------------------------------------------


@router.get("/me", response_model=MeOut)
def me(user: CurrentUser) -> MeOut:
    return _me(user)


@router.post("/email/start", status_code=204)
def email_start(body: EmailStart, request: Request, session: DbSession) -> None:
    """E-mail a sign-in code. Answers the same whether the address may sign in or not, so it
    tells nobody who has an account; a code only goes to an account's address or with a valid
    invite."""
    _paused()
    client = client_of(request)
    email = accounts.normalize_email(body.email)
    if email is None:
        raise HTTPException(422, "Not an e-mail address")
    if not limits.hit(session, f"email-start:ip:{_counted_as(client.ip)}", limit=10, window=timedelta(hours=1)):
        raise _too_many()
    # Counted for every address, so a limit hit says nothing about whether it has an account
    if not limits.hit(session, f"email-start:to:{accounts.sha256(email)}", limit=3, window=timedelta(minutes=15)):
        return
    def within_the_hour() -> bool:
        # Counted only for a code that would go: asking for addresses that get none must not use
        # up what the people with accounts need
        if limits.hit(session, "email-start:all", limit=100, window=timedelta(hours=1)):
            return True
        log.error("over 100 sign-in codes sent in an hour: not sending more")
        return False

    accounts.request_code(session, email, body.invite, client, may_send=within_the_hour)


@router.post("/email/verify", response_model=MeOut)
def email_verify(body: EmailVerify, request: Request, response: Response, session: DbSession) -> MeOut:
    """Sign in with the e-mailed code: sets the session cookie."""
    _paused()
    client = client_of(request)
    email = accounts.normalize_email(body.email)
    if not limits.hit(session, f"email-verify:ip:{_counted_as(client.ip)}", limit=30, window=timedelta(minutes=15)):
        raise _too_many()
    try:
        if email is None:
            raise accounts.BadCode
        user = accounts.sign_in_with_code(session, email, body.code, client)
    except accounts.BadCode as exc:
        raise HTTPException(400, "The code is wrong or no longer valid") from exc
    except accounts.NoAccess as exc:
        raise HTTPException(403, "No access") from exc
    except accounts.SignupPaused as exc:
        raise HTTPException(503, "New accounts are paused") from exc
    token = accounts.start_session(session, user, client)
    session.commit()
    _set_session_cookie(response, token)
    return _me(user)


@router.post("/logout", status_code=204)
def logout(request: Request, response: Response, session: DbSession) -> None:
    settings = get_settings()
    token = request.cookies.get(settings.session_cookie)
    if token:
        accounts.end_session(session, token, client_of(request))
    # With the attributes it was set with: a browser turns down a __Host- cookie (production's
    # name) that comes without Secure, and the old one would stay
    response.delete_cookie(settings.session_cookie, path="/", secure=settings.production, httponly=True, samesite="lax")


@router.get("/invite/{token}", response_model=InviteOut)
def check_invite(token: str, request: Request, session: DbSession) -> InviteOut:
    """Whether an invite link still works, for the page it opens."""
    if not limits.hit(session, f"invite:ip:{client_of(request).ip}", limit=30, window=timedelta(hours=1)):
        raise _too_many()
    invite = accounts.valid_invite(session, token[:100])
    if invite is None:
        return InviteOut(valid=False)
    return InviteOut(valid=True, email=invite.email, expires_at=invite.expires_at)
