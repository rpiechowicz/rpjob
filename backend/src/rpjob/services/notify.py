"""The mail about new offers: after a fetch, everyone whose search has the switch on hears what the fetch
brought that their search finds. Plain text, as every mail of rpjob for now (services.mail).

"New" is an offer we first saw after the last such mail (or, before the first one, after the search last ran),
that the person has not rejected and has not applied to. Nothing new: no mail.
"""

import logging
from datetime import UTC, datetime
from zoneinfo import ZoneInfo

from sqlalchemy import select
from sqlalchemy.orm import Session

from rpjob.config import get_settings
from rpjob.models import Application, Search, User, UserOffer
from rpjob.services import mail
from rpjob.services.offerview import fmt
from rpjob.services.users import result_of

log = logging.getLogger(__name__)

#: How many of the new offers the mail names, best match first
SHOWN = 6


def _plural(n: int, forms: tuple[str, str, str]) -> str:
    if n == 1:
        return forms[0]
    return forms[1] if n % 10 in (2, 3, 4) and n % 100 not in (12, 13, 14) else forms[2]


def _line(v: dict) -> str:
    pay = v["pay"][0][3] + " " + v["pay"][0][4] if v["pay"] else (f"{v['est'][3]} (szacunek)" if v.get("est") else "bez stawki")
    score = str(round(v["s"], 1)).replace(".", ",")
    return f"{score}  {v['t']}\n     {v['c']} · {v['mode']} · {pay}"


def message(views: list[dict]) -> tuple[str, str]:
    """The subject and text of a mail about these new offers (best match first)."""
    n = len(views)
    words = _plural(n, ("nowa oferta", "nowe oferty", "nowych ofert"))
    subject = f"rpjob: {fmt(n)} {words} dla Ciebie"
    came = _plural(n, ("doszła", "doszły", "doszło"))
    fits = _plural(n, ("pasująca", "pasujące", "pasujących"))
    lines = [f"Od ostatniego razu {came} {fmt(n)} {words}, {fits} do Twoich wymagań. Najlepiej dopasowane:", ""]
    lines += [_line(v) for v in views[:SHOWN]]
    if n > SHOWN:
        lines += ["", f"i {fmt(n - SHOWN)} więcej."]
    app = get_settings().app_url.rstrip("/")
    lines += ["", f"Wszystkie: {app}/", "", f"Nie chcesz takich maili? Wyłącz je pod listą ofert: {app}/"]
    return subject, "\n".join(lines)


def notify_new(s: Session, now: datetime | None = None) -> int:
    """Send the mails; how many went."""
    now = now or datetime.now(UTC)
    tz = ZoneInfo(get_settings().timezone)
    sent = 0
    for search, user in s.execute(
        select(Search, User)
        .join(User, User.id == Search.user_id)
        .where(Search.notify, Search.searched_at.is_not(None), User.disabled_at.is_(None))
    ):
        since = search.notified_at or search.searched_at
        try:
            result = result_of(s, user.id, now, tz)
        except Exception:
            log.exception("notify: the search of account %s could not run", user.id)
            continue
        if result is None:
            continue
        fresh = {o.id for o in result.offers if o.first_seen_at > since}
        if fresh:
            gone = set(s.scalars(select(UserOffer.offer_id).where(UserOffer.user_id == user.id, UserOffer.gone)))
            applied = set(s.scalars(select(Application.offer_id).where(Application.user_id == user.id)))
            fresh -= gone | applied
        views = [v for v in result.views if v["id"] in fresh]
        if views and mail.send(user.email, *message(views)):
            sent += 1
        # Whether or not there was anything: the next mail counts from now
        search.notified_at = now
        s.commit()
    return sent
