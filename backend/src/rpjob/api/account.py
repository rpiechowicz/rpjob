"""The account's own page: who is signed in and since when, the invitations they made, where the
offers come from, and the ways out (the other sessions, the CV, the account itself)."""

from datetime import UTC, datetime, timedelta
from typing import Any

from fastapi import APIRouter, HTTPException, Request, Response
from pydantic import BaseModel, Field
from sqlalchemy import delete, func, select

from rpjob.api.auth import _too_many, client_of
from rpjob.api.deps import CurrentUser, DbSession
from rpjob.api.system import next_fetch
from rpjob.config import get_settings
from rpjob.models import AuthSession, CvDocument, FetchRun, Flow, Invite, OfferSource, User
from rpjob.services import accounts, limits
from rpjob.sources import SOURCES

router = APIRouter(prefix="/account", tags=["account"])

#: Invitations one person may have waiting at a time, and make in a day
OPEN_INVITES = 5
INVITES_PER_DAY = 10


def _ms(when: datetime | None) -> int:
    return int(when.timestamp() * 1000) if when else 0


def _invite_state(invite: Invite, now: datetime) -> str:
    if invite.used_at is not None:
        return "used"
    if invite.revoked_at is not None:
        return "revoked"
    return "expired" if invite.expires_at <= now else "open"


def _invites(s: DbSession, user: User, now: datetime) -> list[dict[str, Any]]:
    rows = s.scalars(select(Invite).where(Invite.created_by == user.id).order_by(Invite.created_at.desc()).limit(50)).all()
    used_by = {u.id: u.email for u in s.scalars(select(User).where(User.id.in_([i.used_by for i in rows if i.used_by])))}
    return [
        {
            "id": i.id,
            "state": _invite_state(i, now),
            "note": i.note or "",
            "email": i.email or "",
            "madeAt": _ms(i.created_at),
            "until": _ms(i.expires_at),
            "usedAt": _ms(i.used_at),
            # Who came in by it: its maker invited them, so may know
            "usedBy": used_by.get(i.used_by, "") if i.used_by else "",
        }
        for i in rows
    ]


def sources_view(s: DbSession) -> list[dict[str, Any]]:
    """Each portal the offers come from: how many of its adverts are live, and how its last fetch
    and its last good one went."""
    live = dict(s.execute(select(OfferSource.source, func.count()).where(OfferSource.active).group_by(OfferSource.source)).all())
    out = []
    for key, source in SOURCES.items():
        last = s.scalar(select(FetchRun).where(FetchRun.source == key).order_by(FetchRun.started_at.desc()).limit(1))
        good = s.scalar(
            select(FetchRun).where(FetchRun.source == key, FetchRun.status == "ok").order_by(FetchRun.started_at.desc()).limit(1)
        )
        stats = (good.stats if good else {}) or {}
        out.append({
            "key": key,
            "name": source.NAME,
            "url": source.BASE,
            "adverts": live.get(key, 0),
            "status": last.status if last else "never",
            "lastAt": _ms(last.finished_at or last.started_at) if last else 0,
            "goodAt": _ms(good.finished_at) if good else 0,
            "created": int(stats.get("created", 0)),
            "gone": int(stats.get("gone", 0)),
        })
    return out


@router.get("")
def account(request: Request, s: DbSession, user: CurrentUser) -> dict[str, Any]:
    now = datetime.now(UTC)
    sessions = s.scalar(
        select(func.count()).select_from(AuthSession).where(AuthSession.user_id == user.id, AuthSession.expires_at > now)
    ) or 0
    invites = _invites(s, user, now)
    return {
        "email": user.email,
        "since": _ms(user.created_at),
        "sessions": sessions,
        "invites": invites,
        "invitesLeft": max(0, OPEN_INVITES - sum(1 for i in invites if i["state"] == "open")),
        "sources": sources_view(s),
        "nextFetchAt": _ms(next_fetch(now)),
    }


class InviteIn(BaseModel):
    #: Only this address may use it; empty = whoever has the link
    email: str = Field("", max_length=320)
    #: Who it is for
    note: str = Field("", max_length=200)


@router.post("/invites")
def make_invite(body: InviteIn, s: DbSession, user: CurrentUser) -> dict[str, Any]:
    """A one-time link that makes one account. Shown now and never again: only its hash is kept.
    Whether the address it is kept for already has an account is not said (nothing in the app says
    that of an address): such an invitation is made like any other, and simply makes no account."""
    if not limits.hit(s, f"invite-make:user:{user.id}", limit=INVITES_PER_DAY, window=timedelta(days=1)):
        raise _too_many()
    email = None
    if body.email.strip():
        email = accounts.normalize_email(body.email)
        if email is None:
            raise HTTPException(422, "To nie wygląda na adres e-mail")
    now = datetime.now(UTC)
    waiting = s.scalar(
        select(func.count()).select_from(Invite).where(
            Invite.created_by == user.id, Invite.used_at.is_(None), Invite.revoked_at.is_(None), Invite.expires_at > now
        )
    ) or 0
    if waiting >= OPEN_INVITES:
        raise HTTPException(409, f"Masz już {OPEN_INVITES} czekających zaproszeń. Cofnij któreś albo poczekaj, aż wygaśnie")
    made, token = accounts.create_invite(s, email=email, note=body.note.strip() or None, created_by=user.id)
    accounts.record(s, "invite_made", user_id=user.id, invite_id=made.id)
    s.commit()
    return {"id": made.id, "url": accounts.invite_url(token), "until": _ms(made.expires_at)}


@router.delete("/invites/{invite_id}", status_code=204)
def revoke_invite(invite_id: int, s: DbSession, user: CurrentUser) -> None:
    """Taken back before anyone used it. One's own only."""
    invite = s.get(Invite, invite_id)
    if invite is None or invite.created_by != user.id:
        raise HTTPException(404, "Nie ma takiego zaproszenia")
    if invite.used_at is None and invite.revoked_at is None:
        invite.revoked_at = datetime.now(UTC)
        s.commit()


@router.post("/sessions/end-others", status_code=204)
def end_other_sessions(request: Request, s: DbSession, user: CurrentUser) -> None:
    """Signed out everywhere but here."""
    token = request.cookies.get(get_settings().session_cookie) or ""
    here = accounts.session_for(s, token)
    accounts.end_sessions(s, user.id, keep=here[0].id if here else None)
    s.commit()


@router.delete("/cv", status_code=204)
def delete_cv(s: DbSession, user: CurrentUser) -> None:
    """The CV and what was read from it are gone, with the first run it began. The saved search,
    the marks on offers and the applications stay; the app asks for a CV again."""
    s.execute(delete(CvDocument).where(CvDocument.user_id == user.id))
    s.execute(delete(Flow).where(Flow.user_id == user.id))
    s.commit()


@router.delete("", status_code=204)
def delete_account(request: Request, response: Response, s: DbSession, user: CurrentUser) -> None:
    """The account and everything of its own (CV, search, marks, applications, sessions), for good."""
    settings = get_settings()
    accounts.record(s, "account_deleted", client=client_of(request), address=accounts.sha256(user.email))
    # Its invitations nobody used go with it: no one would be left to take them back
    now = datetime.now(UTC)
    for invite in s.scalars(select(Invite).where(Invite.created_by == user.id, Invite.used_at.is_(None), Invite.revoked_at.is_(None))):
        invite.revoked_at = now
    s.delete(user)
    s.commit()
    response.delete_cookie(settings.session_cookie, path="/", secure=settings.production, httponly=True, samesite="lax")
