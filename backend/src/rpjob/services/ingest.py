"""A fetch run: the portal's list -> offers in the database, then details where needed.

1. Every IT posting from the list is folded into an offer by company + title + pay (NFJ lists a
   job once per city). New offers are created, known ones refreshed, the rest marked inactive.
   The same job on another portal joins the offer too when its pay is a little off or not named.
2. Details are fetched for active offers in the configured categories that have none yet, were
   renewed since, or whose detail is older than detail_refresh_days.
3. With the pages read, the offers that are one job on two portals are joined by what the adverts say
   (services.samejob): the list alone, with no text to go by, finds few of them.
4. Offers past the day their advert says it ends are closed, listed or not.
Scores are not stored: a search's results are scored when shown (services.matching).
"""

import logging
from collections import defaultdict
from datetime import UTC, datetime, timedelta
from typing import Any

from sqlalchemy import and_, func, select, update
from sqlalchemy.orm import Session

from rpjob.config import get_settings
from rpjob.models import Company, FetchRun, Offer, OfferSource
from rpjob.services import normalize as nz
from rpjob.services.requirements import parse_requirements
from rpjob.sources import SOURCES, nfj
from rpjob.sources.base import Detail, ListItem
from rpjob.taxonomy import canonical_list, find_in_text
from rpjob.taxonomy.roles import LEVEL_COVERS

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


#: A list with fewer than this share of the postings active now is taken for a broken answer
MIN_LIST_SHARE = 0.5
#: ...once there are at least this many: a small collection (a first run, a test) may shrink freely
MIN_LIST_GUARD = 50


class ListRefused(Exception):
    """The portal's list is too short to be believed: nothing was changed."""


#: Of two portals' words on the same job, the freer way of working is the one kept
MODES = ("office", "hybrid", "remote")
#: Two portals' pays for one job may differ by this share of the larger (one rounds, one counts the hours otherwise)
PAY_NEAR = 0.1
#: An advert is closed this long after the day it says it ends (the portals' clocks and ours are not one)
EXPIRY_GRACE = timedelta(hours=24)
_LEVEL_OF = {s: lv for lv, ss in LEVEL_COVERS.items() for s in ss}


def near_pay(a: dict[str, Any], b: dict[str, Any]) -> bool:
    """Whether two pays can be one job's: one names none, or every bound both name is within PAY_NEAR."""
    a, b = ({k: x.get(k) for k in PAY_FIELDS} for x in (a, b))
    if not any(a.values()) or not any(b.values()):
        return True
    shared = False
    for kind in ("b2b", "uop"):
        ours, theirs = (a[f"{kind}_min"], a[f"{kind}_max"]), (b[f"{kind}_min"], b[f"{kind}_max"])
        if not (any(ours) and any(theirs)):
            continue
        shared = True
        if any(x and y and abs(x - y) > PAY_NEAR * max(x, y) for x, y in zip(ours, theirs, strict=True)):
            return False
    # A B2B rate on one portal and a contract's pay on the other say nothing of each other
    return shared


def _same_level(a: list[str] | None, b: list[str] | None) -> bool:
    ours, theirs = ({_LEVEL_OF.get(x, x) for x in v or []} for v in (a, b))
    return not ours or not theirs or bool(ours & theirs)


def _pay_of(o: Offer) -> dict[str, Any]:
    return {k: getattr(o, k) for k in PAY_FIELDS}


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


def upsert_list(s: Session, items: list[ListItem], source: str) -> dict[str, int]:
    """Fold the list into offers. Returns counts."""
    now = _now()
    # What is not in the list is marked gone below. A list cut short or empty (an error answered
    # with 200, a changed shape) would take every offer away until the next good run: refuse it
    active = s.scalar(select(func.count()).select_from(OfferSource).where(OfferSource.source == source, OfferSource.active)) or 0
    if active >= MIN_LIST_GUARD and len(items) < active * MIN_LIST_SHARE:
        raise ListRefused(f"{source}: the list has {len(items)} postings where {active} are active; nothing changed")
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
                OfferSource.source != source, OfferSource.active, OfferSource.offer_id.in_([o.id for o in existing.values()] + list(owners))
            )
        )
    )
    # The jobs only other portals list, by company and title: one of them may be the job a new advert here is about
    elsewhere: dict[tuple[int, str], list[Any]] = defaultdict(list)
    for row in s.execute(
        select(Offer.id, Offer.company_id, Offer.title, Offer.seniority, *(getattr(Offer, k) for k in PAY_FIELDS)).where(
            Offer.active,
            Offer.sources.any(and_(OfferSource.source != source, OfferSource.active)),
            ~Offer.sources.any(and_(OfferSource.source == source, OfferSource.active)),
        )
    ):
        elsewhere[(row.company_id, nz.title_key(row.title))].append(row)
    companies: dict[str, Company] = {}
    created = updated = joined = 0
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
            # An advert in another portal's offer that says today what it said the last time stays there, whatever key the
            # offer goes by: its text joined it to that portal's advert of the job (services.samejob), and nothing of it changed
            known = [sources[it.external_id] for it in its if it.external_id in sources]
            stays = next((src for src in known if src.list_key == key and src.offer_id in shared), None)
            o = owners.get(stays.offer_id) if stays is not None else None
        if o is None:
            was = next((owners.get(sources[it.external_id].offer_id) for it in its if it.external_id in sources), None)
            # Not when its old key is listed today too: then that is a job of its own
            if was is not None and was.dedupe_key not in groups:
                same_pay = nz.pay_signature(first.pay) == was.dedupe_key.rsplit("|", 1)[-1]
                if was.id in shared and not same_pay:
                    # The offer is another portal's too and goes by that one's pay. A pay close to it is the same job
                    # still (each portal keeps its own figure, neither is a change); one far from it is a job of its own
                    o = was if near_pay(_pay_of(was), first.pay) else None
                else:
                    was.dedupe_key = key
                    if not same_pay:
                        _apply_pay(was, first.pay, override=True)
                    existing[key] = o = was
        if o is None:
            # Another portal's offer of this company with this title, at this level, the pay close or unnamed on
            # one side: the same job. Two such and nothing says which: none is taken
            close = [
                j for j in elsewhere.get((company.id, nz.title_key(first.title)), [])
                if _same_level(j.seniority, first.seniority) and near_pay(j._asdict(), first.pay)
            ]
            if len(close) == 1:
                o = s.get(Offer, close[0].id)
                elsewhere[(company.id, nz.title_key(first.title))].remove(close[0])
                shared.add(o.id)
                if not any(_pay_of(o).values()):
                    _apply_pay(o, first.pay, override=True, remember=False)
                joined += 1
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
        # The day it ends, as today's list has it (a prolonged advert says so here first): the latest of its postings
        ends = max((it.expires_at for it in its if it.expires_at), default=None)
        if ends:
            o.expires_at = ends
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
                    list_key=key,
                )
                s.add(src)
            else:
                src.offer_id = o.id
                src.list_key = key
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
    return {"postings": len(items), "offers": len(groups), "created": created, "updated": updated, "joined": joined, "gone": gone}


def close_expired(s: Session) -> int:
    """Offers past the day their advert ends are closed, even where a portal still lists them."""
    return s.execute(
        update(Offer)
        .where(Offer.active, Offer.expires_at < _now() - EXPIRY_GRACE)
        .values(active=False)
        .execution_options(synchronize_session=False)
    ).rowcount


def apply_detail(s: Session, o: Offer, d: Detail) -> None:
    if d.pay:
        # The first reading of the advert's page is no change of pay: the page may round what the list said. Later ones are
        _apply_pay(o, d.pay, override=True, remember=bool(o.has_detail))
    must = canonical_list(d.must)
    nice = [x for x in canonical_list(d.nice) if x not in must]
    if not (must or nice):
        # The page tags nothing: the list's tags stand
        must, nice = list(o.must_skills or []), list(o.nice_skills or [])
    reqs = parse_requirements(d.requirements_html, whole=d.whole)
    tasks = d.tasks or reqs.tasks
    in_text = reqs.skills_in_text + [x for x in find_in_text("\n".join(d.tasks)) if x not in reqs.skills_in_text]
    # What the advert's "nice to have" part names is welcome, whether the portal's tags say so or not; what its
    # requirements and tasks name beyond the tags is kept apart: found by a search, and counted in the score for less
    # than a tag (services.matching)
    nice += [x for x in reqs.nice_skills if x not in must and x not in nice and x not in in_text]
    o.must_skills, o.nice_skills = must, nice
    o.text_skills = [x for x in in_text if x not in must and x not in nice]
    o.requirement_groups = reqs.groups
    o.experience_years = reqs.experience_years
    o.languages = d.languages or o.languages
    o.tasks = tasks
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
        # An offer is as many adverts as cities (NFJ): it runs for as long as the last of them
        ends = [x for x in (o.expires_at, d.expires_at) if x and x > _now()]
        o.expires_at = max(ends) if ends else d.expires_at
    if d.company_size and not o.company.size:
        o.company.size = d.company_size[:40]
    o.has_detail = True


def needs_detail(o: Offer, src: OfferSource, refresh_days: int) -> bool:
    if not o.has_detail or src.detail_fetched_at is None:
        return True
    if src.renewed_at and (src.detail_renewed_at is None or src.renewed_at > src.detail_renewed_at):
        return True
    return src.detail_fetched_at < _now() - timedelta(days=refresh_days)


def detail_categories() -> list[str] | None:
    """The categories whose detail pages the portals are asked for (None = all of them)."""
    return get_settings().detail_categories or None


def fetch_details(
    s: Session, max_details: int | None = None, offer_ids: list[int] | None = None, source: str = nfj.SOURCE
) -> dict[str, int]:
    settings = get_settings()
    portal = SOURCES[source]
    cats = detail_categories()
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
    if offer_ids is None:
        cap = settings.max_details_per_run
        max_details = cap if max_details is None else min(cap, max_details)
    if max_details is not None:
        todo = todo[:max_details]
    done = failed = in_a_row = 0
    with portal._client() as client:
        for i, (o, src) in enumerate(todo):
            # Read now: after a failed write the row cannot be asked for anything
            external_id = src.external_id
            try:
                raw = portal.fetch_detail(external_id, client)
                # One detail the database refuses is undone alone; the ones before it and after it stay
                with s.begin_nested():
                    if raw is None:
                        src.active = False
                    else:
                        src.raw_detail = raw
                        src.detail_fetched_at = _now()
                        src.detail_renewed_at = src.renewed_at
                        apply_detail(s, o, portal.parse_detail(raw))
                    s.flush()
                if raw is not None:
                    done += 1
                in_a_row = 0
            except Exception:
                failed += 1
                in_a_row += 1
                log.exception("%s detail failed: %s", source, external_id)
                if in_a_row >= settings.detail_failures_stop:
                    # Page after page fails: the portal is down or refusing us, and asking on would only make it worse
                    log.error("%s details: %d failed in a row, the round ends here", source, in_a_row)
                    break
            if (i + 1) % 25 == 0:
                s.commit()
                log.info("%s details: %d/%d", source, i + 1, len(todo))
            portal.pause()
    s.commit()
    return {"details": done, "detail_failed": failed, "detail_todo": len(todo)}


def reparse(s: Session) -> int:
    """Re-run detail parsing from stored raw JSON (after changing the rules)."""
    n = 0
    # An offer with several pages read is described by the last one applied: an advert that is still up, the newest read
    pages = select(OfferSource).where(OfferSource.raw_detail.is_not(None)).order_by(OfferSource.active, OfferSource.detail_fetched_at)
    for src in s.scalars(pages):
        apply_detail(s, src.offer, SOURCES[src.source].parse_detail(src.raw_detail))
        n += 1
        if n % 500 == 0:
            s.flush()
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
    # It reads this module's pay rules: imported here, the two do not wait on each other
    from rpjob.services.samejob import join_same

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
            try:
                stats["same"] = join_same(s)
                s.commit()
            except Exception:
                # The list and the pages are in: a join that failed is tried again by the next run, and fails no fetch
                s.rollback()
                log.exception("%s: joining one job's adverts failed", source)
        stats["expired"] = close_expired(s)
        s.commit()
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
            select(FetchRun.id).where(
                FetchRun.source == key, FetchRun.status == "running", FetchRun.started_at >= _now() - CUT_OFF
            ).limit(1)
        )
        if fresh is None and under_way is None:
            due.append(key)
    return due
