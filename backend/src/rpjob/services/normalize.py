"""Portal data -> our units. Pure functions, no database, so every rule is easy to test.

Pay is monthly PLN: hourly rates x 168 h, daily x 21 days. B2B is net, a contract of
employment (UoP, NFJ "permanent") gross, as the adverts give them; we never mix the two.
"""

import re
from datetime import UTC, date, datetime
from typing import Any

from bs4 import BeautifulSoup

from rpjob.taxonomy.roles import city_name

PERIOD_TO_MONTH = {"hour": 168.0, "day": 21.0, "week": 4.33, "month": 1.0, "year": 1 / 12}
#: NFJ contract type -> ours
CONTRACT = {"b2b": "b2b", "permanent": "uop", "uop": "uop", "zlecenie": "uz", "mandate": "uz"}

_LEGAL = re.compile(
    r"\b(sp\.?\s*z\s*o\.?\s*o\.?|sp\.?\s*k\.?|sp\.?\s*j\.?|s\.?\s*a\.?|s\.?\s*c\.?|gmbh|ltd\.?|"
    r"inc\.?|llc|plc|b\.?v\.?|a\.?s\.?|ag)$",
    re.IGNORECASE,
)
_AGENCY = re.compile(r"agencja|kraz|recruit|rekrutac|\bhr\b|headhunt|staffing", re.IGNORECASE)


# ---------------------------------------------------------------- text


def html_to_text(html: str | None) -> str:
    if not html:
        return ""
    soup = BeautifulSoup(html, "html.parser")
    for br in soup.find_all("br"):
        br.replace_with("\n")
    for tag in soup.find_all(["p", "li", "div", "h1", "h2", "h3", "h4", "h5", "h6"]):
        tag.insert_before("\n")
        tag.insert_after("\n")
    text = soup.get_text()
    lines = [re.sub(r"[ \t ]+", " ", ln).strip() for ln in text.splitlines()]
    return "\n".join(ln for ln in lines if ln)


def tidy_item(text: str) -> str:
    """One bullet: single spaces, no trailing punctuation, first letter upper case."""
    s = re.sub(r"\s+", " ", text).strip().strip("•-–·*").strip()
    s = s.rstrip(" ,;.")
    return s[:1].upper() + s[1:] if s else s


# ---------------------------------------------------------------- company


def company_name(raw: str) -> str:
    """'ITFS Sp. z o.o.' -> 'ITFS', 'AVENGA (Agencja Pracy, nr KRAZ: 8448)' -> 'AVENGA'."""
    s = re.sub(r"\([^)]*\)", " ", raw)
    s = re.sub(r"\s+", " ", s).strip(" ,.")
    for _ in range(2):
        s = _LEGAL.sub("", s).strip(" ,.")
    return s or raw.strip()


def company_key(raw: str) -> str:
    return re.sub(r"[^a-z0-9ąćęłńóśźż]+", " ", company_name(raw).lower()).strip()


def is_agency(raw: str) -> bool:
    return bool(_AGENCY.search(raw))


# ---------------------------------------------------------------- pay


def monthly(period: str, low: float | None, high: float | None) -> tuple[int | None, int | None]:
    k = PERIOD_TO_MONTH.get((period or "month").lower())
    if k is None:
        return None, None
    lo = round(low * k) if low is not None else None
    hi = round(high * k) if high is not None else None
    return lo, hi


#: Złoty amounts and the period they can be for. Adverts often name an hourly rate under "a month" (or a day, or a week),
#: now and then thousands as "24", a monthly pay as yearly: the size of the amount says which it is
HOUR_TOP = 320
DAY_TOP = 2000
THOUSANDS_TOP = 60
MONTH_FROM = 2500
YEAR_FROM = 60_000


def real_period(period: str, low: float | None, high: float | None) -> tuple[str, float]:
    """The period a złoty amount is really for, and what to multiply the amount by ("24" a month is 24 000)."""
    said = (period or "month").lower()
    v = high or low or 0
    if said not in PERIOD_TO_MONTH or v <= 0:
        return period, 1.0
    if said in ("month", "year") and v < THOUSANDS_TOP:
        return "Month", 1000.0
    if said in ("month", "day", "week") and v <= HOUR_TOP:
        return "Hour", 1.0
    if said in ("month", "week") and v <= DAY_TOP:
        return "Day", 1.0
    if (said == "hour" and v >= MONTH_FROM) or (said == "year" and v < YEAR_FROM):
        return "Month", 1.0
    if said == "month" and (low or high or 0) >= YEAR_FROM:
        # "158 953 - 295 198 a month": no advert starts there, a year's pay does
        return "Year", 1.0
    return period, 1.0


#: A month's pay in złoty outside these is no pay we can count with: "2 100 - 2 300 a month" for a senior is a day's
#: rate or another currency, and nothing in the advert says which. It is shown as written and counted as not named
PAY_FLOOR = 3500
PAY_TOP = 100_000


def plausible(lo: int | None, hi: int | None) -> bool:
    top = hi or lo
    return top is None or PAY_FLOOR <= top <= PAY_TOP


def pay_from_types(types: dict[str, Any], currency: str = "PLN") -> dict[str, Any]:
    """NFJ essentials.originalSalary.types -> our pay fields.

    {"b2b": {"period": "Hour", "range": [150, 160], "paidHoliday": false}} ->
    {"b2b_min": 25200, "b2b_max": 26880, "paid_leave": False, "pay_raw": {...}}
    """
    out: dict[str, Any] = {"pay_raw": {}, "paid_leave": None}
    leave_flags: list[bool] = []
    for kind, spec in (types or {}).items():
        ours = CONTRACT.get(kind.lower())
        if ours not in ("b2b", "uop") or not isinstance(spec, dict):
            continue
        rng = spec.get("range") or [None, None]
        low, high = (rng + [None, None])[:2]
        period = spec.get("period") or "Month"
        if not (low or high):
            # "0-0" is an advert that names no pay
            continue
        said = None
        written = (period, low, high)
        if currency.upper() == "PLN":
            real, times = real_period(period, low, high)
            if real.lower() != period.lower() or times != 1:
                said, period = period, real
                low, high = (v * times if v is not None else None for v in (low, high))
            if not plausible(*monthly(period, low, high)):
                # Whatever period it is read as, the amount is no month's pay: kept as the advert wrote it, not counted
                out["pay_raw"][ours] = {"period": written[0], "min": written[1], "max": written[2], "currency": currency, "odd": True}
                continue
        out["pay_raw"][ours] = {"period": period, "min": low, "max": high, "currency": currency}
        if said and said.lower() != period.lower():
            # What the advert called it, so the sheet can say the amount was read otherwise
            out["pay_raw"][ours]["said"] = said
        if currency.upper() == "PLN":
            lo, hi = monthly(period, low, high)
            out[f"{ours}_min"], out[f"{ours}_max"] = lo, hi
        if "paidHoliday" in spec and spec["paidHoliday"] is not None:
            leave_flags.append(bool(spec["paidHoliday"]))
        elif ours == "uop":
            leave_flags.append(True)  # a contract of employment always has paid leave
    if leave_flags:
        out["paid_leave"] = any(leave_flags)
    return out


def pay_from_list_salary(salary: dict[str, Any] | None) -> dict[str, Any]:
    """NFJ list 'salary' (one contract type) -> our pay fields."""
    if not salary:
        return {"pay_raw": {}, "paid_leave": None}
    kind = salary.get("type") or "b2b"
    types = {kind: {"period": salary.get("period"), "range": [salary.get("from"), salary.get("to")]}}
    out = pay_from_types(types, salary.get("currency") or "PLN")
    out["paid_leave"] = None  # the list does not say; the detail will
    return out


def pay_signature(fields: dict[str, Any]) -> str:
    parts = []
    for k in ("b2b", "uop"):
        lo, hi = fields.get(f"{k}_min"), fields.get(f"{k}_max")
        if lo or hi:
            parts.append(f"{k}{lo}-{hi}")
    return ",".join(parts)


# ---------------------------------------------------------------- the rest


#: What a portal or a recruiter adds to a title that is not the job: who may apply, the contract, where one works.
#: "Java Developer (k/m)" on one portal and "Java Developer [B2B, remote]" on another are one job
_TITLE_ASIDE = (
    r"k\s*/\s*m(?:\s*/\s*\w+)?|m\s*/\s*k(?:\s*/\s*\w+)?|f\s*/\s*m(?:\s*/\s*\w+)?|m\s*/\s*f(?:\s*/\s*\w+)?|m\s*/\s*w(?:\s*/\s*\w+)?|"
    r"she\s*/\s*he|he\s*/\s*she|all genders|b2b|uop|umowa o pracę|kontrakt|contract|"
    r"(?:100%\s*|fully\s+|praca\s+|w pełni\s+)?(?:remote|remotely|zdalnie|zdalna)|hybrid|hybryd\w*|on-?site|stacjonarn\w*|"
    r"full[\s-]?time|pełny etat|asap|pilne|urgent"
)
_TITLE_ASIDES = re.compile(rf"(?:^|(?<=[\s,;|/+&-]))(?:{_TITLE_ASIDE})(?=$|[\s,;|/+&-])", re.IGNORECASE)
_BRACKET = re.compile(r"[(\[]([^)\]]*)[)\]]")


def _without_asides(m: re.Match[str]) -> str:
    """A bracket that holds nothing but such asides goes; one that says more ("(Java)", "(Senior)") stays as it is."""
    left = _TITLE_ASIDES.sub(" ", m.group(1))
    return " " if not re.search(r"\w", left) else m.group(0)


def title_key(title: str) -> str:
    t = _BRACKET.sub(_without_asides, title.lower())
    t = re.sub(rf"(?:\s+[-–|]\s*|\s+)(?:{_TITLE_ASIDE})\s*$", " ", t, flags=re.IGNORECASE)
    return re.sub(r"[^a-z0-9ąćęłńóśźż+#.]+", " ", t).strip()


def dedupe_key(company_raw: str, title: str, pay: dict[str, Any]) -> str:
    return f"{company_key(company_raw)}|{title_key(title)}|{pay_signature(pay)}"[:400]


def ms_to_dt(ms: int | float | None) -> datetime | None:
    if not ms:
        return None
    return datetime.fromtimestamp(ms / 1000, tz=UTC)


def iso_to_dt(value: str | None) -> datetime | None:
    if not value:
        return None
    try:
        dt = datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError:
        return None
    return dt if dt.tzinfo else dt.replace(tzinfo=UTC)


def start_label(value: str | None, today: date | None = None) -> str | None:
    """'ASAP' or a future ISO date; a date already past means 'ASAP'."""
    if not value:
        return None
    if value.upper() == "ASAP":
        return "ASAP"
    try:
        d = date.fromisoformat(value[:10])
    except ValueError:
        return None
    return "ASAP" if d <= (today or date.today()) else d.isoformat()


def mode_of(location: dict[str, Any] | None, remote_days: int | None = None) -> str:
    loc = location or {}
    kind = (loc.get("type") or "").lower()
    if loc.get("fullyRemote") or kind == "remote" or (remote_days or 0) >= 5:
        return "remote"
    if kind == "hybrid" or (remote_days or 0) > 0 or loc.get("remoteFlexible"):
        return "hybrid"
    return "office"


def cities_of(location: dict[str, Any] | None) -> list[str]:
    out: list[str] = []
    for place in (location or {}).get("places") or []:
        city = city_name(place.get("city") or "")
        if city and city.lower() not in ("remote", "zdalnie") and city not in out:
            out.append(city)
    return out


def languages_of(langs: list[dict[str, Any]] | None) -> list[dict[str, Any]]:
    out = []
    for lang in langs or []:
        code = (lang.get("code") or "").lower()
        if not code:
            continue
        out.append(
            {
                "code": code,
                "level": (lang.get("level") or None),
                "must": (lang.get("type") or "MUST").upper() == "MUST",
            }
        )
    return out


_YEARS = re.compile(
    r"(\d{1,2})(?:\s*[-–]\s*\d{1,2})?\s*(?:\+|or more)?\s*-?\s*(?:lat|lata|letni\w*|rok|roku|years?|yrs?)\b",
    re.IGNORECASE,
)
#: Years written as a word: "roczne doświadczenie", "dwuletnie", "three years"
_YEAR_WORDS = {"roczn": 1, "rok": 1, "one": 1, "dwuletni": 2, "dwa": 2, "two": 2, "trzyletni": 3, "trzy": 3, "three": 3,
               "czteroletni": 4, "cztery": 4, "four": 4, "pięcioletni": 5, "pięć": 5, "five": 5}
_YEARS_WORD = re.compile(
    r"\b(?:(roczn|dwuletni|trzyletni|czteroletni|pięcioletni)\w*|(rok) doświadczenia|(dwa|trzy|cztery) lata|(pięć) lat|"
    r"(one) year|(two|three|four|five) years)\b",
    re.IGNORECASE,
)


def all_years(text: str) -> list[int]:
    """Every count of years a line names, in digits or as a word; of a range ("3-5 lat") its lower end."""
    found = [(m.start(), int(m.group(1))) for m in _YEARS.finditer(text or "")]
    found += [(m.start(), _YEAR_WORDS[next(g for g in m.groups() if g).lower()]) for m in _YEARS_WORD.finditer(text or "")]
    return [y for _, y in sorted(found)]


def years_in(text: str) -> int | None:
    found = all_years(text)
    return found[0] if found else None


def equipment_of(eq: dict[str, Any] | None) -> str | None:
    if not eq:
        return None
    computer = (eq.get("computer") or "").strip()
    systems = eq.get("operatingSystems") or {}
    names = [n for k, n in (("lin", "Linux"), ("mac", "Mac"), ("win", "Windows")) if systems.get(k)]
    device = {"notebook": "Laptop", "laptop": "Laptop", "macbook": "MacBook", "pc": "Komputer"}.get(
        computer.lower(), computer
    )
    if not device and not names:
        return None
    if device == "MacBook" or not names:
        return device or None
    os_txt = names[0] if len(names) == 1 else ", ".join(names[:-1]) + " lub " + names[-1]
    return f"{device or 'Komputer'}: {os_txt}"


#: NFJ benefit enums -> (Polish label, icon kind)
BENEFITS: dict[str, tuple[str, str]] = {
    "sport subscription": ("Karta sportowa", "sport"),
    "private healthcare": ("Prywatna opieka medyczna", "heart"),
    "training budget": ("Budżet szkoleniowy", "learn"),
    "international projects": ("Projekty międzynarodowe", "globe"),
    "flat structure": ("Płaska struktura", "team"),
    "small teams": ("Małe zespoły", "team"),
    "life insurance": ("Ubezpieczenie na życie", "heart"),
    "mental health care": ("Wsparcie zdrowia psychicznego", "heart"),
    "coaching": ("Coaching", "learn"),
    "long-term savings or retirement plans": ("Plan emerytalny", "money"),
    "e-learning platforms": ("Platformy e-learningowe", "learn"),
    "integration events": ("Imprezy integracyjne", "team"),
    "employee referral program": ("Program poleceń", "money"),
    "language classes": ("Lekcje języków", "learn"),
    "career counseling program": ("Doradztwo zawodowe", "learn"),
    "lunch card": ("Karta lunchowa", "money"),
    "dodatkowe dni wolne": ("Dodatkowe dni wolne", "time"),
    "additional days off": ("Dodatkowe dni wolne", "time"),
    "free parking": ("Darmowy parking", "office"),
    "sabbatical": ("Urlop sabatyczny", "time"),
    "conferences": ("Konferencje", "learn"),
    "free coffee": ("Darmowa kawa", "office"),
}

PERKS: dict[str, str] = {
    "free coffee": "darmowa kawa",
    "bike parking": "parking dla rowerów",
    "shower": "prysznic",
    "free parking": "darmowy parking",
    "canteen": "stołówka",
    "playroom": "pokój gier",
    "no dress code": "bez dress code'u",
    "free beverages": "napoje",
    "modern office": "nowoczesne biuro",
    "free snacks": "przekąski",
    "in-house trainings": "szkolenia wewnętrzne",
    "in-office culinary options": "posiłki w biurze",
    "free lunch": "darmowy lunch",
    "free breakfast": "darmowe śniadania",
    "startup atmosphere": "atmosfera startupu",
    "in-house hack days": "hack days",
    "relax room": "pokój relaksu",
    "chill room": "pokój relaksu",
    "fruits": "owoce",
    "free fruits": "owoce",
    "pet friendly": "można z psem",
}


def benefits_of(benefits: dict[str, Any] | None, flexible_hours: bool | None) -> tuple[list[dict[str, str]], list[str]]:
    items: list[dict[str, str]] = []
    seen: set[str] = set()
    for raw in (benefits or {}).get("benefits") or []:
        label, kind = BENEFITS.get(raw.strip().lower().rstrip("*"), (raw.strip().rstrip("*"), "other"))
        if label not in seen:
            seen.add(label)
            items.append({"label": label, "kind": kind})
    if flexible_hours and "Elastyczne godziny" not in seen:
        items.append({"label": "Elastyczne godziny", "kind": "time"})
    perks = []
    for raw in (benefits or {}).get("officePerks") or []:
        p = PERKS.get(raw.strip().lower(), raw.strip())
        if p and p not in perks:
            perks.append(p)
    return items, perks
