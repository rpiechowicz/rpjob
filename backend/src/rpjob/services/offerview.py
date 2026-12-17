"""Offer rows -> what the app's list and sheet print: every text ready, nothing left to format.

The keys are short because a result is a few hundred of these in one answer:

    id, t title, c company, sz its size, ag agency (0/1), s score, parts (the score's five parts),
    mu / ni required and nice-to-have skills as [name, 1 when the CV has it],
    pay lines [amount, terms, note, short amount, short terms], top (upper bound in zł, 0 = other currency),
    leave, mode, rd remote days, place, cities, lv seniority, yrs years asked for, la languages,
    src the portals it is on [name, address], hist its history in words, co its company (see company_of),
    est a guess at the pay of an advert that names none [amount, terms, where from, short amount, short terms, per hour] or null,
    start, exp / left (valid until, days left), eq equipment, d / ago / nw (days since posted, the same in
    words, 1 when that was in the last day), g requirement groups [name, items, how many more],
    ta / tx tasks and how many more, be / bx benefits and how many more, u the advert's address
"""

import math
import re
from datetime import UTC, datetime
from typing import Any
from zoneinfo import ZoneInfo

from rpjob.models import Offer
from rpjob.services.cv import LANG_NAME
from rpjob.services.matching import score
from rpjob.services.search import Criteria
from rpjob.sources import SOURCES

NB = " "
MONTHS = ["sty", "lut", "mar", "kwi", "maj", "cze", "lip", "sie", "wrz", "paź", "lis", "gru"]
LANGUAGES = LANG_NAME | {"hu": "węgierski"}
MODE = {"remote": "zdalnie", "hybrid": "hybrydowo", "office": "w biurze"}
GROUP = {"experience": "Doświadczenie", "area": "Obszar", "work": "Sposób pracy", "nice": "Atut"}
#: How many items of each kind the sheet shows; the rest is "+ N więcej w ogłoszeniu"
CAP = {"experience": 5, "area": 4, "work": 4, "nice": 4}
TASKS, BENEFITS = 6, 8
CONTRACT = {"b2b": ("B2B", "netto"), "uop": ("UoP", "brutto")}
PERIOD = {"hour": "h", "day": "dzień", "month": "mies.", "year": "rok"}
#: The advert named the amount for another period than it is for: "stawka (jaka?)"
SAID = {"month": "miesięczną", "day": "dzienną", "week": "tygodniową", "year": "roczną", "hour": "godzinową"}
DAY_S = 86400


def fmt(n: float) -> str:
    """23500 -> "23 500" (the gap does not break)."""
    return f"{round(n):,}".replace(",", NB)


def _plain(x: float) -> str:
    return (str(int(x)) if x == int(x) else str(x)).replace(".", ",")


def _thousands(v: float) -> str:
    """23500 -> "23,5", for the list's pay column."""
    return _plain(math.floor(v / 100 + 0.5) / 10)


def _range(lo: float | None, hi: float | None, f) -> str:
    return f"{f(lo)}–{f(hi)}" if lo and hi and lo != hi else f(hi or lo or 0)


def per_hour(lo: float | None, hi: float | None, unit: str = "zł") -> str:
    """A monthly range as an hourly one (a month is 168 h, as everywhere we count pay): shown beside every pay
    whose advert names no hourly rate, so offers can be compared by the hour. Marked as counted, not given."""
    h = _range(round(lo / 168) if lo else None, round(hi / 168) if hi else None, fmt)
    return f"≈ {h} {unit} / h" if (lo or hi) else ""


def day(dt: datetime, tz: ZoneInfo) -> str:
    local = dt.astimezone(tz)
    return f"{local.day}{NB}{MONTHS[local.month - 1]}"


def size_text(size: str | None) -> str:
    t = (size or "").strip()
    if m := re.fullmatch(r"(\d+)\s*-\s*(\d+)", t):
        return f"{m[1]}–{m[2]} osób"
    if m := re.fullmatch(r"(\d+)\+", t):
        return f"ponad {fmt(int(m[1]))} osób"
    if t.isdigit():
        return f"{fmt(int(t))} osób"
    return "duża firma" if re.search("large", t, re.IGNORECASE) else ""


def ago_text(days: int) -> str:
    return "dziś" if days <= 0 else "wczoraj" if days == 1 else f"{days} dni temu"


def pay_lines(o: Offer) -> list[dict[str, Any]]:
    """One line per contract the advert offers. Złoty amounts are the monthly ones we count with; another
    currency is printed as the advert gives it, with no conversion."""
    raw = o.pay_raw or {}
    lines = []
    for kind in ("b2b", "uop"):
        r = raw.get(kind)
        if not r:
            continue
        label, tax = CONTRACT[kind]
        currency = str(r.get("currency") or "PLN").upper()
        period = str(r.get("period") or "Month").lower()
        lo, hi = getattr(o, f"{kind}_min"), getattr(o, f"{kind}_max")
        if currency == "PLN" and (lo or hi):
            given = _range(r.get("min"), r.get("max"), fmt)
            # The hourly rate is always there: the advert's own, or counted from the monthly amount
            note = f"{given} zł / h" if period == "hour" else per_hour(lo, hi) + (f" · {given} zł / dzień" if period == "day" else "")
            said = SAID.get(str(r.get("said") or "").lower())
            if said:
                note = (note + " · " if note else "") + f"ogłoszenie podaje to jako stawkę {said}"
            lines.append({"kind": kind, "main": _range(lo, hi, fmt).replace("–", " – ") + " zł", "sub": f"{tax} miesięcznie · {label}",
                          "note": note, "short": _range(lo, hi, _thousands) + " tys.", "unit": f"zł {tax} · {label}", "top": hi or lo})
        else:
            per = PERIOD.get(period, "mies.")
            short = _range(r.get("min"), r.get("max"), lambda v: f"{_thousands(v)} tys." if v >= 1000 else fmt(v))
            lines.append({"kind": kind, "main": _range(r.get("min"), r.get("max"), fmt).replace("–", " – ") + f" {currency}",
                          "sub": f"{tax} / {per} · {label}",
                          # An amount we could not read as a month's pay ("odd") is printed as written, with no hourly rate made of it
                          "note": per_hour(r.get("min"), r.get("max"), currency) if period == "month" and not r.get("odd") else "",
                          "short": short, "unit": f"{currency} / {per} · {label}", "top": 0})
    return lines


def guess_line(g: dict[str, Any] | None) -> list[str] | None:
    """A guess at the pay (services.payguess) as the app prints it."""
    if not g:
        return None
    label, tax = CONTRACT[g["kind"]]
    return [
        _range(g["lo"], g["hi"], fmt).replace("–", " – ") + " zł",
        f"szacunek · {tax} miesięcznie · {label}",
        f"z {fmt(g['n'])} podobnych ofert" + (f": {g['of']}" if g["of"] else ""),
        "~" + _range(g["lo"], g["hi"], _thousands) + " tys.",
        f"szacunek · {label}",
        per_hour(g["lo"], g["hi"]),
    ]


def _leave(o: Offer, pay: list[dict[str, Any]]) -> str:
    """Paid leave, said only where it is a question: every employment contract has it, a B2B one may not."""
    if o.paid_leave is True:
        return "płatny urlop"
    if o.paid_leave is False and any(p["kind"] == "b2b" for p in pay):
        return "bez płatnego urlopu"
    return ""


def _pay_short(o: Offer | dict[str, Any]) -> str:
    """The top contract's range in thousands ("20–28 tys."), from an offer or a former pay of one."""
    get = (lambda k: o.get(k)) if isinstance(o, dict) else (lambda k: getattr(o, k))
    for kind in ("b2b", "uop"):
        lo, hi = get(f"{kind}_min"), get(f"{kind}_max")
        if lo or hi:
            return f"{_range(lo, hi, _thousands)} tys. {CONTRACT[kind][0]}"
    return ""


def history(o: Offer, now: datetime, tz: ZoneInfo) -> list[str]:
    """What we saw happen to the advert: since when we have it, its renewal, its changes of pay."""
    days = math.floor((now - o.first_seen_at).total_seconds() / DAY_S)
    lines = [f"U nas od {day(o.first_seen_at, tz)}" + (f" ({days} dni)" if days > 1 else "")]
    posted = o.posted_at or o.first_seen_at
    if o.renewed_at and (o.renewed_at - posted).total_seconds() > DAY_S:
        hung = math.floor((now - posted).total_seconds() / DAY_S)
        lines.append(f"Odnowione {day(o.renewed_at, tz)}; wisi od {day(posted, tz)}" + (f" ({hung} dni)" if hung > 1 else ""))
    past = [was for was in o.pay_history or [] if isinstance(was, dict)]
    for i, was in enumerate(past):
        try:
            at = datetime.fromisoformat(was["at"])
        except (KeyError, TypeError, ValueError):
            continue
        # Each former pay is set against the one that came after it; only the last against what the advert pays now
        then = past[i + 1] if i + 1 < len(past) else {k: getattr(o, k) for k in ("b2b_max", "uop_max")}
        old, new_top, old_top = _pay_short(was), _top(then), _top(was)
        way = "podniesiona" if new_top > old_top else "obniżona" if new_top < old_top else "zmieniona"
        lines.append(f"Stawka {way} {day(at if at.tzinfo else at.replace(tzinfo=UTC), tz)}" + (f": było {old}" if old else ""))
    return lines


def _top(pay: dict[str, Any]) -> float:
    return max(pay.get("b2b_max") or 0, pay.get("uop_max") or 0)


def company_of(o: Offer, others: list[Offer], applied: list[tuple[str, str]]) -> dict[str, Any]:
    """The offer's company beyond this advert: its other adverts the person's search finds ([id, title, pay, mode,
    level], newest first) and the person's applications to it ([title, how it stands])."""
    rest = sorted((x for x in others if x.id != o.id), key=lambda x: x.posted_at or x.first_seen_at, reverse=True)
    return {
        "n": len(rest),
        "of": [[x.id, x.title, _pay_short(x), MODE.get(x.mode, x.mode), ", ".join(x.seniority or [])] for x in rest[:8]],
        "ap": [list(a) for a in applied],
    }


#: How much of the advert's description the sheet gets
ABOUT_CHARS = 1100
ABOUT_LINES = 10


def about(text: str | None) -> tuple[list[str], int]:
    """The start of the advert's description as paragraphs, and whether there is more of it."""
    if not text:
        return [], 0
    cut = text[:ABOUT_CHARS]
    more = len(text) > ABOUT_CHARS
    if more and " " in cut:
        cut = cut.rsplit(" ", 1)[0] + "…"
    lines = [ln for ln in cut.split("\n") if ln.strip()]
    return lines[:ABOUT_LINES], int(more or len(lines) > ABOUT_LINES)


def offer_view(
    o: Offer, have: set[str], c: Criteria, now: datetime, tz: ZoneInfo, company: dict[str, Any] | None = None,
    guess: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Needs o.company and o.sources loaded."""
    m = score(have, c, o)
    pay = pay_lines(o)
    posted = math.floor((now - (o.posted_at or o.first_seen_at)).total_seconds() / DAY_S)
    left = math.ceil((o.expires_at - now).total_seconds() / DAY_S) if o.expires_at else None
    languages = [
        LANGUAGES.get(x.get("code"), x.get("code") or "")
        + (f" {'ojczysty' if str(x['level']).upper() == 'NATIVE' else x['level']}" if x.get("level") else "")
        + ("" if x.get("must") else " (atut)")
        for x in o.languages or []
    ]
    # The cities the search asked for come first: they are why the offer is here
    wanted = set(c.cities)
    cities = sorted(o.cities or [], key=lambda x: x not in wanted)
    place = ", ".join(cities[:2]) + (f" +{len(cities) - 2}" if len(cities) > 2 else "")
    groups = [
        [GROUP.get(g["kind"], g["kind"]), g["items"][: CAP.get(g["kind"], 4)], max(0, len(g["items"]) - CAP.get(g["kind"], 4))]
        for g in o.requirement_groups or []
        if g.get("kind") != "language"
    ]
    tasks = list(o.tasks or [])
    benefits = [b["label"] for b in o.benefits or []]
    sources = sorted(o.sources, key=lambda x: x.id)
    de, dx = about(o.description)
    url = next((x.url for x in sources if x.active), sources[0].url if sources else "")
    return {
        "id": o.id, "t": o.title, "c": o.company.name, "sz": size_text(o.company.size), "ag": int(bool(o.company.is_agency)),
        "s": m.score, "parts": m.parts,
        "mu": [[n, int(n.lower() in have)] for n in o.must_skills or []],
        "ni": [[n, int(n.lower() in have)] for n in o.nice_skills or []],
        "pay": [[p["main"], p["sub"], p["note"], p["short"], p["unit"]] for p in pay],
        "top": max(o.b2b_max or o.b2b_min or 0, o.uop_max or o.uop_min or 0),
        "est": None if pay else guess_line(guess),
        "leave": _leave(o, pay),
        "mode": MODE.get(o.mode, o.mode), "rd": (o.remote_days or 0) if o.mode == "hybrid" else 0, "place": place, "cities": cities,
        "lv": ", ".join(o.seniority or []), "yrs": o.experience_years or 0, "la": languages,
        "start": "" if not o.start else "od zaraz" if o.start == "ASAP" else "od " + _start_day(o.start, tz),
        "exp": "do " + day(o.expires_at, tz) if o.expires_at else "", "left": left,
        "eq": o.equipment or "", "d": posted, "ago": ago_text(posted), "nw": int(posted < 1),
        "de": de, "dx": dx,
        "g": groups, "ta": tasks[:TASKS], "tx": max(0, len(tasks) - TASKS),
        "be": benefits[:BENEFITS], "bx": max(0, len(benefits) - BENEFITS), "u": url,
        "src": [[SOURCES[x.source].NAME if x.source in SOURCES else x.source, x.url] for x in _portals(sources)],
        "hist": history(o, now, tz), "co": company or {"n": 0, "of": [], "ap": []},
    }


def _portals(sources: list[Any]) -> list[Any]:
    """One advert of each portal the offer is on (a portal lists a job once per city): a live one first."""
    seen: dict[str, Any] = {}
    for x in sorted(sources, key=lambda x: (not x.active, x.id)):
        seen.setdefault(x.source, x)
    return [x for x in seen.values() if x.active] or list(seen.values())[:1]


def _start_day(start: str, tz: ZoneInfo) -> str:
    try:
        dt = datetime.fromisoformat(start)
    except ValueError:
        return start
    return day(dt if dt.tzinfo else dt.replace(tzinfo=UTC), tz)


def application_offer(view: dict[str, Any]) -> dict[str, Any]:
    """What an application's sheet shows of its advert: a few fields of the offer's view."""
    pay = view["pay"][0] if view["pay"] else None
    return {
        "t": view["t"], "c": view["c"], "sz": view["sz"], "s": view["s"], "mode": view["mode"], "lv": view["lv"], "u": view["u"],
        "pay": {"full": pay[0], "terms": pay[1], "short": pay[3], "shortTerms": pay[4]} if pay else None,
    }
