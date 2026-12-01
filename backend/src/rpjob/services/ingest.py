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

from sqlalchemy import select, update
from sqlalchemy.orm import Session

from rpjob.config import get_settings
from rpjob.models import Company, FetchRun, Offer, OfferSource
from rpjob.services import normalize as nz
from rpjob.services.requirements import parse_requirements
from rpjob.sources import SOURCES, nfj
from rpjob.sources.base import Detail, ListItem
from rpjob.taxonomy import canonical_list, find_in_text

log = logging.getLogger(__name__)


def _now() -> datetime:
    return datetime.now(UTC)


def _company(s: Session, raw: str, logo: str | None, cache: dict[str, Company]) -> Company:
    key = (nz.company_key(raw) or raw.lower())[:200]
    if key in cache:
        c = cache[key]
    else:
        c = s.scalar(select(Company).where(Company.key == key))
        if c is None:
            c = Company(name=nz.company_name(raw)[:200], key=key, is_agency=nz.is_agency(raw))
            s.add(c)
            s.flush()
        cache[key] = c
    # An address longer than the column is no address once cut: it is left out
    if logo and len(logo) <= 500 and not c.logo_url:
        c.logo_url = logo
    return c


PAY_FIELDS = ("b2b_min", "b2b_max", "uop_min", "uop_max")
#: An offer keeps this many of its former pays
PAY_HISTORY = 12


def _apply_pay(o: Offer, pay: dict[str, Any], override: bool, remember: bool = True) -> None:
    """Sets the pay. With `remember`, a pay that differs from the one before leaves the former in the offer's history."""
    before = {k: getattr(o, k) for k in PAY_FIELDS}
    _set_pay(o, pay, override)
    after = {k: getattr(o, k) for k in PAY_FIELDS}
    # An advert that paid something and now pays something else: what it paid is remembered
    if remember and o.id is not None and any(before.values()) and any(after.values()) and before != after:
        o.pay_history = [*(o.pay_history or []), {"at": _now().isoformat(), **before}][-PAY_HISTORY:]


def _set_pay(o: Offer, pay: dict[str, Any], override: bool) -> None:
    for k in PAY_FIELDS:
        if override or k in pay:
            setattr(o, k, pay.get(k))
    if pay.get("pay_raw") and (override or not o.pay_raw):
        o.pay_raw = pay["pay_raw"]
    if pay.get("paid_leave") is not None:
        o.paid_leave = pay["paid_leave"]


#: Of two portals' words on the same job, the freer way of working is the one kept
MODES = ("office", "hybrid", "remote")


def _from_list(o: Offer, it: ListItem, fresh: bool) -> None:
    """What the list says about an offer no detail page has described yet. A portal whose list says
    less (NFJ shows three skills) does not take away what another's said."""
    must = canonical_list(it.tags)
    nice = [x for x in canonical_list(it.nice) if x not in must]
    if fresh or len(must) >= len(o.must_skills or []):
        o.must_skills = must
        if nice or fresh:
            o.nice_skills = nice
    if it.languages:
        o.languages = it.languages
    if it.expires_at:
        o.expires_at = it.expires_at


def upsert_list(s: Session, items: list[ListItem], source: str) -> dict[str, int]:
    """Fold the list into offers. Returns counts."""
    now = _now()
    groups: dict[str, list[ListItem]] = defaultdict(list)
    # What would not fit its column cannot be kept whole: such an advert is skipped, not the run
    items = [it for it in items if len(it.external_id) <= 300 and len(it.url) <= 600]
    for it in items:
        it.title = it.title[:300]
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
    # An advert we know that comes back with another pay has another key: it is found by its own id on the portal, so it
    # stays the same offer (with its marks, applications and the day we first saw it) and its former pay is remembered
    owners = {o.id: o for o in s.scalars(select(Offer).where(Offer.id.in_({src.offer_id for src in sources.values()})))}
    # The offers another portal lists too: what this list says of them is added to what the other said, not put in its place
    shared = set(
        s.scalars(
            select(OfferSource.offer_id).where(
                OfferSource.source != source, OfferSource.active, OfferSource.offer_id.in_([o.id for o in existing.values()])
            )
        )
    )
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
            was = next((owners.get(sources[it.external_id].offer_id) for it in its if it.external_id in sources), None)
            # Not when its old key is listed today too: then that is a job of its own
            if was is not None and was.dedupe_key not in groups:
                was.dedupe_key = key
                _apply_pay(was, first.pay, override=True)
                existing[key] = o = was
        if o is None:
            o = Offer(
                dedupe_key=key,
                company_id=company.id,
                title=first.title,
                category=first.category,
                seniority=first.seniority,
                mode=mode,
                cities=cities,
                posted_at=posted,
                renewed_at=renewed,
                first_seen_at=now,
                last_seen_at=now,
                active=True,
            )
            _apply_pay(o, first.pay, override=True)
            _from_list(o, first, fresh=True)
            s.add(o)
            s.flush()
            created += 1
        else:
            o.last_seen_at = now
            o.active = True
            o.renewed_at = max(filter(None, [o.renewed_at, renewed]), default=None)
            if not o.has_detail:
                if o.id in shared:
                    o.cities = sorted(set(o.cities or []) | set(cities))
                    o.mode = max(o.mode, mode, key=lambda m: MODES.index(m) if m in MODES else 0)
                    o.seniority = [*(o.seniority or []), *(x for x in first.seniority or [] if x not in (o.seniority or []))]
                else:
                    o.mode, o.cities, o.seniority = mode, cities, first.seniority
                _from_list(o, first, fresh=False)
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
        # The first reading of the advert's page is no change of pay: the page may round what the list said. Later ones are
        _apply_pay(o, d.pay, override=True, remember=bool(o.has_detail))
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
    o.languages = d.languages or o.languages
    o.tasks = d.tasks
    o.benefits = d.benefits
    o.perks = d.perks
    o.equipment = d.equipment
    o.start = d.start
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
        o.company.size = d.company_size
    o.has_detail = True


def needs_detail(o: Offer, src: OfferSource, refresh_days: int) -> bool:
    if not o.has_detail or src.detail_fetched_at is None:
        return True
    if src.renewed_at and (src.detail_renewed_at is None or src.renewed_at > src.detail_renewed_at):
        return True
    return src.detail_fetched_at < _now() - timedelta(days=refresh_days)


def detail_categories(source: str) -> list[str] | None:
    """The categories whose detail pages this portal is asked for (None = all of them)."""
    if source == nfj.SOURCE:
        return get_settings().nfj_detail_categories or None
    return getattr(SOURCES[source], "DETAIL_CATEGORIES", None)


def fetch_details(
    s: Session, max_details: int | None = None, offer_ids: list[int] | None = None, source: str = nfj.SOURCE
) -> dict[str, int]:
    settings = get_settings()
    portal = SOURCES[source]
    cats = detail_categories(source)
    q = select(Offer).where(Offer.active)
    if cats:
        q = q.where(Offer.category.in_(cats))
    if offer_ids:
        q = q.where(Offer.id.in_(offer_ids))
    todo: list[tuple[Offer, OfferSource]] = []
    for o in s.scalars(q.order_by(Offer.renewed_at.desc().nullslast())):
        src = next((x for x in o.sources if x.source == source and x.active), None)
        # An offer on two portals is described by one: the first whose detail page was read, for as long as its advert is up
        if any(x.source != source and x.active and x.raw_detail is not None for x in o.sources):
            continue
        if src and needs_detail(o, src, settings.detail_refresh_days):
            todo.append((o, src))
    cap = getattr(portal, "MAX_DETAILS_PER_RUN", None)
    if cap is not None and offer_ids is None:
        max_details = cap if max_details is None else min(cap, max_details)
    if max_details is not None:
        todo = todo[:max_details]
    done = failed = 0
    with portal._client() as client:
        for i, (o, src) in enumerate(todo):
            try:
                raw = portal.fetch_detail(src.external_id, client)
                if raw is None:
                    src.active = False
                else:
                    src.raw_detail = raw
                    src.detail_fetched_at = _now()
                    src.detail_renewed_at = src.renewed_at
                    apply_detail(s, o, portal.parse_detail(raw))
                    done += 1
            except Exception:
                failed += 1
                log.exception("%s detail failed: %s", source, src.external_id)
            if (i + 1) % 25 == 0:
                s.commit()
                log.info("%s details: %d/%d", source, i + 1, len(todo))
            portal.pause()
    s.commit()
    return {"details": done, "detail_failed": failed, "detail_todo": len(todo)}


def reparse(s: Session) -> int:
    """Re-run detail parsing from stored raw JSON (after changing the rules)."""
    n = 0
    for src in s.scalars(select(OfferSource).where(OfferSource.raw_detail.is_not(None))):
        apply_detail(s, src.offer, SOURCES[src.source].parse_detail(src.raw_detail))
        n += 1
    s.commit()
    return n


def run_source(
    s: Session,
    source: str,
    max_details: int | None = None,
    skip_details: bool = False,
    postings: Any = None,
) -> FetchRun:
    """One portal's fetch: the list (or the given postings, read from a saved list), then the details."""
    portal = SOURCES[source]
    run = FetchRun(source=source, started_at=_now(), status="running", stats={})
    s.add(run)
    s.commit()
    try:
        postings = postings if postings is not None else portal.fetch_list()
        items = list(portal.list_items(postings))
        if not items:
            # A portal never has nothing: an empty list is a broken answer, and must not mark every offer gone
            raise RuntimeError(f"{source}: the list came back empty")
        stats = upsert_list(s, items, source)
        s.commit()
        log.info("%s list: %s", source, stats)
        if not skip_details:
            stats |= fetch_details(s, max_details=max_details, source=source)
        run.stats = stats
        run.status = "ok"
    except Exception as exc:
        s.rollback()
        run.status = "failed"
        run.error = repr(exc)[:2000]
        log.exception("%s run failed", source)
    run.finished_at = _now()
    s.add(run)
    s.commit()
    return run


def run_nfj(
    s: Session,
    max_details: int | None = None,
    skip_details: bool = False,
    postings: list[dict[str, Any]] | None = None,
) -> FetchRun:
    return run_source(s, nfj.SOURCE, max_details=max_details, skip_details=skip_details, postings=postings)


def run_all(s: Session, only: list[str] | None = None) -> list[FetchRun]:
    """Every portal in turn; one that fails does not stop the next."""
    return [run_source(s, key) for key in SOURCES if only is None or key in only]


#: A run still "running" after this long was cut off (the process died): it is closed as failed
CUT_OFF = timedelta(hours=6)


def close_cut_off_runs(s: Session) -> int:
    n = 0
    for run in s.scalars(select(FetchRun).where(FetchRun.status == "running", FetchRun.started_at < _now() - CUT_OFF)):
        run.status, run.error, run.finished_at = "failed", "cut off before it finished", _now()
        n += 1
    s.commit()
    return n


def due_sources(s: Session, since: datetime) -> list[str]:
    """The portals with no good run since `since` (the last of the worker's hours), and none under way."""
    due = []
    for key in SOURCES:
        fresh = s.scalar(
            select(FetchRun.id).where(
                FetchRun.source == key, FetchRun.started_at >= since, FetchRun.status.in_(["ok", "running"])
            ).limit(1)
        )
        under_way = s.scalar(
            select(FetchRun.id).where(FetchRun.source == key, FetchRun.status == "running", FetchRun.started_at >= _now() - CUT_OFF).limit(1)
        )
        if fresh is None and under_way is None:
            due.append(key)
    return due
