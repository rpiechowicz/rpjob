"""The advert's text -> what it asks for, part by part.

An advert is read as sections, each opened by its heading: what is required ("Requirements", "Wymagania",
"Kogo szukamy"), what is welcome ("Nice to have", "Mile widziane"), the tasks ("Responsibilities", "Zakres
obowiązków"), what the company gives ("We offer", "Oferujemy") and the rest (the company, the project, the
recruitment). Only the first three say anything of the person, so:

- the bullets of the required part are grouped by what they are about: experience (years, seniority, the kind of
  work done before), area (domain knowledge), work (how they want you to work), language; the welcome part's
  bullets are the group "nice". Bullets that only list technologies are counted, not shown: the chips say it;
- a technology counts as named by the advert only where it is asked of the person or is part of the work: the
  required part and the tasks (`skills_in_text`) or the welcome part (`nice_skills`). One named among the benefits
  or in the company's story is not a requirement;
- the years asked for are read from the required part alone.

Two kinds of text come here. NFJ hands the requirements as a field of their own (`whole=False`): all of it is
the required part until a "nice to have" heading. JustJoin and solid.jobs hand the whole advert (`whole=True`):
nothing is a requirement until a heading says so. An advert with no heading we know is not guessed at: its
technologies are still found (anywhere in it, as nothing says where they stand), but no bullets and no years.

Rules, not a model: keyword lists in Polish and English. Each rule is visible here and testable.
"""

import re
from dataclasses import dataclass, field

from bs4 import BeautifulSoup
from bs4.element import NavigableString, Tag

from rpjob.services.normalize import all_years, html_to_text, tidy_item, years_in
from rpjob.taxonomy import find_in_text

KINDS = ("experience", "area", "work", "language", "nice")
#: The sections of an advert. "sub" is no section: a heading that only names a part of the one it stands in
MUST, NICE, TASKS, OFFER, ABOUT = "must", "nice", "tasks", "offer", "about"

_NICE_INLINE = re.compile(r"(nice[\s-]to[\s-]have\s*:?|mile widziane\s*:?)", re.IGNORECASE)
#: A heading -> its section; the first that fits wins, so "what we offer" is tried before "what we expect", and a
#: heading that names the company or its client is about them whatever else it says ("Company profile")
_HEADS: tuple[tuple[str, re.Pattern[str]], ...] = (
    (ABOUT, re.compile(r"company|\bfirm\w*|o nas\b|about us|who we are|kim jesteśmy|klien[ct]\w*|client", re.IGNORECASE)),
    (OFFER, re.compile(
        r"oferujemy|\boferta\b(?! jest dla)|w ofercie|(we|what we) offers?\b|what you(('|’)ll| will) get|"
        r"co (zyskasz|zyskujesz|dostaniesz|otrzymasz|u nas)|benefit|perks|what(('|’)s| is) in it|why (join|us|choose|work)|"
        r"dlaczego (warto|my)|czeka na ciebie|"
        r"zapewniamy|gwarantujemy|in return|professional growth|rozwój\b", re.IGNORECASE)),
    (NICE, re.compile(
        r"nice[\s-]to[\s-]haves?|mile widzian|dobrze widzian|chętnie widzian|atut\w*|plus(em|y|es)?\b|bonus (points|skills)|"
        r"good to have|great if|preferred|optional|opcjonaln|not (required|necessary)|niewymagane|"
        r"additional skills|advantage|convince us even more|dodatkowo\b", re.IGNORECASE)),
    (TASKS, re.compile(
        r"responsibilit|obowiązk|zadani\w*|\btasks?\b|what you(('|’)ll| will) (do|be doing)|you will\b|your (role|day|job|impact|"
        r"mission)|zakres (prac|odpowiedzialności|zadań|współpracy|obowiązków)|czym będziesz|będziesz (odpowiedzialn|się zajmowa)|"
        r"twoja rola|zakres roli|the work\b|duties|what will you do|odpowiedzialność", re.IGNORECASE)),
    (MUST, re.compile(
        r"requirements?\b|required|wymaga\w*|oczekiwania|oczekujemy|expectations?|kogo szukamy|czego szukamy|szukamy (osoby|ciebie)|"
        r"who you are|about you\b|your (profile|experience|skills|background|qualifications)|qualifications?\b|kwalifikacje|"
        r"aplikuj,? jeśli|szukamy właśnie ciebie|czego potrzebujemy|we(('|’)re| are) looking for|what are we looking for|"
        r"must[\s-]haves?|what you(('|’)ll| will)? (need|bring|have)|perfect match|"
        r"you (have|bring|are)\b|what we(('|’)re| are)? (looking for|look for|expect)|we (expect|are looking for|require)|skills\b|"
        r"umiejętności|kompetencje|profil(e)?\b|experience\b|doświadczenie\b|ideal\w* (candidate|kandydat|for this role)|"
        r"eligibility|jest dla ciebie|poziom wiedzy|tech(nology)? stack|stack\b|technolog\w+|you should|should have|"
        r"potrzebujesz|oczekiwane|od ciebie", re.IGNORECASE)),
    (ABOUT, re.compile(
        r"about\b|o nas\b|o firmie|kim jesteśmy|who we are|opis\b|proje[ck]t\w*|locat|lokalizac|work (model|mode)|\brate\b|stawk|"
        r"\bstart\b|recruitment|rekrutac|wynagrodzeni|salary|contract|umowa|forma (współpracy|zatrudnienia)|model (współpracy|"
        r"pracy)|tryb pracy|informacje|details|summary|duration|engagement|zaangażowanie|zespół|\bteam\b|get to know|"
        r"interested|job description|overview|industry|miejsce pracy|zatrudnienie|współpraca|"
        r"how we work|jak pracujemy|proces\b|process\b", re.IGNORECASE)),
)
#: NFJ's requirements field: only these two change anything in it
_FIELD_HEADS = (NICE, MUST)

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

#: Years count as asked of the person only in a line that speaks of their work...
_YEARS_OF_WORK = re.compile(
    r"doświadcz\w*|experience|\bexp\b|staż\w*|komercyjn\w*|commercial|praktyk\w*|prac(y|ujesz|ował\w*|a) (jako|w|na|z|przy)|"
    r"work(ing|ed)?\b|background|hands[\s-]on|track record|years? (of|in|with|as|on)|yrs|(lat|lata|roku?) (w|na|z|jako|pracy|"
    r"w roli)|letni\w*|roczn\w*|seniority", re.IGNORECASE)
#: ...and not in one that speaks of the company's age, the contract's length or a time gone by
_YEARS_NOT_OF_WORK = re.compile(
    r"na rynku|działalno\w*|istniej\w*|years? old|lat temu|years ago|duration|trwa\w*|umow\w* na|contract (for|of)|kontrakt na|"
    r"last \d|ostatni\w* \d|(over|ponad) \d+ (years|lat) (we|our|of history)", re.IGNORECASE)
#: More than this is no requirement of a person ("ponad 20 lat doświadczenia firmy")
YEARS_MAX = 15

#: Marks put in the text where the HTML said "a bullet", "a heading", "a line in bold": private-use characters
_BULLET, _HEAD, _BOLD = "", "", ""
_MARKS = (_BULLET, _HEAD, _BOLD)
_TEXT_BULLET = re.compile(r"^(?:[-–—•*·▪●◦■□➡→✔✓✅☑👉🔹🔸►▶]|\d{1,2}[.)])\s+(?=\S)")
_HEAD_TAGS = ("h1", "h2", "h3", "h4", "h5", "h6")
_HEAD_CLASS = re.compile(r"ql-header|heading", re.IGNORECASE)
HEAD_MAX = 80
#: A plain line is a heading only if it is little else than the heading's words: they start within this many characters
HEAD_STARTS_BY = 12
#: A paragraph of the required part is read as one requirement when it is this long (and the part has no bullets)
PARA = (15, 300)
#: Tasks kept from an advert that is one text (NFJ lists its own)
TASKS_MAX = 12


@dataclass
class Requirements:
    groups: list[dict] = field(default_factory=list)
    #: Bullets that only list technologies (shown as chips instead)
    tech_bullets: int = 0
    #: The most years the required part asks for ("5+ years as a developer, 2 with Kafka" -> 5): fewer in the
    #: trade than that and one of its requirements cannot be met
    experience_years: int | None = None
    #: Skills (canonical) named in the required part or the tasks
    skills_in_text: list[str] = field(default_factory=list)
    #: Skills named in the welcome part alone
    nice_skills: list[str] = field(default_factory=list)
    #: The tasks' bullets, when the advert is one text
    tasks: list[str] = field(default_factory=list)
    #: Whether the advert's parts were told apart (a field of requirements always is)
    sectioned: bool = True


@dataclass
class _Line:
    text: str
    bullet: bool = False
    #: "" (no heading), "strong" (a heading tag) or "weak" (a line in bold, or one ending with a colon)
    head: str = ""


def _is_head(tag: Tag) -> bool:
    return tag.name in _HEAD_TAGS or (tag.name in ("p", "div") and bool(_HEAD_CLASS.search(" ".join(tag.get("class") or []))))


def _bold_start(tag: Tag) -> Tag | None:
    """The <strong> a paragraph opens with when that is a line of its own: all of the paragraph, or what stands before a <br>."""
    kids = [k for k in tag.children if not (isinstance(k, NavigableString) and not k.strip())]
    if not kids or not isinstance(kids[0], Tag) or kids[0].name not in ("strong", "b"):
        return None
    if not 2 <= len(kids[0].get_text(" ", strip=True)) <= HEAD_MAX + 10:
        return None
    rest = kids[1:]
    if rest and isinstance(rest[0], NavigableString) and rest[0].strip() == ":":
        rest = rest[1:]
    return kids[0] if not rest or (isinstance(rest[0], Tag) and rest[0].name == "br") else None


def _marked(html: str) -> str:
    """The HTML as text, with a mark at the start of every bullet, heading and paragraph that opens in bold."""
    soup = BeautifulSoup(html, "html.parser")
    for tag in soup.find_all(_is_head):
        text = tag.get_text(" ", strip=True)
        # An empty heading (editors leave them between paragraphs) marks nothing
        if text and tag.find_parent("li") is None:
            tag.string = f"{_HEAD} {text}"
    for tag in soup.find_all(["p", "div"]):
        bold = _bold_start(tag) if tag.find_parent("li") is None else None
        if bold is not None:
            bold.insert_before(f"{_BOLD} ")
    for li in soup.find_all("li"):
        li.insert(0, f"\n{_BULLET} ")
    return html_to_text(str(soup))


def _lines(html: str) -> list[_Line]:
    """The text's lines in order, each knowing whether the HTML made it a bullet or a heading. A 'Nice to have'
    glued to the previous bullet ('...communicationNice to have') is cut off into a heading of its own."""
    text = _marked(html or "")
    text = _NICE_INLINE.sub(lambda m: "\n" + m.group(1) + "\n", text)
    out: list[_Line] = []
    mark = ""
    for raw in text.splitlines():
        line = raw.strip()
        while line[:1] in _MARKS:
            mark, line = mark or line[0], line[1:].strip()
        if not line:
            # "<li><p>text</p></li>": the bullet's mark stands on a line of its own and belongs to the text under it
            mark = mark if mark == _BULLET else ""
            continue
        typed = _TEXT_BULLET.match(line)
        if mark == _BULLET or (typed and not mark):
            out.append(_Line(line[typed.end():] if typed else line, bullet=True))
        elif mark == _HEAD:
            out.append(_Line(line, head="strong"))
        elif mark == _BOLD or (line.endswith(":") and len(line) <= HEAD_MAX):
            out.append(_Line(line, head="weak"))
        else:
            out.append(_Line(line))
        mark = ""
    return out


def _head(heading: str, heads: tuple[str, ...] | None = None) -> tuple[str, int] | None:
    h = re.sub(r"[^\w\s'’/&+-]", " ", heading).strip()
    if not h or len(h) > HEAD_MAX:
        return None
    for section, pattern in _HEADS:
        m = pattern.search(h) if heads is None or section in heads else None
        if m:
            return section, m.start()
    return None


def section_of(heading: str, heads: tuple[str, ...] | None = None) -> str | None:
    """The section a heading opens, or None when it is not one we know."""
    found = _head(heading, heads)
    return found[0] if found else None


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


def years_asked(items: list[str]) -> int | None:
    """The most years of work the lines ask of the person."""
    best = None
    for item in items:
        if not _YEARS_OF_WORK.search(item) or _YEARS_NOT_OF_WORK.search(item):
            continue
        for y in all_years(item):
            if 1 <= y <= YEARS_MAX and (best is None or y > best):
                best = y
    return best


def _sections(lines: list[_Line], whole: bool) -> tuple[list[tuple[str, list[_Line]]], bool]:
    """The lines cut into (section, its lines), and whether any heading we know was met."""
    section = ABOUT if whole else MUST
    known = False
    runs: list[tuple[str, list[_Line]]] = [(section, [])]
    for i, ln in enumerate(lines):
        opens = None
        if not ln.bullet and len(ln.text) <= HEAD_MAX:
            found = _head(ln.text.rstrip(": "), None if whole else _FIELD_HEADS)
            named = found[0] if found else None
            # A plain short line is a heading only when it is nothing but one ("Wymagania", "What we offer") and
            # something follows; a sentence that merely has such a word in it, or "Experience: 5 years", is not
            plain_head = (
                found and not ln.head and found[1] <= HEAD_STARTS_BY and len(ln.text.split()) <= 5 and i + 1 < len(lines)
                and not ln.text.endswith((".", ",", ";")) and ":" not in ln.text.rstrip(": ")
            )
            if named and (ln.head or plain_head):
                opens = named
            elif ln.head == "strong" and whole:
                # A heading we do not know ("The human factor of IT"): whatever it opens, it is not the requirements
                opens = ABOUT
            elif ln.head:
                # "Backend:" in bold inside the requirements names a part of them: the section goes on
                continue
        if opens:
            known = known or opens in (MUST, NICE, TASKS)
            section = opens
            runs.append((section, []))
            continue
        runs[-1][1].append(ln)
    return [(sec, lns) for sec, lns in runs if lns], known


def _items(lns: list[_Line]) -> list[str]:
    """A section's requirements: its bullets, or its paragraphs when it has no bullets."""
    bullets = [ln.text for ln in lns if ln.bullet]
    raw = bullets or [ln.text for ln in lns if PARA[0] <= len(ln.text) <= PARA[1]]
    out: list[str] = []
    for text in raw:
        for piece in _explode(text):
            item = tidy_item(piece)
            if len(item) >= 4 and item not in out:
                out.append(item)
    return out


def parse_requirements(html: str | None, whole: bool = False) -> Requirements:
    """`whole`: the text is the whole advert (JustJoin, solid.jobs), not a field of requirements (NFJ)."""
    lines = _lines(html or "")
    runs, known = _sections(lines, whole)
    if whole and not known:
        # No heading says where the requirements stand: the technologies are looked for everywhere but among the benefits
        rest = "\n".join(ln.text for section, lns in runs if section != OFFER for ln in lns)
        return Requirements(skills_in_text=find_in_text(rest), sectioned=False)
    buckets: dict[str, list[str]] = {k: [] for k in KINDS}
    text: dict[str, list[str]] = {MUST: [], NICE: [], TASKS: []}
    tasks: list[str] = []
    asked: list[str] = []
    tech = 0
    for section, lns in runs:
        if section not in text:
            continue
        text[section] += [ln.text for ln in lns]
        if section == TASKS:
            tasks += [t for t in _items(lns) if t not in tasks and len(t) <= 400]
            continue
        for item in _items(lns):
            kind = classify(item, section == NICE)
            if kind == "tech":
                tech += 1
                continue
            if section == MUST:
                asked.append(item)
            if item not in buckets[kind]:
                buckets[kind].append(item)
    must = find_in_text("\n".join(text[MUST]))
    named = must + [x for x in find_in_text("\n".join(text[TASKS])) if x not in must]
    return Requirements(
        groups=[{"kind": k, "items": buckets[k]} for k in KINDS if buckets[k]],
        tech_bullets=tech,
        experience_years=years_asked(asked),
        skills_in_text=named,
        nice_skills=[x for x in find_in_text("\n".join(text[NICE])) if x not in named],
        tasks=tasks[:TASKS_MAX] if whole else [],
    )
