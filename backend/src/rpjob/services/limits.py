"""How often something was done in a window of time, counted in the database so a restart
forgets nothing: codes asked for one address, sign-ins tried from one IP...

Fixed windows: an hour's limit counts from the full hour. Keys name what is counted and of
whom ("email-start:ip:1.2.3.4"); an address goes in as its SHA-256, never as itself.
"""

from datetime import UTC, datetime, timedelta

from sqlalchemy import delete, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from rpjob.models import RateLimit
from rpjob.models.base import utcnow

#: Windows older than this are swept
KEEP = timedelta(days=2)


def _window_start(window: timedelta) -> datetime:
    seconds = int(window.total_seconds())
    return datetime.fromtimestamp(utcnow().timestamp() // seconds * seconds, UTC)


def hit(s: Session, key: str, *, limit: int, window: timedelta) -> bool:
    """Count one more under `key`; False once that is over `limit` in the current window.
    Commits, so the count stays even when the request then fails."""
    start = _window_start(window)
    count = s.execute(
        insert(RateLimit)
        .values(key=key, window_start=start, count=1)
        .on_conflict_do_update(
            index_elements=[RateLimit.key, RateLimit.window_start],
            set_={"count": RateLimit.count + 1},
        )
        .returning(RateLimit.count)
    ).scalar_one()
    s.execute(delete(RateLimit).where(RateLimit.key == key, RateLimit.window_start < start))
    s.commit()
    return count <= limit


def reached(s: Session, key: str, *, limit: int, window: timedelta) -> bool:
    """Whether `key` already used up `limit` in the current window (counts nothing)."""
    count = s.scalar(select(RateLimit.count).where(RateLimit.key == key, RateLimit.window_start == _window_start(window)))
    return (count or 0) >= limit


def sweep(s: Session) -> None:
    s.execute(delete(RateLimit).where(RateLimit.window_start < utcnow() - KEEP))
