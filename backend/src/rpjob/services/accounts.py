"""Accounts, signing in and sessions.

No passwords: people come in with a code e-mailed to them, and an account is only made from an
invite. A session is a random token in an HttpOnly cookie. The database keeps the token's SHA-256
and the codes as an HMAC under the server's secret, so reading the tables signs nobody in.
"""

import hashlib
import hmac
import logging
import re
import secrets
from collections.abc import Callable
from dataclasses import dataclass
from datetime import timedelta
from functools import lru_cache
from typing import Any, cast

from sqlalchemy import CursorResult, delete, func, or_, select, update
from sqlalchemy.orm import Session

from rpjob.config import get_settings
from rpjob.models import AuthEvent, AuthSession, Invite, LoginCode, User
from rpjob.models.auth import EMAIL_LENGTH
from rpjob.models.base import utcnow
from rpjob.services import limits, mail

log = logging.getLogger(__name__)

#: A session unused this long ends
SESSION_IDLE = timedelta(days=30)
#: ...and any session ends this long after signing in
SESSION_MAX = timedelta(days=90)
#: last_seen_at is written at most this often, not on every request
SESSION_TOUCH = timedelta(minutes=10)

CODE_TTL = timedelta(minutes=10)
#: Wrong tries before a code stops working
CODE_ATTEMPTS = 5
#: Wrong tries for one address in a day before no code for it works until the next day:
#: guessing six digits stays hopeless however long someone keeps at it
CODE_FAILURES_PER_DAY = 10

INVITE_DAYS = 7
#: More new accounts than this in a day and no more are made (a leaked invite, a bug)
NEW_ACCOUNTS_PER_DAY = 10

EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")


class NoAccess(Exception):
    """No account for this person and no valid invite, or the account is disabled."""


class SignupPaused(Exception):
    """Too many new accounts lately: making them is stopped for now."""


class BadCode(Exception):
    """The code is wrong, used, expired or out of tries - which one is not said."""


@dataclass(frozen=True)
class Client:
    """Where a request came from, for the sign-in log."""

    ip: str | None = None
    user_agent: str | None = None


def normalize_email(raw: str) -> str | None:
    email = raw.strip().lower()
    return email if len(email) <= EMAIL_LENGTH and EMAIL_RE.match(email) else None


def sha256(value: str) -> str:
    return hashlib.sha256(value.encode()).hexdigest()


def new_token() -> str:
    """256 random bits, URL-safe."""
    return secrets.token_urlsafe(32)


@lru_cache
def server_secret() -> bytes:
    settings = get_settings()
    if settings.secret_key is not None:
        return settings.secret_key.get_secret_value().encode()
    if settings.production:
        raise RuntimeError("SECRET_KEY must be set in production")
    log.warning("SECRET_KEY not set: using a random one until the API restarts")
    return secrets.token_bytes(32)


def code_hash(email: str, code: str, purpose: str = "login") -> str:
    message = f"{email}:{code}" if purpose == "login" else f"{purpose}:{email}:{code}"
    return hmac.new(server_secret(), message.encode(), hashlib.sha256).hexdigest()


def _count(result: object) -> int:
    """Rows a DELETE or UPDATE touched."""
    return cast(CursorResult[Any], result).rowcount


def record(
    s: Session,
    kind: str,
    *,
    user_id: int | None = None,
    client: Client | None = None,
    **detail: Any,
) -> None:
    client = client or Client()
    s.add(AuthEvent(user_id=user_id, kind=kind, ip=client.ip, user_agent=client.user_agent, detail=detail))


# --- sessions ---------------------------------------------------------------------------------


def start_session(s: Session, user: User, client: Client) -> str:
    """A new session for `user`; returns the token for the cookie. Not committed."""
    token = new_token()
    now = utcnow()
    s.execute(
        delete(AuthSession).where(
            AuthSession.user_id == user.id,
            or_(AuthSession.expires_at <= now, AuthSession.last_seen_at <= now - SESSION_IDLE),
        )
    )
    s.add(
        AuthSession(
            user_id=user.id,
            token_hash=sha256(token),
            created_at=now,
            last_seen_at=now,
            expires_at=now + SESSION_MAX,
            user_agent=client.user_agent,
            ip=client.ip,
        )
    )
    user.last_login_at = now
    record(s, "login", user_id=user.id, client=client)
    return token


def session_for(s: Session, token: str) -> tuple[AuthSession, User] | None:
    """The live session behind a cookie's token and its user, None when there is none."""
    row = s.execute(
        select(AuthSession, User).join(User, User.id == AuthSession.user_id).where(AuthSession.token_hash == sha256(token))
    ).first()
    if row is None:
        return None
    auth, user = row
    now = utcnow()
    if user.disabled_at is not None or auth.expires_at <= now or auth.last_seen_at <= now - SESSION_IDLE:
        return None
    if now - auth.last_seen_at > SESSION_TOUCH:
        auth.last_seen_at = now
        s.commit()
    return auth, user


def end_session(s: Session, token: str, client: Client) -> None:
    auth = s.scalar(select(AuthSession).where(AuthSession.token_hash == sha256(token)))
    if auth is not None:
        record(s, "logout", user_id=auth.user_id, client=client)
        s.delete(auth)
    s.commit()


def end_sessions(s: Session, user_id: int, *, keep: int | None = None) -> int:
    """End the user's sessions, all but `keep`. Not committed."""
    stmt = delete(AuthSession).where(AuthSession.user_id == user_id)
    if keep is not None:
        stmt = stmt.where(AuthSession.id != keep)
    return _count(s.execute(stmt))


# --- invites ----------------------------------------------------------------------------------


def create_invite(
    s: Session,
    *,
    email: str | None = None,
    note: str | None = None,
    created_by: int | None = None,
    days: int = INVITE_DAYS,
) -> tuple[Invite, str]:
    """A new invite and its token (shown once: only the hash is kept). `email`, if it is for one
    address, as normalize_email gives it. Not committed."""
    token = new_token()
    now = utcnow()
    invite = Invite(
        token_hash=sha256(token),
        email=email,
        note=note,
        created_by=created_by,
        created_at=now,
        expires_at=now + timedelta(days=days),
    )
    s.add(invite)
    return invite, token


def invite_url(token: str) -> str:
    """The link to send: the app's own page for an invite (frontend: /zaproszenie/:token)."""
    return f"{get_settings().app_url.rstrip('/')}/zaproszenie/{token}"


def valid_invite(s: Session, token: str | None, email: str | None = None) -> Invite | None:
    """The unused, unexpired, not taken back invite behind `token`, if `email` may use it."""
    if not token:
        return None
    invite = s.scalar(select(Invite).where(Invite.token_hash == sha256(token)))
    if invite is None or not _usable(invite):
        return None
    if email is not None and invite.email is not None and invite.email != email:
        return None
    return invite


def _usable(invite: Invite | None) -> bool:
    return invite is not None and invite.used_at is None and invite.revoked_at is None and invite.expires_at > utcnow()


# --- accounts ---------------------------------------------------------------------------------


def _create_user(s: Session, email: str, invite: Invite, client: Client) -> User:
    # The invite's row locked and read again: two sign-ins on one invite at the same moment make
    # one account, the other finds it used
    locked = s.scalar(select(Invite).where(Invite.id == invite.id).with_for_update().execution_options(populate_existing=True))
    if locked is None or not _usable(locked):
        raise _no_access(s, client, reason="invite used meanwhile")
    made_today = s.scalar(select(func.count()).select_from(User).where(User.created_at >= utcnow() - timedelta(days=1)))
    if (made_today or 0) >= NEW_ACCOUNTS_PER_DAY:
        log.error("%d accounts made in a day: no more until tomorrow", made_today)
        record(s, "signup_paused", client=client, invite_id=locked.id)
        s.commit()
        raise SignupPaused
    # The account is the User row alone: its profile comes when the person fills it in (or from their CV)
    user = User(email=email)
    s.add(user)
    s.flush()
    locked.used_by = user.id
    locked.used_at = utcnow()
    record(s, "account_created", user_id=user.id, client=client, invite_id=locked.id)
    return user


def user_by_address(s: Session, email: str) -> User | None:
    """The account an address signs in to."""
    return s.scalar(select(User).where(User.email == email))


def _no_access(s: Session, client: Client, **detail: Any) -> NoAccess:
    record(s, "no_access", client=client, **detail)
    s.commit()
    return NoAccess()


def add_user(s: Session, email: str, *, name: str | None = None, admin: bool = False) -> User:
    """An account made by hand (the CLI): the first one, or someone without an invite."""
    user = User(email=email, name=name, is_admin=admin)
    s.add(user)
    s.flush()
    record(s, "account_created", user_id=user.id, by="cli")
    return user


def set_disabled(s: Session, user: User, disabled: bool, *, by: str | int = "cli") -> None:
    """Disable (ending every session) or enable an account; `by`: "cli" or the admin's id. Not
    committed."""
    user.disabled_at = utcnow() if disabled else None
    if disabled:
        end_sessions(s, user.id)
    record(s, "disabled" if disabled else "enabled", user_id=user.id, by=by)


def lockdown(s: Session) -> tuple[int, int, int]:
    """Everyone out: every session ended, every code and unused invite dead. Committed."""
    now = utcnow()
    sessions = _count(s.execute(delete(AuthSession)))
    codes = _count(s.execute(update(LoginCode).where(LoginCode.used_at.is_(None)).values(used_at=now)))
    invites = _count(s.execute(update(Invite).where(Invite.used_at.is_(None), Invite.expires_at > now).values(expires_at=now)))
    record(s, "lockdown", by="cli")
    s.commit()
    return sessions, codes, invites


# --- e-mailed codes ---------------------------------------------------------------------------


def _issue_code(
    s: Session,
    email: str,
    purpose: str,
    client: Client,
    *,
    invite: Invite | None = None,
    user_id: int | None = None,
) -> str:
    """A new code for `email` and `purpose`, ending the ones sent before it. Committed."""
    now = utcnow()
    s.execute(delete(LoginCode).where(LoginCode.expires_at <= now - timedelta(days=1)))
    s.execute(
        update(LoginCode).where(LoginCode.email == email, LoginCode.purpose == purpose, LoginCode.used_at.is_(None)).values(used_at=now)
    )
    limits.sweep(s)
    code = f"{secrets.randbelow(1_000_000):06d}"
    s.add(
        LoginCode(
            email=email,
            purpose=purpose,
            code_hash=code_hash(email, code, purpose),
            invite_id=invite.id if invite is not None else None,
            created_at=now,
            expires_at=now + CODE_TTL,
            ip=client.ip,
        )
    )
    record(s, "code_sent", user_id=user_id, client=client, purpose=purpose)
    s.commit()
    return code


def _take_code(s: Session, email: str, purpose: str, code: str, client: Client) -> LoginCode:
    """The unused, unexpired code for `email` and `purpose`, marked used if `code` is right.
    Raises BadCode (wrong, used, expired, out of tries) - which one is not said."""
    digits = re.sub(r"\D", "", code)
    failures = f"code-failures:to:{sha256(email)}"
    if len(digits) != 6 or limits.reached(s, failures, limit=CODE_FAILURES_PER_DAY, window=timedelta(days=1)):
        raise BadCode
    now = utcnow()
    login = s.scalar(
        select(LoginCode)
        .where(
            LoginCode.email == email,
            LoginCode.purpose == purpose,
            LoginCode.used_at.is_(None),
            LoginCode.expires_at > now,
        )
        .order_by(LoginCode.created_at.desc())
        .limit(1)
        .with_for_update()
    )
    if login is None or login.attempts >= CODE_ATTEMPTS:
        raise BadCode
    right = hmac.compare_digest(login.code_hash, code_hash(email, digits, purpose))
    if not right and not _is_dev_code(digits, purpose):
        login.attempts += 1
        record(s, "code_failed", client=client, attempts=login.attempts, purpose=purpose)
        s.commit()
        limits.hit(s, failures, limit=CODE_FAILURES_PER_DAY, window=timedelta(days=1))
        raise BadCode
    login.used_at = now
    return login


def _is_dev_code(digits: str, purpose: str) -> bool:
    """Locally, DEV_LOGIN_CODE signs in in place of the e-mailed digits, so a walk-through needs
    no mailbox. In place of the digits only: it is asked about once the code's row is found, so a
    code must have been sent to an address that may sign in, and be unused, unexpired and within
    its tries. Never in production, whatever the settings say (rpjob.main refuses to start so)."""
    settings = get_settings()
    dev = settings.dev_login_code
    if dev is None or settings.production or purpose != "login":
        return False
    return hmac.compare_digest(digits.encode(), dev.encode())


def _code_text(code: str, what: str) -> str:
    return (
        f"{what}: {code[:3]} {code[3:]}\n\n"
        f"Jest ważny {int(CODE_TTL.total_seconds() // 60)} minut i działa raz.\n"
        "Jeśli to nie Ty prosisz o kod, zignoruj tę wiadomość - bez niego nic się nie stanie."
    )


def _send_code(email: str, subject: str, code: str, what: str) -> None:
    """A code e-mailed as plain text, spaced in two threes to read it off easily."""
    mail.send(email, subject, _code_text(code, what))


def request_code(
    s: Session, email: str, invite_token: str | None, client: Client, may_send: Callable[[], bool] | None = None
) -> bool:
    """E-mail a code to `email` if it may sign in: an account's address, or one with a valid
    invite. Whether it went is for the caller only - the browser is told the same either way.
    A new code ends the ones sent before it. `may_send` is asked only when a code is about to
    go (a limit on the codes sent must not be used up by addresses that get none)."""
    user = user_by_address(s, email)
    invite = None
    if user is None:
        invite = valid_invite(s, invite_token, email)
        if invite is None:
            _no_access(s, client, method="email")
            return False
    elif user.disabled_at is not None:
        _no_access(s, client, method="email", user_id=user.id)
        return False
    if may_send is not None and not may_send():
        return False
    code = _issue_code(s, email, "login", client, invite=invite, user_id=user.id if user is not None else None)
    _send_code(email, f"Kod do rpjob: {code}", code, "Twój kod do zalogowania w rpjob")
    return True


def sign_in_with_code(s: Session, email: str, code: str, client: Client) -> User:
    """The account behind a right code (made now if the code came from an invite).
    Raises BadCode / NoAccess / SignupPaused. Not committed on success."""
    login = _take_code(s, email, "login", code, client)
    user = user_by_address(s, email)
    if user is None:
        invite = s.get(Invite, login.invite_id) if login.invite_id is not None else None
        if invite is None or not _usable(invite):
            raise _no_access(s, client, method="email")
        user = _create_user(s, email, invite, client)
    if user.disabled_at is not None:
        raise _no_access(s, client, method="email", user_id=user.id)
    return user
