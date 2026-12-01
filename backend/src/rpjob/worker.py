"""The fetch schedule: the portals' offers at FETCH_HOURS (7:00 and 15:00, Warsaw time)."""

import logging

from apscheduler.schedulers.blocking import BlockingScheduler
from apscheduler.triggers.cron import CronTrigger

from rpjob.config import get_settings
from rpjob.db import get_sessionmaker
from rpjob.services.ingest import run_nfj

log = logging.getLogger(__name__)


def fetch_job() -> None:
    with get_sessionmaker()() as s:
        run = run_nfj(s)
        log.info("fetch %s: %s", run.status, run.stats)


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
    log.info("worker: fetching at %s (%s)", hours, settings.timezone)
    scheduler.start()
