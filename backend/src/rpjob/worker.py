"""The fetch schedule: the portals' offers at FETCH_HOURS (once a day, 18:00 Warsaw time).

A worker that was off at one of its hours makes up for it when it starts: a portal with no good
run since the last hour is fetched at once (the machine this runs on is not always on).
"""

import logging
import threading
from datetime import UTC, datetime

from apscheduler.schedulers.blocking import BlockingScheduler
from apscheduler.triggers.cron import CronTrigger

from rpjob.api.system import last_fetch_hour
from rpjob.config import get_settings
from rpjob.db import get_sessionmaker
from rpjob.services.ingest import close_cut_off_runs, due_sources, run_all
from rpjob.services.notify import notify_new

log = logging.getLogger(__name__)


#: One fetch at a time. The scheduler runs its jobs on a pool of threads, and catching up at the start can
#: still be going when one of the hours comes: the second waits for the first, so no portal is read twice at once
_one_fetch = threading.Lock()


def _fetch(only: list[str] | None) -> None:
    with get_sessionmaker()() as s:
        runs = run_all(s, only)
        for run in runs:
            log.info("fetch %s %s: %s", run.source, run.status, run.stats)
        # Whoever wants it hears what the fetch brought; a mail that fails stops nothing
        if any(run.status == "ok" for run in runs):
            try:
                log.info("notify: %d mails about new offers", notify_new(s))
            except Exception:
                log.exception("notify failed")


def fetch_job(only: list[str] | None = None) -> None:
    with _one_fetch:
        _fetch(only)


def catch_up() -> None:
    with _one_fetch:
        now = datetime.now(UTC)
        with get_sessionmaker()() as s:
            close_cut_off_runs(s)
            due = due_sources(s, last_fetch_hour(now))
        if due:
            log.info("worker: catching up on %s", ", ".join(due))
            _fetch(due)


def run() -> None:
    settings = get_settings()
    scheduler = BlockingScheduler(timezone=settings.timezone)
    hours = ",".join(str(h) for h in sorted(settings.fetch_hours))
    scheduler.add_job(
        fetch_job,
        CronTrigger(hour=hours, minute=0, timezone=settings.timezone),
        id="fetch",
        max_instances=1,
        coalesce=True,
        misfire_grace_time=3600,
    )
    # No grace time: a start that takes a moment longer must not drop the catching up as "missed"
    scheduler.add_job(catch_up, id="catch-up", next_run_time=datetime.now(UTC), misfire_grace_time=None)
    log.info("worker: fetching at %s (%s)", hours, settings.timezone)
    scheduler.start()
