"""Health, and when the offers are fetched next."""

from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

from fastapi import APIRouter

from rpjob import __version__
from rpjob.config import get_settings

router = APIRouter(tags=["system"])


@router.get("/health")
def health():
    return {"ok": True, "version": __version__}


def last_fetch_hour(now: datetime) -> datetime:
    """The latest of the worker's hours (FETCH_HOURS) at or before `now`."""
    s = get_settings()
    tz = ZoneInfo(s.timezone)
    local = now.astimezone(tz)
    for days in (0, 1):
        for h in sorted(s.fetch_hours, reverse=True):
            t = (local - timedelta(days=days)).replace(hour=h, minute=0, second=0, microsecond=0)
            if t <= local:
                return t
    return local - timedelta(days=1)


def next_fetch(now: datetime) -> datetime:
    """The next of the worker's hours (FETCH_HOURS) after `now`."""
    s = get_settings()
    tz = ZoneInfo(s.timezone)
    local = now.astimezone(tz)
    for days in (0, 1):
        for h in sorted(s.fetch_hours):
            t = (local + timedelta(days=days)).replace(hour=h, minute=0, second=0, microsecond=0)
            if t > local:
                return t
    return local
