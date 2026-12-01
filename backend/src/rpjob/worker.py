"""The fetch schedule: the portals' offers at FETCH_HOURS (7:00 and 15:00, Warsaw time).

A worker that was off at one of its hours makes up for it when it starts: a portal with no good
run since the last hour is fetched at once (the machine this runs on is not always on).
"""

import logging
from datetime import UTC, datetime

from apscheduler.schedulers.blocking import BlockingScheduler
from apscheduler.triggers.cron import CronTrigger

from rpjob.api.system import last_fetch_hour
from rpjob.config import get_settings
from rpjob.db import get_sessionmaker
from rpjob.services.ingest import close_cut_off_runs, due_sources, run_all

log = logging.getLogger(__name__)


def fetch_job(only: list[str] | None = None) -> None:
    with get_sessionmaker()() as s:
        for run in run_all(s, only):
            log.info("fetch %s %s: %s", run.source, run.status, run.stats)


def catch_up() -> None:
    now = datetime.now(UTC)
    with get_sessionmaker()() as s:
        close_cut_off_runs(s)
        due = due_sources(s, last_fetch_hour(now))
    if due:
        log.info("worker: catching up on %s", ", ".join(due))
        fetch_job(due)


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
    scheduler.add_job(catch_up, id="catch-up", next_run_time=datetime.now(UTC))
    log.info("worker: fetching at %s (%s)", hours, settings.timezone)
    scheduler.start()
