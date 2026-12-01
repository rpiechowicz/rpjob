"""Signing in: sessions, invites, e-mailed codes, the sign-in log and the rate limits.

No passwords anywhere (services.accounts). What signs someone in is never kept as itself: a
session's and an invite's token as its SHA-256, a code as an HMAC under the server's secret.
"""

from datetime import datetime
from typing import Any

from sqlalchemy import DateTime, ForeignKey, Integer, SmallInteger, String, func
from sqlalchemy.orm import Mapped, mapped_column

from rpjob.models.base import Base
from rpjob.models.offer import JsonB

#: As long as users.email
EMAIL_LENGTH = 320


class AuthSession(Base):
    """A signed-in browser. The cookie holds a random token; only its SHA-256 is kept here,
    so the table read by someone else signs nobody in."""

    __tablename__ = "sessions"

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    token_hash: Mapped[str] = mapped_column(String(64), unique=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    #: Ends after a while unused (accounts.SESSION_IDLE); refreshed now and then, not per request
    last_seen_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    #: Ends here whatever the use (accounts.SESSION_MAX)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    #: Where it was started from, to look back at
    user_agent: Mapped[str | None] = mapped_column(String(300))
    ip: Mapped[str | None] = mapped_column(String(45))


class Invite(Base):
    """The only way an account is made: a one-time link, valid for some days, optionally for
    one address. Only the token's SHA-256 is kept."""

    __tablename__ = "invites"

    id: Mapped[int] = mapped_column(primary_key=True)
    token_hash: Mapped[str] = mapped_column(String(64), unique=True)
    #: Only this address may use it; None = whoever has the link
    email: Mapped[str | None] = mapped_column(String(EMAIL_LENGTH))
    #: Who it is for, as its maker wrote it ("kolega z pracy")
    note: Mapped[str | None] = mapped_column(String(200))
    created_by: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    used_by: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    used_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    #: Taken back before anyone used it
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class LoginCode(Base):
    """A code e-mailed for signing in. Kept as an HMAC under the server's secret: six digits
    alone would be undone in a second."""

    __tablename__ = "login_codes"

    id: Mapped[int] = mapped_column(primary_key=True)
    email: Mapped[str] = mapped_column(String(EMAIL_LENGTH), index=True)
    #: What the code is for. Only "login" so far; kept so a code asked for one thing never works for another
    purpose: Mapped[str] = mapped_column(String(12), default="login", server_default="login")
    code_hash: Mapped[str] = mapped_column(String(64))
    #: Asked for from an invite: signing in with it makes the account
    invite_id: Mapped[int | None] = mapped_column(ForeignKey("invites.id", ondelete="CASCADE"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    attempts: Mapped[int] = mapped_column(SmallInteger, default=0, server_default="0")
    used_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    ip: Mapped[str | None] = mapped_column(String(45))


class AuthEvent(Base):
    """What happened around signing in: who, when, from where - to look back at."""

    __tablename__ = "auth_events"

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), index=True)
    #: "login", "logout", "code_sent", "code_failed", "no_access", "account_created"...
    kind: Mapped[str] = mapped_column(String(30))
    at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    ip: Mapped[str | None] = mapped_column(String(45))
    user_agent: Mapped[str | None] = mapped_column(String(300))
    detail: Mapped[dict[str, Any]] = mapped_column(JsonB, default=dict, server_default="{}")


class RateLimit(Base):
    """How many times something was done in a window of time (services.limits)."""

    __tablename__ = "rate_limits"

    #: "email-start:ip:1.2.3.4", "email-start:to:<sha256 of the address>"...
    key: Mapped[str] = mapped_column(String(200), primary_key=True)
    window_start: Mapped[datetime] = mapped_column(DateTime(timezone=True), primary_key=True)
    count: Mapped[int] = mapped_column(Integer, default=0)
