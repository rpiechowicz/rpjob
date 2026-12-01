"""A fetch run: the portal's list -> offers in the database, then details where needed.

1. Every IT posting from the list is folded into an offer by company + title + pay (NFJ lists a
   job once per city). New offers are created, known ones refreshed, the rest marked inactive.
2. Details are fetched for active offers in the configured categories that have none yet, were
   renewed since, or whose detail is older than detail_refresh_days.
Scores are not stored: a search's results are scored when shown (services.matching).
"""

import logging
from collections import defaultdict
from datetime import UTC, datetime, timedelta
from typing import Any

from sqlalchemy import func, select, update
from sqlalchemy.orm import Session

from rpjob.config import get_settings
from rpjob.models import Company, FetchRun, Offer, OfferSource
from rpjob.services import normalize as nz
from rpjob.services.requirements import parse_requirements
from rpjob.sources import nfj
from rpjob.sources.base import Detail, ListItem
from rpjob.taxonomy import canonical_list, find_in_text

log = logging.getLogger(__name__)


def _now() -> datetime:
    return datetime.now(UTC)


def _company(s: Session, raw: str, logo: str | None, cache: dict[str, Company]) -> Company:
    key = nz.company_key(raw) or raw.lower()
    if key in cache:
        c = cache[key]
    else:
        c = s.scalar(select(Company).where(Company.key == key))
        if c is None:
            c = Company(name=nz.company_name(raw), key=key, is_agency=nz.is_agency(raw))
            s.add(c)
            s.flush()
        cache[key] = c
    if logo and not c.logo_url:
        c.logo_url = logo
    return c


def _apply_pay(o: Offer, pay: dict[str, Any], override: bool) -> None:
    for k in ("b2b_min", "b2b_max", "uop_min", "uop_max"):
        if override or k in pay:
            setattr(o, k, pay.get(k))
    if pay.get("pay_raw") and (override or not o.pay_raw):
        o.pay_raw = pay["pay_raw"]
    if pay.get("paid_leave") is not None:
        o.paid_leave = pay["paid_leave"]


#: A list with fewer than this share of the postings active now is taken for a broken answer
MIN_LIST_SHARE = 0.5
#: ...once there are at least this many: a small collection (a first run, a test) may shrink freely
MIN_LIST_GUARD = 50


class ListRefused(Exception):
    """The portal's list is too short to be believed: nothing was changed."""


def upsert_list(s: Session, items: list[ListItem], source: str) -> dict[str, int]:
    """Fold the list into offers. Returns counts."""
    now = _now()
    # What is not in the list is marked gone below. A list cut short or empty (an error answered
    # with 200, a changed shape) would take every offer away until the next good run: refuse it
    active = s.scalar(select(func.count()).select_from(OfferSource).where(OfferSource.source == source, OfferSource.active)) or 0
    if active >= MIN_LIST_GUARD and len(items) < active * MIN_LIST_SHARE:
        raise ListRefused(f"{source}: the list has {len(items)} postings where {active} are active; nothing changed")
    groups: dict[str, list[ListItem]] = defaultdict(list)
    for it in items:
        groups[nz.dedupe_key(it.company, it.title, it.pay)].append(it)

    existing = {
        o.dedupe_key: o
        for o in s.scalars(select(Offer).where(Offer.dedupe_key.in_(list(groups))))
    }
    sources = {
        src.external_id: src
        for src in s.scalars(
            select(OfferSource).where(
                OfferSource.source == source,
                OfferSource.external_id.in_([it.external_id for it in items]),
            )
        )
    }
    companies: dict[str, Company] = {}
    created = updated = 0
    for key, its in groups.items():
        first = its[0]
        company = _company(s, first.company, first.logo_url, companies)
        cities = sorted({c for it in its for c in it.cities})
        modes = {it.mode for it in its}
        mode = "remote" if "remote" in modes else "hybrid" if "hybrid" in modes else "office"
        posted = min((it.posted_at for it in its if it.posted_at), default=None)
        renewed = max((it.renewed_at for it in its if it.renewed_at), default=None)
        o = existing.get(key)
        if o is None:
            o = Offer(
                dedupe_key=key,
                company_id=company.id,
                title=first.title,
                category=first.category,
                seniority=first.seniority,
                mode=mode,
                cities=cities,
                must_skills=canonical_list(first.tags),
                posted_at=posted,
                renewed_at=renewed,
                first_seen_at=now,
                last_seen_at=now,
                active=True,
            )
            _apply_pay(o, first.pay, override=True)
            s.add(o)
            s.flush()
            created += 1
        else:
            o.last_seen_at = now
            o.active = True
            o.renewed_at = max(filter(None, [o.renewed_at, renewed]), default=None)
            if not o.has_detail:
                o.mode, o.cities, o.seniority = mode, cities, first.seniority
                o.must_skills = canonical_list(first.tags)
            else:
                o.cities = sorted(set(o.cities or []) | set(cities))
            updated += 1
        for it in its:
            src = sources.get(it.external_id)
            if src is None:
                src = OfferSource(
                    offer_id=o.id,
                    source=source,
                    external_id=it.external_id,
                    url=it.url,
                    city=it.cities[0][:100] if it.cities else None,
                    renewed_at=it.renewed_at,
                    last_seen_at=now,
                    active=True,
                )
                s.add(src)
            else:
                src.offer_id = o.id
                src.url = it.url
                src.renewed_at = it.renewed_at
                src.last_seen_at = now
                src.active = True
    s.flush()
    # Not in today's list: gone from the portal
    gone = s.execute(
        update(OfferSource)
        .where(OfferSource.source == source, OfferSource.last_seen_at < now, OfferSource.active)
        .values(active=False)
        .execution_options(synchronize_session=False)
    ).rowcount
    s.execute(
        update(Offer)
        .where(Offer.active, ~Offer.sources.any(OfferSource.active))
        .values(active=False)
        .execution_options(synchronize_session=False)
    )
    return {"postings": len(items), "offers": len(groups), "created": created, "updated": updated, "gone": gone}


def apply_detail(s: Session, o: Offer, d: Detail) -> None:
    if d.pay:
        _apply_pay(o, d.pay, override=True)
    must = canonical_list(d.must)
    nice = [x for x in canonical_list(d.nice) if x not in must]
    if must or nice:
        o.must_skills, o.nice_skills = must, nice
    reqs = parse_requirements(d.requirements_html)
    task_text = "\n".join(d.tasks)
    in_text = reqs.skills_in_text + [x for x in find_in_text(task_text) if x not in reqs.skills_in_text]
    o.text_skills = [x for x in in_text if x not in must and x not in nice]
    o.requirement_groups = reqs.groups
    o.experience_years = reqs.experience_years
    o.languages = d.languages
    o.tasks = d.tasks
    o.benefits = d.benefits
    o.perks = d.perks
    # As long as their columns let them be
    o.equipment = d.equipment[:200] if d.equipment else d.equipment
    o.start = d.start[:20] if d.start else d.start
    o.description = nz.html_to_text(d.description_html)[:8000] or None
    if d.remote_days is not None:
        o.remote_days = d.remote_days
        o.mode = d.mode or o.mode
    if d.cities:
        o.cities = sorted(set(o.cities or []) | set(d.cities))
    if d.seniority:
        o.seniority = d.seniority
    if d.category:
        o.category = d.category
    if d.expires_at:
        o.expires_at = d.expires_at
    if d.company_size and not o.company.size:
        o.company.size = d.company_size[:40]
    o.has_detail = True


def needs_detail(o: Offer, src: OfferSource, refresh_days: int) -> bool:
    if not o.has_detail or src.detail_fetched_at is None:
        return True
    if src.renewed_at and (src.detail_renewed_at is None or src.renewed_at > src.detail_renewed_at):
        return True
    return src.detail_fetched_at < _now() - timedelta(days=refresh_days)


def fetch_details(s: Session, max_details: int | None = None, offer_ids: list[int] | None = None) -> dict[str, int]:
    settings = get_settings()
    cats = settings.nfj_detail_categories
    q = select(Offer).where(Offer.active)
    if cats:
        q = q.where(Offer.category.in_(cats))
    if offer_ids:
        q = q.where(Offer.id.in_(offer_ids))
    todo: list[tuple[Offer, OfferSource]] = []
    for o in s.scalars(q.order_by(Offer.renewed_at.desc().nullslast())):
        src = next((x for x in o.sources if x.source == nfj.SOURCE and x.active), None)
        if src and needs_detail(o, src, settings.detail_refresh_days):
            todo.append((o, src))
    if max_details is not None:
        todo = todo[:max_details]
    done = failed = 0
    with nfj._client() as client:
        for i, (o, src) in enumerate(todo):
            # Read now: after a failed write the row cannot be asked for anything
            external_id = src.external_id
            try:
                raw = nfj.fetch_detail(external_id, client)
                # One detail the database refuses is undone alone; the ones before it and after it stay
                with s.begin_nested():
                    if raw is None:
                        src.active = False
                    else:
                        src.raw_detail = raw
                        src.detail_fetched_at = _now()
                        src.detail_renewed_at = src.renewed_at
                        apply_detail(s, o, nfj.parse_detail(raw))
                    s.flush()
                if raw is not None:
                    done += 1
            except Exception:
                failed += 1
                log.exception("nfj detail failed: %s", external_id)
            if (i + 1) % 25 == 0:
                s.commit()
                log.info("details: %d/%d", i + 1, len(todo))
            nfj.pause()
    s.commit()
    return {"details": done, "detail_failed": failed, "detail_todo": len(todo)}


def reparse(s: Session) -> int:
    """Re-run detail parsing from stored raw JSON (after changing the rules)."""
    n = 0
    for src in s.scalars(select(OfferSource).where(OfferSource.raw_detail.is_not(None))):
        apply_detail(s, src.offer, nfj.parse_detail(src.raw_detail))
        n += 1
    s.commit()
    return n


def run_nfj(
    s: Session,
    max_details: int | None = None,
    skip_details: bool = False,
    postings: list[dict[str, Any]] | None = None,
) -> FetchRun:
    """One fetch: the list (or the given postings, read from a saved list), then the details."""
    run = FetchRun(source=nfj.SOURCE, started_at=_now(), status="running", stats={})
    s.add(run)
    s.commit()
    try:
        postings = postings if postings is not None else nfj.fetch_list()
        items = list(nfj.list_items(postings))
        stats = upsert_list(s, items, nfj.SOURCE)
        s.commit()
        log.info("nfj list: %s", stats)
        if not skip_details:
            stats |= fetch_details(s, max_details=max_details)
        run.stats = stats
        run.status = "ok"
    except Exception as exc:
        s.rollback()
        run.status = "failed"
        run.error = repr(exc)[:2000]
        log.exception("nfj run failed")
    run.finished_at = _now()
    s.add(run)
    s.commit()
    return run
