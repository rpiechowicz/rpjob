"""The advert's requirements text -> bullets grouped by what they are about.

Groups: experience (years, seniority, the kind of work done before), area (domain knowledge),
work (how they want you to work: on your own, in a team, communication), language, nice (the
advert's "nice to have" part). Bullets that only list technologies are counted, not shown:
the skill chips already say it.

Rules, not a model: keyword lists in Polish and English. Each rule is visible here and testable.
"""

import re
from dataclasses import dataclass, field

from rpjob.services.normalize import html_to_text, tidy_item, years_in
from rpjob.taxonomy import find_in_text

KINDS = ("experience", "area", "work", "language", "nice")

_NICE_HEAD = re.compile(
    r"^(nice[\s-]to[\s-]have|mile widziane|dodatkowym atutem|atutem|plus(em)?|bonus|"
    r"what would be a plus|it would be great if|będzie atutem|dodatkowo mile)",
    re.IGNORECASE,
)
_NICE_INLINE = re.compile(r"(nice[\s-]to[\s-]have\s*:?|mile widziane\s*:?)", re.IGNORECASE)
_MUST_HEAD = re.compile(
    r"^(requirements|wymagania|about you|qualifications|czego oczekujemy|oczekujemy|"
    r"we expect|must[\s-]have|kompetencje wymagane|what you need|our requirements)",
    re.IGNORECASE,
)
_LANGUAGE = re.compile(
    r"\b(english|angielsk\w*|polish|polsk\w*|german|niemieck\w*|język\w*|language)\b", re.IGNORECASE
)
_EXPERIENCE = re.compile(
    r"(doświadczeni\w*|experience|seniorsk\w*|\bsenior\b|commercial|komercyjn\w*|"
    r"full[\s-]?stack|front[\s-]?end|back[\s-]?end|software engineer|developer\w*)",
    re.IGNORECASE,
)
_WORK = re.compile(
    r"(samodzieln\w*|komunikac\w*|communicat\w*|\bteam\w*|zespo\w*|proaktyw\w*|proactiv\w*|"
    r"ownership|odpowiedzialn\w*|independ\w*|agile|scrum|problem[\s-]solving|"
    r"rozwiązywani\w*|analityczn\w*|analytical|otwarto\w*|curiosity|ciekawo\w*|"
    r"judgment|współprac\w*|collaborat\w*|cross[\s-]functional|mindset|attitude|"
    r"code review|best practices|dobrych praktyk|narzędzi\w* (wspieran\w* przez )?(ai|sztuczn\w*)|"
    r"ai tools|ai-assisted|openness|otwartość)",
    re.IGNORECASE,
)
_SPLIT_RUN_ON = re.compile(r",(?=\s*[A-ZĄĆĘŁŃÓŚŹŻ])")


@dataclass
class Requirements:
    groups: list[dict] = field(default_factory=list)
    #: Bullets that only list technologies (shown as chips instead)
    tech_bullets: int = 0
    experience_years: int | None = None
    #: Skills named anywhere in the text (canonical)
    skills_in_text: list[str] = field(default_factory=list)


def _lines(html: str) -> list[tuple[str, bool]]:
    """(text, is_bullet) in document order. A 'Nice to have' glued to the previous bullet
    ('...communicationNice to have') is cut off into a heading of its own."""
    marked = re.sub(r"<li[^>]*>", "\n• ", html or "", flags=re.IGNORECASE)
    text = html_to_text(marked)
    text = _NICE_INLINE.sub(lambda m: "\n" + m.group(1) + "\n", text)
    out: list[tuple[str, bool]] = []
    for raw in text.splitlines():
        line = raw.strip()
        if not line:
            continue
        if line.startswith("•"):
            out.append((line.lstrip("• ").strip(), True))
        else:
            out.append((line, False))
    return out


def _explode(item: str) -> list[str]:
    """One long bullet holding several (commas followed by a capital letter) -> several."""
    if len(item) > 160 and _SPLIT_RUN_ON.search(item):
        return [p for p in (s.strip() for s in _SPLIT_RUN_ON.split(item)) if len(p) > 3]
    return [item]


def classify(item: str, in_nice: bool) -> str:
    if in_nice:
        return "nice"
    if _LANGUAGE.search(item) and len(item) < 160:
        return "language"
    if years_in(item) is not None:
        return "experience"
    skills = find_in_text(item)
    if skills and len(item) < 90 and not _WORK.search(item):
        return "tech"
    if _WORK.search(item):
        return "work"
    if _EXPERIENCE.search(item):
        return "experience"
    return "area"


def parse_requirements(html: str | None) -> Requirements:
    lines = _lines(html or "")
    bullets_exist = any(is_b for _, is_b in lines)
    in_nice = False
    buckets: dict[str, list[str]] = {k: [] for k in KINDS}
    tech = 0
    for text, is_bullet in lines:
        if not is_bullet:
            head = text.rstrip(":").strip()
            if _NICE_HEAD.search(head) and len(head) < 80:
                in_nice = True
                continue
            if _MUST_HEAD.search(head) and len(head) < 80:
                in_nice = False
                continue
            # No bullets at all: treat short paragraphs as bullets
            if bullets_exist or not (15 <= len(text) <= 300):
                continue
        for piece in _explode(text):
            item = tidy_item(piece)
            if len(item) < 4:
                continue
            kind = classify(item, in_nice)
            if kind == "tech":
                tech += 1
                continue
            if item not in buckets[kind]:
                buckets[kind].append(item)
    years = None
    for item in buckets["experience"]:
        y = years_in(item)
        if y is not None and _EXPERIENCE.search(item):
            years = y if years is None else min(years, y)
    plain = "\n".join(t for t, _ in lines)
    return Requirements(
        groups=[{"kind": k, "items": buckets[k]} for k in KINDS if buckets[k]],
        tech_bullets=tech,
        experience_years=years,
        skills_in_text=find_in_text(plain),
    )
