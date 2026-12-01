"""Reading a CV with rules, no AI: text -> sections -> positions with dates -> skills with years.

1. Text from the PDF or DOCX, cleaned: page numbers, "(continued)" and text a PDF holds twice
   (layered exports repeat whole pages) are dropped.
2. Sections by their headings (a PL/EN dictionary, compound ones like "Education & Certifications"
   too); a repeated heading continues its section. Skill groups ("Frontend: Vue, Nuxt...",
   "Databases PostgreSQL, MySQL") belong to the skills, wherever the PDF happens to place them.
3. Positions: a date range starts one; its title and company come from the "Role | Company" line,
   the location ("Remote", a city) is not the company.
4. Skills from the same dictionary the offers use (rpjob.taxonomy); in lists ("Stack: ...", skill
   groups) every item is looked up whole, so short names like Vue or Express count there. A skill
   named in a position gets its months (overlaps once); one only "integrated with" does not.
5. Level from the title words (header first) and the years; roles from the titles.
6. Languages (A1-C2, native, also with the level on the next line) and the city.

What is unsure (named with "a bit", not used for years) goes to "checks" for the user to decide.
Everything keeps its place in the text, so the app shows where each finding came from.
"""

import io
import re
import unicodedata
from dataclasses import dataclass, field
from datetime import date
from typing import Any

from rpjob.taxonomy import find_spans, group_of
from rpjob.taxonomy.roles import CITY_ALIASES
from rpjob.taxonomy.skills import _index, _norm

#: Bump when the rules change: a stored CV is read again with the new ones
ANALYSIS_VERSION = 8
MAX_CHARS = 120_000

# ---------- Text ----------

BULLET = re.compile(r"^\s*(?:[•●▪◦‣∙·*\-–—➢➤►▸▹✓✔☐○◆◇■□❖★☆→⁃➔➜]|\d{1,2}[.)])\s+")
PAGE_MARK = re.compile(
    r"^\s*(?:\d{1,2}\s*/\s*\d{1,2}|page\s+\d+(?:\s+of\s+\d+)?|strona\s+\d+(?:\s+z\s+\d+)?|-\s*\d+\s*-)\s*$", re.IGNORECASE
)
CONTINUED = re.compile(r"^\s*\(?\s*(?:continued|cont\.?|cd\.?|ciąg dalszy|kontynuacja)\s*\)?\s*$", re.IGNORECASE)
CONSENT = re.compile(r"wyra[zż]am zgod|przetwarzanie moich danych|i hereby (give )?consent|\brodo\b", re.IGNORECASE)


_PUA = re.compile(r"[\ue000-\uf8ff]")
_INVISIBLE = re.compile(r"[\u200b-\u200f\u2060\ufeff\u00ad]")
_W = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"
_MC = "{http://schemas.openxmlformats.org/markup-compatibility/2006}"


def normalize_text(text: str) -> str:
    """Unicode the rules can rely on: ligatures and odd spaces folded (NFKC: "ﬁ" -> "fi", a no-break space
    -> a space), invisible characters gone, an icon font's glyph (private use) a bullet at a line's start."""
    text = unicodedata.normalize("NFKC", text or "")
    text = _INVISIBLE.sub("", text)
    text = re.sub(r"(?m)^([ \t]*)[\ue000-\uf8ff]+[ \t]*", r"\1• ", text)
    return _PUA.sub(" ", text)


#: What a CV's file may hold: its text unpacked, the page headers read, its pages
MAX_DOCX_BODY = 20_000_000
MAX_DOCX_HEADER = 2_000_000
MAX_DOCX_HEADERS = 6
MAX_PDF_PAGES = 40


def _docx_text(data: bytes) -> str:
    """A DOCX's text in reading order: the page header first (many CVs keep the name there), then the
    body with its tables and text boxes. A table row's date cell is joined to the text beside it, a
    row of single short cells ("Angielski | B2") becomes one line; Word's fallback copy of a text box
    is skipped, so each box is read once."""
    import zipfile

    from defusedxml import ElementTree as ET  # an uploaded file: no entity expansion, no external entities

    z = zipfile.ZipFile(io.BytesIO(data))
    headers = sorted(n for n in z.namelist() if re.fullmatch(r"word/header\d*\.xml", n))[:MAX_DOCX_HEADERS]
    # A few kilobytes of zip can unpack to gigabytes: every part is measured before it is read
    if z.getinfo("word/document.xml").file_size > MAX_DOCX_BODY or any(z.getinfo(n).file_size > MAX_DOCX_HEADER for n in headers):
        raise ValueError("Za duży dokument")

    def own(p) -> str:
        out: list[str] = []

        def rec(e) -> None:
            for c in e:
                if c.tag in (_W + "txbxContent", _MC + "Fallback"):
                    continue
                if c.tag == _W + "t":
                    out.append(c.text or "")
                elif c.tag == _W + "tab":
                    out.append("   ")
                elif c.tag in (_W + "br", _W + "cr"):
                    out.append("\n")
                rec(c)

        rec(p)
        return "".join(out)

    def boxes(e):
        for c in e:
            if c.tag == _MC + "Fallback":
                continue
            if c.tag == _W + "txbxContent":
                yield c
            else:
                yield from boxes(c)

    def walk(e) -> list[str]:
        lines: list[str] = []
        for c in e:
            if c.tag == _MC + "Fallback":
                continue
            if c.tag == _W + "p":
                t = own(c)
                if t.strip():
                    lines.extend(t.split("\n"))
                for b in boxes(c):
                    lines.extend(walk(b))
            elif c.tag == _W + "tbl":
                for tr in c.findall(_W + "tr"):
                    cells = [x for x in ([y for y in walk(tc) if y.strip()] for tc in tr.findall(_W + "tc")) if x]
                    if not cells:
                        continue
                    if len(cells) > 1 and all(len(x) == 1 for x in cells) and sum(len(x[0]) for x in cells) < 140:
                        lines.append("   ".join(x[0] for x in cells))
                    elif len(cells) > 1 and len(cells[0]) == 1 and len(cells[0][0]) < 45 and find_range(cells[0][0]):
                        lines.append(cells[0][0] + "   " + cells[1][0])
                        lines.extend(cells[1][1:])
                        for x in cells[2:]:
                            lines.extend(x)
                    else:
                        for x in cells:
                            lines.extend(x)
            else:
                lines.extend(walk(c))
        return lines

    out: list[str] = []
    seen: set[str] = set()
    for name in headers:
        for t in walk(ET.fromstring(z.read(name))):
            if t.strip() and t.strip() not in seen:
                seen.add(t.strip())
                out.append(t)
    body = ET.fromstring(z.read("word/document.xml")).find(_W + "body")
    if body is not None:
        out.extend(walk(body))
    return "\n".join(out)


def split_columns(text: str) -> str:
    """A page in two columns, as pypdf's layout mode gives it (the gap between them kept as spaces):
    the left column's lines, then the right's, block by block. A line across the gap (a header over
    both) stays where it is. One column, or a column of dates only, comes back as it was."""
    lines = text.split("\n")
    body = [ln for ln in lines if ln.strip()]
    if len(body) < 8:
        return text
    width = max(len(ln) for ln in body)

    def clear(ln: str, x: int) -> bool:
        return len(ln.rstrip()) <= x - 1 or not ln[x - 1:x + 2].strip()

    best, best_x = (0, 0), None
    for x in range(max(8, int(width * 0.18)), int(width * 0.75)):
        ok = sum(1 for ln in body if clear(ln, x))
        both = sum(1 for ln in body if clear(ln, x) and ln[:x].strip() and ln[x:].strip())
        if ok >= 0.85 * len(body) and both >= max(4, 0.25 * len(body)) and (ok, both) > best:
            best, best_x = (ok, both), x
    if best_x is None:
        return text
    right = [ln[best_x:].strip() for ln in body if clear(ln, best_x) and ln[best_x:].strip()]
    if sum(len(t) for t in right) / max(1, len(right)) < 14:
        return text
    out: list[str] = []
    lefts: list[str] = []
    rights: list[str] = []
    for ln in lines:
        if not ln.strip():
            continue
        if clear(ln, best_x):
            if ln[:best_x].strip():
                lefts.append(ln[:best_x].strip())
            if ln[best_x:].strip():
                rights.append(ln[best_x:].strip())
        else:
            out += lefts + rights
            lefts, rights = [], []
            out.append(ln.strip())
    return "\n".join(out + lefts + rights)


def _pdf_texts(data: bytes) -> tuple[list[str], int]:
    from pypdf import PdfReader

    reader = PdfReader(io.BytesIO(data))
    if reader.is_encrypted:
        try:
            reader.decrypt("")
        except Exception:
            raise ValueError("PDF jest zabezpieczony hasłem") from None
    if len(reader.pages) > MAX_PDF_PAGES:
        # Reading takes time with every page, and no CV has this many
        raise ValueError(f"Ten plik ma ponad {MAX_PDF_PAGES} stron. To na pewno CV?")
    texts = ["\n".join(page.extract_text() or "" for page in reader.pages)]
    try:
        layout = [page.extract_text(extraction_mode="layout") or "" for page in reader.pages]
    except Exception:
        layout = []
    for t in ("\n".join(split_columns(p) for p in layout), "\n".join(layout)) if layout else ():
        if t.strip() and t not in texts:
            texts.append(t)
    return texts, len(reader.pages)


def extract_candidates(data: bytes, filename: str) -> tuple[list[str], int]:
    """Every way of reading the file's text (a PDF: plain, keeping its layout, column by column) and its
    page count. A ValueError says what cannot be read."""
    name = filename.lower()
    if data[:4] == b"\xd0\xcf\x11\xe0":
        raise ValueError("To stary format Worda (.doc). Zapisz CV jako PDF albo DOCX.")
    if name.endswith(".pdf") or data[:5] == b"%PDF-":
        texts, pages = _pdf_texts(data)
        return [normalize_text(t) for t in texts], pages
    if name.endswith(".docx") or data[:2] == b"PK":
        text = normalize_text(_docx_text(data))
        return [text], max(1, round(len(text) / 2800))
    raise ValueError("Obsługujemy PDF i DOCX")


def extract_text(data: bytes, filename: str) -> tuple[str, int]:
    """(text, pages): the first, plainest way of reading the file."""
    texts, pages = extract_candidates(data, filename)
    return texts[0], pages


def _unspace(part: str) -> str:
    """"D O Ś W I A D C Z E N I E" -> "DOŚWIADCZENIE" (letter-spaced headings in designed CVs)."""
    return part.replace(" ", "") if re.fullmatch(r"(?:\w ){3,}\w", part) else part


def clean_lines(text: str) -> list[tuple[str, bool]]:
    """Lines of the text, tidied: (line, is_bullet). Empty lines, page numbers and "(continued)" dropped;
    three spaces or more kept (as three) where they part columns ("Developer   2019 – 2021"); a word or a
    date range the line broke is joined back."""
    out: list[tuple[str, bool]] = []
    for raw in normalize_text(text).replace("\r", "\n").split("\n"):
        line = raw.replace("\t", "   ")
        bullet = bool(BULLET.match(line))
        line = BULLET.sub("", line) if bullet else line
        parts = [_unspace(re.sub(r"\s+", " ", p).strip()) for p in re.split(r" {3,}", line.strip())]
        line = "   ".join(p for p in parts if p)
        if not line or PAGE_MARK.match(line) or CONTINUED.match(line):
            continue
        if out and not bullet:
            prev, pb = out[-1]
            if re.search(r"[a-ząćęłńóśźż]-$", prev) and re.match(r"[a-ząćęłńóśźż]", line):  # "develop-" / "ment"
                out[-1] = (prev[:-1] + line, pb)
                continue
            if re.search(r"\d{4}\s*[-–—]$", prev) and re.match(rf"(?:{_D}|{_NOW})(?![\w])", fold(line)):  # "03.2019 –" / "obecnie"
                out[-1] = (prev + " " + line, pb)
                continue
        out.append((line, bullet))
    return out


def drop_repeats(lines: list[tuple[str, bool]], run: int = 5) -> tuple[list[tuple[str, bool]], int]:
    """Lines without the runs (run+ lines in a row) seen before: some PDF exports hold a page's
    text two or three times. Returns (lines, how many dropped)."""
    texts = [t for t, _ in lines]
    first: dict[tuple[str, ...], int] = {}
    dup = [False] * len(lines)
    for i in range(len(texts) - run + 1):
        key = tuple(texts[i:i + run])
        seen = first.get(key)
        if seen is not None and seen + run <= i:
            for k in range(i, i + run):
                dup[k] = True
        else:
            first.setdefault(key, i)
    kept = [ln for ln, d in zip(lines, dup, strict=True) if not d]
    return kept, len(lines) - len(kept)


def fold(s: str) -> str:
    """Lower case without Polish letters' diacritics, for matching. Keeps the length (so positions
    found in the folded text hold in the original)."""
    s = s.lower().replace("ł", "l")
    return "".join(c for c in unicodedata.normalize("NFD", s) if unicodedata.category(c) != "Mn")


# ---------- Sections ----------

HEADINGS: dict[str, tuple[str, ...]] = {
    "experience": ("doswiadczenie", "doswiadczenie zawodowe", "historia zatrudnienia", "przebieg kariery", "przebieg pracy",
                   "przebieg pracy zawodowej", "przebieg kariery zawodowej", "kariera zawodowa", "kariera", "historia pracy",
                   "zatrudnienie", "doswiadczenie komercyjne", "doswiadczenie w it", "praca zawodowa",
                   "experience", "work experience", "professional experience", "employment", "employment history", "career",
                   "work history", "career history", "relevant experience", "professional background", "commercial experience",
                   "experience summary", "professional history"),
    "skills": ("umiejetnosci", "umiejetnosci techniczne", "kompetencje", "kompetencje techniczne", "technologie", "stack",
               "tech stack", "stack technologiczny", "skills", "technical skills", "technologies", "tools", "narzedzia",
               "key skills", "core skills", "hard skills", "skills summary", "technical stack", "top skills",
               "najwazniejsze umiejetnosci", "umiejetnosci twarde", "znajomosc technologii", "technologie i narzedzia",
               "it skills", "competencies", "technical competencies", "expertise", "areas of expertise", "technical expertise",
               "umiejetnosci i kompetencje", "kompetencje i umiejetnosci"),
    "languages": ("jezyki", "jezyki obce", "znajomosc jezykow", "znajomosc jezykow obcych", "languages", "language skills",
                  "language", "jezyk"),
    "education": ("edukacja", "wyksztalcenie", "education", "studia", "szkolenia i edukacja", "academic background",
                  "qualifications"),
    "projects": ("projekty", "projects", "wybrane projekty", "personal projects", "side projects", "projekty wlasne",
                 "projekty prywatne", "open source", "portfolio", "projekty komercyjne"),
    "certs": ("certyfikaty", "kursy", "szkolenia", "certifications", "courses", "certificates", "trainings", "training",
              "licenses", "licenses certifications", "licencje i certyfikaty", "certyfikaty i kursy"),
    "summary": ("podsumowanie", "o mnie", "profil", "profil zawodowy", "summary", "about me", "profile", "about",
                "professional summary", "career summary", "objective", "cel zawodowy", "podsumowanie zawodowe"),
    "strengths": ("key strengths", "strengths", "mocne strony", "highlights", "key achievements", "achievements",
                  "osiagniecia", "kluczowe kompetencje", "key competencies", "honors awards", "awards", "nagrody"),
    "interests": ("zainteresowania", "hobby", "interests", "hobbies"),
    "contact": ("kontakt", "dane kontaktowe", "contact", "contact information", "contact info", "dane osobowe",
                "personal information", "personal details", "informacje osobiste"),
}
SECTION_NAME = {"experience": "Doświadczenie", "skills": "Umiejętności", "languages": "Języki", "education": "Edukacja",
                "projects": "Projekty", "certs": "Certyfikaty", "summary": "O mnie", "strengths": "Mocne strony",
                "interests": "Zainteresowania", "contact": "Kontakt"}
#: What the descriptions say besides technologies: ways of working (matched in folded text, so
#: Polish without diacritics). Shown with where they come from; not used for matching offers.
COMPETENCES: tuple[tuple[str, str, re.Pattern[str]], ...] = tuple((k, n, re.compile(p)) for k, n, p in (
    ("lead", "Prowadzenie zespołu",
     r"\b(led|leader\w*|leadership|team lead|tech lead|frontend lead|lead developer"
     r"|kierowa\w*|lider\w*|prowadzi\w* zesp\w*|prowadzenie zesp\w*)\b"),
    ("architecture", "Architektura aplikacji", r"\barchitecture\b|\barchitektur\w*"),
    ("ui-library", "Biblioteki komponentów",
     r"component librar\w*|ui librar\w*|design system\w*|component package\w*"
     r"|bibliotek\w* komponent\w*|reusable (ui|components?)\b"),
    ("packages", "Własne pakiety npm", r"\bnpm packages?\b|pakiet\w* npm"),
    ("mentoring", "Mentoring i szkolenia", r"\bmentor\w*|\bsessions? introducing|\bworkshops?\b|warsztat\w*|szkoleni\w*|\bonboarding\w*"),
    ("review", "Code review", r"code review\w*|przeglad\w* kodu"),
    ("design", "Współpraca z designerami", r"\bdesigners?\b|figma designs?|projektant\w*|\bux\b"),
    ("product", "Produkty od zera", r"from scratch|\bod zera\b|independent product|end-to-end products?|wlasn\w* produkt\w*"),
    ("international", "Zespoły zagraniczne",
     r"(spanish|german|international|distributed|foreign|zagraniczn\w*|miedzynarodow\w*) (team|zesp)\w*"),
    ("i18n", "Wielojęzyczność (i18n)", r"\bi18n\b|internationali[sz]ation|wielojezyczn\w*"),
    ("agile", "Scrum / Agile", r"\bscrum\b|\bagile\b|\bkanban\b"),
    ("recruiting", "Rekrutacje techniczne", r"rekrutac\w* techniczn\w*|technical interviews?|interviewing candidates"),
))
#: What kind of systems the person built: the business domain
DOMAINS: tuple[tuple[str, str, re.Pattern[str]], ...] = tuple((k, n, re.compile(p)) for k, n, p in (
    ("crm", "CRM", r"\bcrm\b"),
    ("cms", "CMS", r"\bcms\b|headless cms|contentful"),
    ("gis", "Mapy i GIS", r"geospatial|geoprzestrzen\w*|\bgis\b|mapping parcels|\bmaps?\b|\bmap[ay]\b"),
    ("procurement", "Zamówienia publiczne", r"procurement|przetarg\w*|zamowie\w* publiczn\w*"),
    ("ecommerce", "E-commerce", r"e-?commerce|online shop|sklep\w* internetow\w*"),
    ("fintech", "Finanse i płatności", r"fintech|payments?\b|platnosc\w*|banking|bankow\w*|transaction processing"),
    ("insurance", "Ubezpieczenia", r"insurance|ubezpiecze\w*"),
    ("health", "Zdrowie i dieta", r"meal-planning|dietary|\bdiet\w*|health ?care|medyczn\w*|zdrowi\w*"),
    ("callcenter", "Obsługa klienta", r"call-center|call center|customer support|customer base|helpdesk|obslug\w* klient\w*"),
    ("realestate", "Nieruchomości", r"real estate|property research|building-plot|nieruchomosc\w*|dzialk\w* budowlan\w*"),
    ("saas", "SaaS / platformy B2B", r"\bsaas\b|\bb2b\b|platform\w* (for|dla) (business|firm)"),
))

#: Sections whose skills are "listed": no dates, but the person says they know them
LISTING = ("skills", "summary", "strengths", "projects", "certs")
_HEAD_INDEX = {h: key for key, hs in HEADINGS.items() for h in hs}


def heading_of(line: str) -> str | None:
    if len(line) > 48:
        return None
    key = re.sub(r"[^a-z& ]", " ", fold(line))
    key = re.sub(r"\s+", " ", key).strip()
    if key in _HEAD_INDEX:
        return _HEAD_INDEX[key]
    # "Education & Certifications", "Edukacja i kursy": the first part names it
    parts = [p.strip() for p in re.split(r"\s*(?:&|\band\b|\bi\b|\boraz\b)\s*", key) if p.strip()]
    if len(parts) > 1 and all(p in _HEAD_INDEX for p in parts):
        return _HEAD_INDEX[parts[0]]
    return None


#: Labels of skill groups in a skills section ("Frontend", "Cloud / DevOps", "Bazy danych: ...")
GROUP_LABELS = sorted({
    "frontend", "front-end", "backend", "back-end", "fullstack", "databases", "database", "bazy danych", "baza danych",
    "cloud", "devops", "cloud / devops", "cloud & devops", "cloud/devops", "infrastructure", "infrastruktura",
    "testing", "testy", "testowanie", "qa", "workflow", "tools", "narzedzia", "mobile", "frameworks", "libraries",
    "biblioteki", "programming languages", "jezyki programowania", "programming", "other", "inne", "data", "ai / ml",
    "ml", "security", "bezpieczenstwo", "networking", "sieci", "systems", "systemy", "os", "platforms", "methodologies",
    "metodyki", "design", "ci / cd", "ci/cd", "monitoring", "messaging", "api", "styling", "state management",
}, key=len, reverse=True)
_GROUP_RE = re.compile(r"^(" + "|".join(re.escape(g) for g in GROUP_LABELS) + r")\s*(?::|\s|$)")


# ---------- Dates ----------

MONTHS = {
    1: ("sty", "styczen", "stycznia", "jan", "january"), 2: ("lut", "luty", "lutego", "feb", "february"),
    3: ("mar", "marzec", "marca", "march"), 4: ("kwi", "kwiecien", "kwietnia", "apr", "april"),
    5: ("maj", "maja", "may"), 6: ("cze", "czerwiec", "czerwca", "jun", "june"),
    7: ("lip", "lipiec", "lipca", "jul", "july"), 8: ("sie", "sierpien", "sierpnia", "aug", "august"),
    9: ("wrz", "wrzesien", "wrzesnia", "sep", "sept", "september"), 10: ("paz", "pazdziernik", "pazdziernika", "oct", "october"),
    11: ("lis", "listopad", "listopada", "nov", "november"), 12: ("gru", "grudzien", "grudnia", "dec", "december"),
}
_MONTH_WORD = {w: m for m, ws in MONTHS.items() for w in ws}
_MW = "|".join(sorted(_MONTH_WORD, key=len, reverse=True))
_ROMAN = {"i": 1, "ii": 2, "iii": 3, "iv": 4, "v": 5, "vi": 6, "vii": 7, "viii": 8, "ix": 9, "x": 10, "xi": 11, "xii": 12}
_RM = "|".join(sorted(_ROMAN, key=len, reverse=True))
_DD = r"(?:0?[1-9]|[12]\d|3[01])"
_MM = r"(?:0?[1-9]|1[0-2])"
_YY = r"(?:19|20)\d\d"
#: One date, in the folded text: 01.03.2019, 2019-03-01, 1 marca 2019, 03.2019, 2019/03, mar 2019, sep '19, III 2019, 2019
_D = (rf"(?:{_DD}[./-]{_MM}[./-]{_YY}|{_YY}[./-]{_MM}[./-]{_DD}(?!\d)|{_DD}\.?\s+(?:{_MW})\.?,?\s+{_YY}|{_MM}[./-]{_YY}"
      rf"|{_YY}[./-]{_MM}(?![./-]?\d)|(?:{_MW})\.?,?\s*(?:{_YY}|['’]\d\d)|(?:{_RM})(?:\.\s*|\s+|/|-){_YY}|{_YY})")
_R = r"(?:\s*r\.?(?![a-z]))?"  # "2019 r."
_NOW = (r"(?:do chwili obecnej|chwili obecnej|do dzis(?:iaj)?|do teraz|obecnie|teraz|nadal|dzis(?:iaj)?|aktualnie|w trakcie|trwa"
        r"|the present|present|now|current(?:ly)?|today|ongoing|to date|till now)")
_SEP = r"\s*(?:[-–—−‒~→>]+|\bto\b|\bdo\b|\buntil\b|\btill\b)\s*"
RANGE = re.compile(rf"(?<![\w/.])({_D}){_R}{_SEP}({_D}|{_NOW}){_R}(?![\w/])", re.IGNORECASE)
#: "od 2019", "since March 2020": started, not ended
OPEN = re.compile(rf"(?<![\w/.])(?:od|since|from)\s+({_D}){_R}(?![\w/])", re.IGNORECASE)


class _Hit:
    """A date range found in a line: where (on the folded text, same length as the line) and its two ends."""

    __slots__ = ("a", "b", "g1", "g2")

    def __init__(self, a: int, b: int, g1: str, g2: str | None) -> None:
        self.a, self.b, self.g1, self.g2 = a, b, g1, g2

    def start(self) -> int:
        return self.a

    def end(self) -> int:
        return self.b

    def group(self, k: int) -> str | None:
        return self.g1 if k == 1 else self.g2


def find_ranges(text: str) -> list[_Hit]:
    """Every date range in a line, an open one ("od 2019") where no full one covers it."""
    t = fold(text)
    hits = [_Hit(m.start(), m.end(), m.group(1), m.group(2)) for m in RANGE.finditer(t)]
    for m in OPEN.finditer(t):
        if not any(h.a < m.end() and m.start() < h.b for h in hits):
            hits.append(_Hit(m.start(), m.end(), m.group(1), None))
    return sorted(hits, key=lambda h: h.a)


def find_range(text: str) -> _Hit | None:
    """The first date range in a line, matched on the folded text (Polish months without diacritics)."""
    hits = find_ranges(text)
    return hits[0] if hits else None


def _one(token: str, end: bool) -> tuple[int, int] | None:
    """One end of a range -> (year, month); None for "now"."""
    t = re.sub(r"\s*r\.?$", "", fold(token).strip(". "))
    if not t or re.fullmatch(_NOW, t):
        return None
    m = re.fullmatch(r"(\d{1,2})[./-](\d{1,2})[./-](\d{4})", t)
    if m:
        return int(m.group(3)), int(m.group(2))
    m = re.fullmatch(r"(\d{4})[./-](\d{1,2})[./-](\d{1,2})", t)
    if m:
        return int(m.group(1)), int(m.group(2))
    m = re.fullmatch(r"\d{1,2}\.?\s+([a-z]+)\.?,?\s+(\d{4})", t)
    if m and m.group(1) in _MONTH_WORD:
        return int(m.group(2)), _MONTH_WORD[m.group(1)]
    m = re.fullmatch(r"(\d{1,2})[./-](\d{4})", t)
    if m:
        return int(m.group(2)), int(m.group(1))
    m = re.fullmatch(r"(\d{4})[./-](\d{1,2})", t)
    if m:
        return int(m.group(1)), int(m.group(2))
    m = re.fullmatch(r"([a-z]+)\.?,?\s*(\d{4}|['’]\d\d)", t)
    if m and m.group(1) in _MONTH_WORD:
        y = m.group(2)
        year = int(y) if len(y) == 4 else (2000 if int(y[1:]) < 50 else 1900) + int(y[1:])
        return year, _MONTH_WORD[m.group(1)]
    m = re.fullmatch(rf"({_RM})(?:\.\s*|\s+|/|-)(\d{{4}})", t)
    if m:
        return int(m.group(2)), _ROMAN[m.group(1)]
    if re.fullmatch(r"\d{4}", t):
        return int(t), 12 if end else 1
    return None


#: LinkedIn's "(4 years 11 months)", "· 2 lata": a duration, not a company
_DUR = r"(?:years?|yrs?|lata|lat|rok|roku|months?|mos?|miesi\w*|mies\.?)"
_DUR_TEXT = rf"(?:less than a year|mniej ni[zż] rok|\d+\s*{_DUR}(?:\s+\d+\s*{_DUR})?)"
DURATION_ONLY = re.compile(rf"^\(?\s*{_DUR_TEXT}\s*\)?$", re.IGNORECASE)
_DURATION = re.compile(rf"\(\s*{_DUR_TEXT}\s*\)|·\s*{_DUR_TEXT}", re.IGNORECASE)


def months_between(a: tuple[int, int], b: tuple[int, int]) -> int:
    return max(0, (b[0] - a[0]) * 12 + (b[1] - a[1]) + 1)


def union_months(spans: list[tuple[tuple[int, int], tuple[int, int]]]) -> int:
    """Months covered by the spans, overlaps once."""
    marks = sorted((s[0] * 12 + s[1], e[0] * 12 + e[1]) for s, e in spans)
    total, cur_s, cur_e = 0, None, None
    for s, e in marks:
        if cur_e is None or s > cur_e + 1:
            if cur_e is not None:
                total += cur_e - cur_s + 1
            cur_s, cur_e = s, e
        else:
            cur_e = max(cur_e, e)
    if cur_e is not None:
        total += cur_e - cur_s + 1
    return total


# ---------- Words ----------

ROLE_WORDS = re.compile(r"developer|engineer|programist|inżynier|inzynier|architect|architekt|\blead\b|leader|manager|kierownik|"
                        r"tester|analyst|analityk|intern|stażyst|stazyst|specjalist|specialist|consultant|konsultant|administrator|"
                        r"devops|designer|projektant|scientist|head of|\bcto\b|owner|scrum master|\bqa\b|\bsre\b|frontend|"
                        r"backend|fullstack|full-stack|full stack|technician|technik|support|helpdesk", re.IGNORECASE)
LEVEL_WORDS = [("Lead", re.compile(r"\b(lead|leader|head|principal|staff|kierownik|team leader|architect|architekt)\b", re.I)),
               ("Senior", re.compile(r"\b(senior|starszy|sr\.?)\b", re.I)),
               ("Mid", re.compile(r"\b(mid|regular)\b", re.I)),
               ("Junior", re.compile(r"\b(junior|m[lł]odszy|intern|sta[zż]ysta|trainee|praktykant)\b", re.I))]
ROLE_MAP = [("Fullstack", r"full[\s-]?stack"), ("Frontend", r"front[\s-]?end|ui developer"), ("Backend", r"back[\s-]?end"),
            ("Mobile", r"mobile|android|\bios\b"), ("DevOps", r"devops|\bsre\b|platform engineer|cloud engineer"),
            ("Data", r"\bdata\b|machine learning|\bml\b|\bbi\b"), ("QA", r"\bqa\b|tester|test automation"),
            ("Security", r"security|bezpiecze"), ("Embedded", r"embedded"), ("Architekt", r"architect|architekt"),
            ("PM", r"project manager|product owner|product manager|scrum master"), ("Analityk", r"analyst|analityk"),
            ("UX", r"\bux\b|\bui designer|product designer")]
HEDGE = re.compile(r"\b(trochę|troche|podstaw\w*|basic\w*|familiar|some|elementarn\w*)\b", re.IGNORECASE)
#: Named in a position only as what it talks to: "integrated with a PHP / Laravel backend"
WEAK = re.compile(r"\b(integrat\w* (?:with|into)|interfac\w* with|zintegrowan\w* z|integracj\w* z|"
                  r"wsp[oó][lł]prac\w* z|in collaboration with|alongside|connected to|po[lł][aą]czon\w* z)\b", re.IGNORECASE)
LOCATION = re.compile(r"\b(remote|zdalnie|zdalna|hybrid|hybrydowo|hybrydowa|on-?site|onsite|stacjonarnie|w biurze|office)\b", re.IGNORECASE)
STRONG_SEP = re.compile(r"\s+(?:\||·|•|—|–|@)\s+|\s{3,}")
WEAK_SEP = re.compile(r"\s+(?:-|at|w)\s+|,\s+")
STACK_PREFIX = re.compile(r"^\s*(?:stack|tech(?:nolog\w*)?|tools|narz[eę]dzia|stos\w*|technologies used|used)\s*:\s*", re.IGNORECASE)

LANGS = {"en": ("angielski", "english", "angielskiego"), "de": ("niemiecki", "german", "niemieckiego", "deutsch"),
         "fr": ("francuski", "french"), "es": ("hiszpański", "hiszpanski", "spanish"), "it": ("włoski", "wloski", "italian"),
         "ru": ("rosyjski", "russian"), "uk": ("ukraiński", "ukrainski", "ukrainian"), "pl": ("polski", "polish"),
         "cs": ("czeski", "czech"), "nl": ("niderlandzki", "holenderski", "dutch"), "pt": ("portugalski", "portuguese"),
         "sv": ("szwedzki", "swedish"), "no": ("norweski", "norwegian"), "zh": ("chiński", "chinski", "chinese"),
         "ja": ("japoński", "japonski", "japanese")}
LANG_NAME = {"en": "angielski", "de": "niemiecki", "fr": "francuski", "es": "hiszpański", "it": "włoski", "ru": "rosyjski",
             "uk": "ukraiński", "pl": "polski", "cs": "czeski", "nl": "niderlandzki", "pt": "portugalski", "sv": "szwedzki",
             "no": "norweski", "zh": "chiński", "ja": "japoński"}
_LANG_WORD = {w: code for code, ws in LANGS.items() for w in ws}
LEVEL_RE = (r"(?:[ABC][12]\b|native or bilingual(?: proficiency)?|full professional(?: proficiency)?|professional working(?: proficiency)?"
            r"|limited working(?: proficiency)?|elementary(?: proficiency)?|j[eę]zyk ojczysty lub dwuj[eę]zyczno[sś][cć]"
            r"|pe[lł]na bieg[lł]o[sś][cć] zawodowa|ograniczona bieg[lł]o[sś][cć] zawodowa|bieg[lł]o[sś][cć] zawodowa"
            r"|znajomo[sś][cć] podstawowa|podstawowa znajomo[sś][cć]|ojczysty|natywny|native(?: speaker)?|mother tongue"
            r"|bieg[lł]y|fluent|proficient|zaawansowany|advanced|[sś]rednio\s?zaawansowany|upper[- ]intermediate|intermediate"
            r"|komunikatywny|podstawowy|basic|elementary|beginner)")
LANG_RE = re.compile(rf"\b({'|'.join(sorted(map(re.escape, _LANG_WORD), key=len, reverse=True))})\b[\s:–—\-,(]*"
                     rf"(?:(?:na\s+)?poziom(?:ie)?|level)?[\s:–—\-,(]*({LEVEL_RE})?", re.IGNORECASE)
LEVEL_ONLY = re.compile(rf"^\(?\s*{LEVEL_RE}\s*\)?(?:\s*[(–—-]\s*{LEVEL_RE}\s*\)?)?$", re.IGNORECASE)
LEVEL_NORM = [(r"[ABC][12]", None),
              (r"native or bilingual(?: proficiency)?|j[eę]zyk ojczysty lub dwuj[eę]zyczno[sś][cć]|ojczysty|natywny|native(?: speaker)?"
               r"|mother tongue", "ojczysty"),
              (r"full professional(?: proficiency)?|pe[lł]na bieg[lł]o[sś][cć] zawodowa|bieg[lł]y|fluent|proficient|zaawansowany|advanced",
               "C1"),
              (r"professional working(?: proficiency)?|bieg[lł]o[sś][cć] zawodowa|[sś]rednio\s?zaawansowany|upper[- ]intermediate", "B2"),
              (r"limited working(?: proficiency)?|ograniczona bieg[lł]o[sś][cć] zawodowa|intermediate|komunikatywny", "B1"),
              (r"elementary(?: proficiency)?|znajomo[sś][cć] podstawowa|podstawowa znajomo[sś][cć]|podstawowy|basic|beginner", "A2")]
CITIES = sorted({*CITY_ALIASES.values(), "Katowice", "Gdynia", "Szczecin", "Lublin", "Bydgoszcz", "Kielce", "Opole",
                 "Olsztyn", "Częstochowa", "Radom", "Sopot", "Rzeszów", "Toruń", "Białystok", "Gliwice", "Zabrze", "Tychy",
                 "Bielsko-Biała", "Zielona Góra", "Płock", "Elbląg", "Tarnów", "Koszalin", "Legnica", "Kalisz", "Nowy Sącz",
                 "Niepołomice", "Wieliczka"}, key=len, reverse=True)
CITY_RE = re.compile(r"(?<![\w-])(" + "|".join(re.escape(c) for c in CITIES) + r"|" +
                     "|".join(re.escape(a.title()) for a in CITY_ALIASES if a.isascii()) + r")(?![\w-])")
STATED_YEARS = re.compile(r"(?:nearly|almost|over|ponad|prawie|blisko|około|ok\.)?\s*(\d{1,2})\+?\s*(?:-\s*letni\w*|years?|lat|lata)\b",
                          re.IGNORECASE)


def plural(n: int, forms: tuple[str, str, str]) -> str:
    a, b = abs(n) % 100, abs(n) % 10
    if n == 1:
        return forms[0]
    if 2 <= b <= 4 and not 12 <= a <= 14:
        return forms[1]
    return forms[2]


def years_text(y: int) -> str:
    return f"{y} {plural(y, ('rok', 'lata', 'lat'))}"


# ---------- Skills in a line ----------

def _exact(token: str) -> str | None:
    """A list item -> its canonical skill, matched whole (aliases too short for free text count here)."""
    n = _norm(token)
    if not n:
        return None
    idx = _index()
    if n in idx:
        return idx[n]
    stripped = re.sub(r"\s*\d+(?:[./]\d+)*\+?$", "", n)  # "Vue 2.6", "Nuxt 2/3", "Java 21"
    return idx.get(stripped)


def is_list_line(line: str) -> bool:
    """A list of items, not a sentence: "Stack: Vue 3, Vite", "Node.js, NestJS, Express,"."""
    if STACK_PREFIX.match(line):
        return True
    seps = len(re.findall(r",|;|·|\|", line))
    words = len(line.split())
    return seps >= 2 and words <= seps * 3 + 4 and not line.rstrip().endswith(".")


def is_skill_items(line: str) -> bool:
    """Only names of skills, one or more ("Storybook", "PHP, Laravel"): a skill group's next line."""
    items = [i.strip(" .") for i in re.split(r",|;|·|\|", line) if i.strip(" .")]
    if not items or len(items) > 14 or len(line) > 120:
        return False
    hits = sum(1 for i in items if _exact(i) or _exact(re.sub(r"\s*\([^)]*\)", "", i)))
    return hits == len(items) or (len(items) >= 3 and hits >= 0.7 * len(items))


#: Using one means using the other: Nuxt is Vue, NestJS runs on Node.js, Laravel is PHP...
IMPLIES: dict[str, tuple[str, ...]] = {
    "Nuxt": ("Vue.js", "JavaScript"), "Pinia": ("Vue.js",), "Vuex": ("Vue.js",), "Vuetify": ("Vue.js",), "Quasar": ("Vue.js",),
    "Vue.js": ("JavaScript", "HTML", "CSS"), "React": ("JavaScript", "HTML", "CSS"), "Angular": ("JavaScript", "HTML", "CSS"),
    "Svelte": ("JavaScript", "HTML", "CSS"),
    "Next.js": ("React", "JavaScript"), "React Native": ("React", "JavaScript"), "Redux": ("React",),
    "NestJS": ("Node.js",), "Express.js": ("Node.js",), "Laravel": ("PHP",), "Symfony": ("PHP",),
    "Spring": ("Java",), "ABAP": ("SAP",), "Django": ("Python",), "FastAPI": ("Python",), "Flask": ("Python",), ".NET": ("C#",),
}


#: Names that are also plain words ("go", "rust", "node"): counted in running text only written as names
#: ("Go", "S3") in a line that names another technology too
_AMBIGUOUS = {"Go": "Go", "Golang": "Go", "Rust": "Rust", "Swift": "Swift", "Ruby": "Ruby", "Dart": "Dart", "Spark": "Apache Spark",
              "Rails": "Ruby on Rails", "Helm": "Helm", "Electron": "Electron", "Express": "Express.js", "Node": "Node.js",
              "Mongo": "MongoDB", "Bash": "Linux", "Unix": "Linux", "Lambda": "AWS", "S3": "AWS", "SQS": "AWS", "ECS": "AWS"}
_AMBIGUOUS_RE = re.compile(r"(?<![\w.+#/-])(" + "|".join(sorted(_AMBIGUOUS, key=len, reverse=True)) + r")(?![\w+#])")


def skill_spans(line: str) -> list[tuple[int, int, str]]:
    """Where skills are named in a line: the dictionary's free-text matches, and in a list every
    item looked up whole. No overlaps, in order."""
    found = list(find_spans(line))
    if found:
        for m in _AMBIGUOUS_RE.finditer(line):
            if not any(a < m.end() and m.start() < b for a, b, _ in found):
                found.append((m.start(), m.end(), _AMBIGUOUS[m.group(1)]))
    if is_list_line(line):
        lead = STACK_PREFIX.match(line) or _GROUP_RE.match(fold(line))
        start = lead.end() if lead else 0
        for m in re.finditer(r"[^,;·|•]+", line[start:]):
            raw = m.group(0)
            a = start + m.start() + (len(raw) - len(raw.lstrip()))
            text = raw.strip().rstrip(" .")
            if not text:
                continue
            canon = _exact(text) or _exact(re.sub(r"\s*\([^)]*\)", "", text))
            if canon and not any(x < a + len(text) and a < y for x, y, _ in found):
                found.append((a, a + len(text), canon))
    return sorted(found)


# ---------- The analysis ----------

@dataclass
class Line:
    text: str
    bullet: bool = False
    marks: list[tuple[int, int, str]] = field(default_factory=list)
    #: A skill group's label ("Frontend", "Cloud / DevOps"): shown as a small heading
    label: bool = False

    def out(self) -> dict[str, Any]:
        return {"text": self.text, "bullet": self.bullet, "label": self.label, "marks": [list(m) for m in sorted(self.marks)]}


@dataclass
class Entry:
    role: str
    company: str
    location: str
    dates: str
    start: tuple[int, int]
    end: tuple[int, int]
    current: bool
    lines: list[Line] = field(default_factory=list)
    skills: list[str] = field(default_factory=list)
    weak: list[str] = field(default_factory=list)

    @property
    def months(self) -> int:
        return months_between(self.start, self.end)


@dataclass
class Section:
    key: str
    title: str
    lines: list[Line] = field(default_factory=list)
    entries: list[Entry] = field(default_factory=list)


def _tidy(part: str) -> str:
    return part.strip(" ,|·•—–-[]").strip()


COUNTRY = re.compile(r"(?:polska|poland|niemcy|germany|deutschland|wielka brytania|united kingdom|uk|usa|united states|holandia"
                     r"|netherlands|irlandia|ireland|czechy|czech republic|ukraina|ukraine|hiszpania|spain|francja|france|szwecja"
                     r"|sweden|norwegia|norway|dania|denmark|szwajcaria|switzerland|austria|portugalia|portugal|wlochy|italy"
                     r"|europe|europa|emea|worldwide)")
REGION = re.compile(
    r"(?:woj(?:ewodztwo|\.)?\s+)?[a-z-]+(?:skie|ckie|dzkie)|.*\b(?:area|district|region|metropolitan|county|voivodeship)\b.*"
)


def _is_place(part: str) -> bool:
    p = part.strip("() ")
    f = fold(p)
    return bool(LOCATION.fullmatch(p) or CITY_RE.fullmatch(p) or COUNTRY.fullmatch(f) or (len(p.split()) <= 3 and REGION.fullmatch(f))
                or re.fullmatch(r"(?:remote|zdalnie|hybrid|hybrydowo)\s*[/,(]\s*[\w ]+\)?", p, re.I))


_NAME_WORD = re.compile(r"[A-ZĄĆĘŁŃÓŚŹŻ][a-ząćęłńóśźżäöüé'’-]+|[A-ZĄĆĘŁŃÓŚŹŻ'’-]{2,}|[A-ZĄĆĘŁŃÓŚŹŻ]\.")


def _name_like(t: str) -> bool:
    """A person's name: two to four capitalised words, nothing that is a role, a skill, a place or a heading."""
    words = t.split()
    return (2 <= len(words) <= 4 and len(t) <= 40 and all(_NAME_WORD.fullmatch(w) for w in words)
            and not ROLE_WORDS.search(t) and not heading_of(t) and not skill_spans(t) and not CITY_RE.search(t)
            and not LANG_RE.search(t) and not any(_is_place(w) for w in words))


def _sentence(t: str) -> bool:
    """Running text, not a title: ends like a sentence ("...hardware.", not "S.A.") or is long."""
    t = t.rstrip()
    # "...programowanie w ABAP." ends a sentence; "Orange Polska S.A.", "Acme Inc." do not
    return bool(re.search(r"[a-ząćęłńóśźż]{3,}[.!?;]$", t)) or (len(t.split()) >= 4 and bool(re.search(r"\w{3,}[.!?;]$", t))) \
        or len(t.split()) > 13


def _headish(ln: Line) -> bool:
    """A line that can be part of a position's header: role, company, place."""
    return not ln.bullet and len(ln.text) < 110 and not _sentence(ln.text) and not STACK_PREFIX.match(ln.text) and not find_range(ln.text)


def _role_near(lines: list[Line], k: int) -> bool:
    return any(ROLE_WORDS.search(lines[j].text) for j in (k - 1, k, k + 1) if 0 <= j < len(lines) and not lines[j].bullet)


SCHOOL = re.compile(r"\b(uniwersytet\w*|university|politechnik\w*|polytechnic|szko[lł]\w*|school|liceum|technikum|college|akademi\w*"
                    r"|academy|wydzia[lł]\w*|faculty|studia|studies|bachelor|master|licencjat|magister|mgr|in[zż]\.|msc|bsc|ph\.?d"
                    r"|doktorat)\b", re.IGNORECASE)
_KEEP_UPPER = {"IT", "QA", "UI", "UX", "SAP", "AWS", "CTO", "CEO", "PHP", "SQL", "BI", "AI", "ML", "IOS", "HR", "ERP", "CRM",
               "FI", "CO", "SRE", "GCP", ".NET", "C#", "C++", "API", "R&D"}


def _pretty_role(role: str) -> str:
    """"FRONTEND DEVELOPER" -> "Frontend Developer"; acronyms stay."""
    if not role or role != role.upper() or not re.search(r"[A-ZĄĆĘŁŃÓŚŹŻ]{4,}", role):
        return role
    return " ".join(w if w in _KEEP_UPPER else "/".join(x.capitalize() for x in w.split("/")) for w in role.split())


#: A CV written as a form: "Firma: PKO BP", "Stanowisko: Analityk", "Okres: od 03.2019"
_FIELD_COMPANY = re.compile(r"^\s*(?:firma|pracodawca|company|employer|organi[sz]ation|organizacja)\s*:\s*(.+)$", re.IGNORECASE)
_FIELD_ROLE = re.compile(r"^\s*(?:stanowisko|position|role|rola|title|job title|tytu[lł])\s*:\s*(.+)$", re.IGNORECASE)
_FIELD_OTHER = re.compile(r"^\s*(?:okres|period|dates?|daty|czas(?: pracy)?|lata|miejsce|location|lokalizacja)\s*:\s*", re.IGNORECASE)


def _split_head(text: str) -> tuple[str, str, str]:
    """A position's header without its dates -> (role, company, location)."""
    m = _FIELD_COMPANY.match(text)
    if m:
        return "", _tidy(m.group(1)), ""
    m = _FIELD_ROLE.match(text)
    if m:
        return _tidy(m.group(1)), "", ""
    text = _FIELD_OTHER.sub("", text)
    parts = [_tidy(p) for p in STRONG_SEP.split(text) if _tidy(p)]
    if len(parts) <= 1:
        parts = [_tidy(p) for p in WEAK_SEP.split(text) if _tidy(p)] if text.strip() else []
    places = [p for p in parts if _is_place(p)]
    rest = [p for p in parts if not _is_place(p)]
    location = " · ".join(places)
    if not rest:
        return "", "", location
    role_i = next((i for i, p in enumerate(rest) if ROLE_WORDS.search(p)), None)
    if role_i is None:
        return "", ", ".join(rest), location
    company = ", ".join(p for i, p in enumerate(rest) if i != role_i)
    company = re.sub(r"\s*\((?:alongside|obok|r[oó]wnolegle|parallel)[^)]*\)", "", company, flags=re.I).strip()
    return rest[role_i], company, location


def analyze(text: str, pages: int, filename: str, today: date | None = None) -> dict[str, Any]:
    today = today or date.today()
    now = (today.year, today.month)
    # A CV is a few pages: past MAX_CHARS it is not one, and reading it all would only take time
    lines_raw, repeated = drop_repeats([(t, b) for t, b in clean_lines(text[:MAX_CHARS]) if not CONSENT.search(t)])

    # Sections; a repeated heading continues its section; skill groups go to the skills
    header = Section("header", "")
    sections: list[Section] = []
    by_key: dict[str, Section] = {}

    def section(key: str, title: str) -> Section:
        if key not in by_key:
            by_key[key] = Section(key, SECTION_NAME.get(key, title))
            sections.append(by_key[key])
        return by_key[key]

    # LinkedIn's export puts its sidebar first: the name, the headline and the place sit right above
    # "Summary" (or "Experience"); they are the header
    heads_at = [k for k, (t, b) in enumerate(lines_raw) if not b and heading_of(t)]
    first_head = heads_at[0] if heads_at else len(lines_raw)
    name_block: tuple[int, int] | None = None
    if not any(_name_like(t) for t, _ in lines_raw[:min(4, first_head)]):
        k_head = next((k for k in heads_at if heading_of(lines_raw[k][0]) in ("summary", "experience")), None)
        if k_head is not None:
            k_name = next((k for k in range(max(0, k_head - 5), k_head) if _name_like(lines_raw[k][0])), None)
            if k_name is not None:
                name_block = (k_name, k_head)

    cur = header
    in_group = False
    for idx, (t, b) in enumerate(lines_raw):
        if name_block and name_block[0] <= idx < name_block[1]:
            header.lines.append(Line(t, b))
            continue
        key = heading_of(t)
        if key and not b:
            cur = section(key, t)
            in_group = False
            continue
        # "Skills: React, TypeScript", "Języki: angielski B2": a heading with its content on one line
        im = re.match(r"^([^:]{2,32}):\s+(\S.*)$", t)
        ikey = heading_of(im.group(1)) if im and cur.key not in ("experience", "projects") and not STACK_PREFIX.match(t) else None
        if ikey and ikey != "experience":
            section(ikey, im.group(1)).lines.append(Line(im.group(2), b))
            in_group = False
            continue
        gm = _GROUP_RE.match(fold(t))
        after = t[gm.end():].strip(" :") if gm else ""
        # "Databases PostgreSQL, MySQL" or a bare "Frontend" is a group; "Testy w Jest i ..." is a sentence
        group = bool(gm) and ((not after and len(t) < 22) or is_skill_items(after) or is_list_line(after)) \
            and not ROLE_WORDS.search(after)  # "Security Analyst | PKO Bank Polski" is a position
        follows = in_group and not STACK_PREFIX.match(t) and (is_list_line(t) or is_skill_items(t))
        only_label = group and len(t) < 22 and not skill_spans(t)
        if cur.key not in ("skills", "header") and (group or follows):
            section("skills", "Umiejętności").lines.append(Line(t, b, label=only_label))
            in_group = True
            continue
        in_group = group if cur.key == "skills" else False
        cur.lines.append(Line(t, b, label=only_label and cur.key == "skills"))

    # Positions: each date range in the experience section starts one. Without that section (no headings,
    # an unknown one), the part with the most dated roles is the experience
    exp = by_key.get("experience")
    if exp is None or not any(find_range(ln.text) for ln in exp.lines):
        best, best_n = None, 0
        for sec in [header] + sections:
            if sec.key in ("education", "certs", "languages", "interests", "contact", "experience"):
                continue
            n_dated = sum(1 for k, ln in enumerate(sec.lines) if find_range(ln.text) and _role_near(sec.lines, k))
            if n_dated > best_n:
                best, best_n = sec, n_dated
        if best is not None:
            k0 = next(k for k, ln in enumerate(best.lines) if find_range(ln.text) and _role_near(best.lines, k))
            if k0 and not ROLE_WORDS.search(best.lines[k0].text) and _headish(best.lines[k0 - 1]):
                k0 -= 1
            moved = best.lines[k0:]
            del best.lines[k0:]
            if exp is None:
                exp = Section("experience", SECTION_NAME["experience"])
                by_key["experience"] = exp
                sections.insert(sections.index(best) + 1 if best in sections else 0, exp)
            exp.lines = moved + exp.lines
    entries: list[Entry] = []
    if exp:
        # LinkedIn heads a company's roles with "Allegro" / "5 years 2 months": the company for the roles under it
        lines: list[Line] = []
        group_at: dict[int, str] = {}
        for ln in exp.lines:
            if DURATION_ONLY.match(ln.text):
                if lines and not lines[-1].bullet and not ROLE_WORDS.search(lines[-1].text) and len(lines[-1].text) < 70 \
                        and not find_range(lines[-1].text):
                    group_at[len(lines) - 1] = _tidy(lines[-1].text)
                continue
            lines.append(ln)
        exp.lines = lines
        starts = [i for i, ln in enumerate(lines) if find_range(ln.text)]
        heads: list[tuple[set[int], Entry]] = []
        claimed: set[int] = set(group_at)
        group = ""
        for n, i in enumerate(starts):
            ln = lines[i]
            m = find_range(ln.text)
            prev_i = starts[n - 1] if n else -1
            nxt = starts[n + 1] if n + 1 < len(starts) else len(lines)
            for g in sorted(group_at):
                if prev_i < g < i:
                    group = group_at[g]
            start = _one(m.group(1), False)
            end = _one(m.group(2), True) if m.group(2) else None
            # A date that cannot be a job's: before 1970, in the future
            if start is None or not 1970 <= start[0] <= now[0] or start > now:
                continue
            current = end is None
            end = min(end or now, now)
            if end < start:
                start, end = end, start
            rest = _DURATION.sub(" ", ln.text[:m.start()] + "   " + ln.text[m.end():]).strip(" ()|·,-–—")
            role, company, location = _split_head(rest)
            head = {i}
            k = i - 1
            # The "Role | Company" line above the dates...
            if (not role or not company) and k > prev_i and k not in claimed and _headish(lines[k]):
                r2, c2, l2 = _split_head(lines[k].text)
                if r2 or c2 or l2:
                    role, company, location = role or r2, company or c2, location or l2
                    head.add(k)
                    # ...and the part still missing a line higher: "Comarch" / "Junior Java Developer" / dates,
                    # "Senior DevOps Engineer" / "ING Tech Poland" / dates
                    k2 = k - 1
                    if bool(role) != bool(company) and k2 > prev_i and k2 not in claimed and _headish(lines[k2]):
                        r3, c3, l3 = _split_head(lines[k2].text)
                        if role and c3 and not r3:
                            company, location = c3, location or l3
                            head.add(k2)
                        elif company and r3 and not c3:
                            role, location = r3, location or l3
                            head.add(k2)
            # ...or below it, then the place ("Warsaw, Mazowieckie, Poland")
            k = i + 1
            while k < nxt and k <= i + 3 and _headish(lines[k]) and len(skill_spans(lines[k].text)) < 3:
                r2, c2, l2 = _split_head(lines[k].text)
                if l2 and not r2 and not c2:
                    location = location or l2
                elif (r2 and not role) or (c2 and not company):
                    role, company, location = role or r2, company or c2, location or l2
                else:
                    break
                head.add(k)
                k += 1
            if not company:
                company = group
            elif company != group:
                group = ""
            claimed |= head
            heads.append((head, Entry(role=_pretty_role(role), company=company, location=location,
                                      dates=ln.text[m.start():m.end()], start=start, end=end, current=current)))
        for n, (head, e) in enumerate(heads):
            stop = min(heads[n + 1][0]) if n + 1 < len(heads) else len(lines)
            e.lines = [lines[k] for k in range(max(head) + 1, stop) if k not in claimed]
        # A school with dates is not a job: back to the education
        for _head, e in heads:
            if not ROLE_WORDS.search(e.role or "") and SCHOOL.search(f"{e.role} {e.company}"):
                edu = by_key.get("education") or section("education", "Edukacja")
                edu.lines += [Line(" · ".join(x for x in (e.company, e.role, e.dates) if x))] + e.lines
                continue
            entries.append(e)
        exp.entries = entries
        # A "Stack: ..." line the PDF put elsewhere (after the last page, in another section) goes
        # to the position whose skills it shares most with
        for sec in sections:
            if sec.key in ("experience", "projects", "skills") or not entries:
                continue
            for ln in list(sec.lines):
                if not STACK_PREFIX.match(ln.text):
                    continue
                names = {c for _, _, c in skill_spans(ln.text)}
                best, share = None, 1
                for e in entries:
                    own = {c for t in [e.role] + [x.text for x in e.lines] for _, _, c in skill_spans(t)}
                    if len(names & own) > share:
                        best, share = e, len(names & own)
                if best is not None:
                    best.lines.append(ln)
                    sec.lines.remove(ln)

    # Marks: skills, dates, languages, the city
    all_lines = header.lines + [ln for s in sections for ln in s.lines]
    for ln in all_lines:
        # The header is name and contacts: "GitHub" there is a link, not a skill (the tagline under
        # the title is read separately, for the stars)
        for a, b, canon in ([] if ln in header.lines else skill_spans(ln.text)):
            ln.marks.append((a, b, "tech:" + canon))
        for m in find_ranges(ln.text):
            ln.marks.append((m.start(), m.end(), "date"))
    languages: list[dict[str, str]] = []
    lang_sec = by_key.get("languages")
    pools = [lang_sec.lines] if lang_sec else [header.lines] + [s.lines for s in sections]
    for pool in pools:
        for k, ln in enumerate(pool):
            for m in LANG_RE.finditer(ln.text):
                code = _LANG_WORD.get(m.group(1).lower())
                lvl_raw = m.group(2)
                level_line = None
                if not lvl_raw and k + 1 < len(pool) and LEVEL_ONLY.match(pool[k + 1].text):
                    level_line = pool[k + 1]
                    lvl_raw = re.search(LEVEL_RE, level_line.text, re.IGNORECASE).group(0)
                if not code or (not lang_sec and not lvl_raw) or any(x["code"] == code for x in languages):
                    continue
                level = ""
                if lvl_raw:
                    for pat, val in LEVEL_NORM:
                        if re.fullmatch(pat, lvl_raw, re.IGNORECASE):
                            level = val or lvl_raw.upper()
                            break
                languages.append({"code": code, "name": LANG_NAME[code], "level": level})
                if not any(a < m.end() and m.start() < b for a, b, _ in ln.marks):
                    ln.marks.append((m.start(), m.end(), "lang"))
                if level_line is not None and not level_line.marks:
                    level_line.marks.append((0, len(level_line.text), "lang"))
    city = None
    for ln in header.lines[:10] + all_lines:
        m = CITY_RE.search(ln.text)
        if m:
            city = CITY_ALIASES.get(m.group(1).lower(), m.group(1))
            if not any(a < m.end() and m.start() < b for a, b, _ in ln.marks):
                ln.marks.append((m.start(), m.end(), "city"))
            break

    # Skills with months
    entries = exp.entries if exp else []
    spans_by_skill: dict[str, list] = {}
    src_by_skill: dict[str, list[str]] = {}
    last_by_skill: dict[str, tuple[int, int]] = {}
    first_pos: dict[str, int] = {}
    hedged: set[str] = set()
    weak_only: dict[str, list[str]] = {}
    named: set[str] = set()
    implied_from: dict[str, list[str]] = {}
    named_spans: dict[str, list] = {}
    where_by_skill: dict[str, list[dict[str, Any]]] = {}
    pos = 0
    for e in entries:
        found: list[str] = []
        weak: list[str] = []
        stacked: list[str] = []
        for t in [e.role] + [ln.text for ln in e.lines]:
            # A clause that only connects to it: from "integrated with" to the end of the sentence
            weak_from = [(w.start(), (t.find(".", w.end()) + 1 or len(t) + 1) - 1) for w in WEAK.finditer(t)]
            in_stack = bool(STACK_PREFIX.match(t))
            for a, _b, canon in skill_spans(t):
                first_pos.setdefault(canon, pos + a)
                if HEDGE.search(t[max(0, a - 22):a]):
                    hedged.add(canon)
                if in_stack:
                    stacked.append(canon)
                elif any(ws <= a <= we for ws, we in weak_from) and group_of(canon) in ("frontend", "backend", "mobile", "data", "api"):
                    weak.append(canon)
                elif canon not in found:
                    found.append(canon)
            pos += len(t) + 1
        # The stack line lists the project's stack: what the text says was only connected to stays so
        found += [c for c in dict.fromkeys(stacked) if c not in found and c not in weak]
        direct = set(found)
        via: dict[str, str] = {}
        named.update(found)
        for c in found:
            named_spans.setdefault(c, []).append((e.start, e.end))
        i = 0
        while i < len(found):  # Nuxt -> Vue.js -> JavaScript, HTML, CSS
            for implied in IMPLIES.get(found[i], ()):
                if implied not in weak and found[i] not in implied_from.setdefault(implied, []):
                    implied_from[implied].append(found[i])
                if implied not in found and implied not in weak:
                    found.append(implied)
                    via[implied] = found[i]
            i += 1
        e.skills, e.weak = found, [w for w in dict.fromkeys(weak) if w not in found]
        label = e.company or e.role or e.dates
        for canon in e.weak:
            weak_only.setdefault(canon, []).append(label)
        for canon in found:
            where_by_skill.setdefault(canon, []).append({"company": e.company, "role": e.role, "dates": e.dates, "months": e.months,
                                                         "how": "named" if canon in direct else "implied", "via": via.get(canon)})
            spans_by_skill.setdefault(canon, []).append((e.start, e.end))
            if label not in src_by_skill.setdefault(canon, []):
                src_by_skill[canon].append(label)
            if canon not in last_by_skill or e.end > last_by_skill[canon]:
                last_by_skill[canon] = e.end
    listed: list[str] = []
    listed_in: dict[str, list[str]] = {}
    for key in LISTING:
        project = ""
        for ln in by_key[key].lines if key in by_key else []:
            spans = skill_spans(ln.text)
            t = ln.text.strip()
            # A project's name: a short line of its own ("Scoffie"), not a list and not its address
            short = len(t) <= 32 and len(t.split()) <= 4
            if key == "projects" and not spans and short and t[:1].isupper() and not re.search(r"[,.:;/]", t):
                project = t
            place = f"Projekt {project}" if key == "projects" and project else by_key[key].title
            for _a, _b, canon in spans:
                if canon not in listed:
                    listed.append(canon)
                if place not in listed_in.setdefault(canon, []):
                    listed_in[canon].append(place)
    skills: list[dict[str, Any]] = []
    checks: list[dict[str, Any]] = []
    stale: dict[int, list[str]] = {}
    for canon, spans in spans_by_skill.items():
        months = union_months(spans)
        last = last_by_skill[canon]
        if canon in hedged and canon not in listed:
            checks.append({"key": f"hedge-{canon}", "names": [canon], "why": "wspomniane raz, z dopiskiem „trochę”.", "years": 1})
            continue
        if (now[0] * 12 + now[1]) - (last[0] * 12 + last[1]) > 60 and canon not in listed:
            stale.setdefault(last[0], []).append(canon)
            continue
        skills.append({"name": canon, "months": months, "years": months // 12, "sources": src_by_skill[canon],
                       "last": f"{last[0]}", "current": last == now,
                       "named_months": union_months(named_spans.get(canon, [])),
                       "group": group_of(canon), "listed_in": listed_in.get(canon, []),
                       "where": where_by_skill.get(canon, []),
                       # Never named, only follows from others: "HTML" from "Vue.js"
                       "implied_by": [] if canon in named else implied_from.get(canon, [])[:2]})
    for year in sorted(stale, reverse=True):
        checks.append({"key": f"stale-{year}", "names": stale[year],
                       "sources": list(dict.fromkeys(src for c in stale[year] for src in src_by_skill.get(c, []))),
                       "why": f"ostatnio w {year} i nie ma ich w Umiejętnościach. Dodać z 1 rokiem?", "years": 1})
    # What the CV names first (Vue, Nuxt, TypeScript), what follows from it (HTML from Vue) after
    skills.sort(key=lambda x: (-x["named_months"], -x["months"], first_pos.get(x["name"], 10**9)))
    no_dates = [c for c in listed if c not in spans_by_skill]
    no_dates_info = [{"name": c, "group": group_of(c), "listed_in": listed_in.get(c, [])} for c in no_dates]

    # Ways of working and domains, from every line that describes work: where each was found
    def phrases(rules: tuple[tuple[str, str, re.Pattern[str]], ...]) -> list[dict[str, Any]]:
        places: list[tuple[str, str]] = [(e.company or e.role, t) for e in entries for t in [e.role] + [ln.text for ln in e.lines]]
        for key in ("summary", "strengths", "projects"):
            project = ""
            for ln in by_key[key].lines if key in by_key else []:
                t = ln.text.strip()
                if key == "projects" and len(t) <= 32 and len(t.split()) <= 4 and t[:1].isupper() and not re.search(r"[,.:;/]", t) \
                        and not skill_spans(t):
                    project = t
                places.append((f"Projekt {project}" if key == "projects" and project else by_key[key].title, t))
        if "skills" in by_key:
            places += [(by_key["skills"].title, ln.text) for ln in by_key["skills"].lines]
        out: list[dict[str, Any]] = []
        for k, name, pat in rules:
            sources = list(dict.fromkeys(src for src, t in places if src and pat.search(fold(t))))
            if sources:
                out.append({"key": k, "name": name, "sources": sources})
        return out

    competences = phrases(COMPETENCES)
    domains = phrases(DOMAINS)

    # Years, level, roles
    worked = union_months([(e.start, e.end) for e in entries])
    first = min((e.start for e in entries), default=None)
    since_first = months_between(first, now) // 12 if first else 0
    total_years = round(worked / 12) if worked else 0
    latest = max(entries, key=lambda e: (e.end, e.start), default=None)
    person_name = next((ln.text for ln in header.lines[:5] if _name_like(ln.text)), "")
    title = next((ln.text for ln in header.lines[:6] if ROLE_WORDS.search(ln.text) and len(ln.text) < 80 and ln.text != person_name), "") \
        or (latest.role if latest else "")

    def level_in(text_: str) -> str | None:
        return next((lvl for lvl, pat in LEVEL_WORDS if pat.search(text_)), None)

    title_level = level_in(title) if title else None
    role_level = level_in(latest.role) if latest else None
    by_years = "Junior" if total_years < 2 else "Mid" if total_years < 5 else "Senior"
    level = title_level or role_level or (by_years if entries else None)
    stated = next((int(m.group(1)) for s in ("summary", "strengths") if s in by_key for ln in by_key[s].lines
                   for m in [STATED_YEARS.search(ln.text)] if m and 0 < int(m.group(1)) < 45), None)
    if not entries:
        level_why = "Nie znalazłem stanowisk z datami: poziom ustawisz sam."
    else:
        years_part = f"{years_text(total_years)} pracy według dat (od {first[1]:02d}.{first[0]})"
        if stated:
            years_part += f", w opisie {years_text(stated)}"
        source = f"„{title_level}” w tytule CV" if title_level else f"„{role_level}” w ostatnim stanowisku" if role_level else "lata pracy"
        level_why = f"Poziom {level}: {years_part}; decyduje {source}."
    roles: list[str] = []
    for text_ in [title] + [e.role for e in sorted(entries, key=lambda e: (e.end, e.start), reverse=True)]:
        hits = sorted((m.start(), name) for name, pat in ROLE_MAP for m in [re.search(pat, text_ or "", re.IGNORECASE)] if m)
        for _, name in hits:  # in the order the title names them: "Frontend / Full Stack" -> Frontend first
            if name not in roles:
                roles.append(name)

    # The stars: the tagline under the title ("Vue · Nuxt · TypeScript"), else what is used now
    known = {s["name"] for s in skills} | set(no_dates)
    tagline: list[str] = []
    for ln in header.lines[:6]:
        if ln.text in (person_name, title) or not re.search(r"[·|,•/]", ln.text):
            continue
        names = [c for _, _, c in skill_spans(ln.text.replace(" / ", ", ").replace(" · ", ", "))]
        if len(names) >= 2:
            tagline = [c for c in dict.fromkeys(names) if c in known][:5]
            break
    focus = tagline or [s["name"] for s in skills if s["current"]][:2] or [s["name"] for s in skills][:2]

    # The steps as the app shows them
    named = len({*spans_by_skill, *listed})
    found_secs = [SECTION_NAME[s.key] for s in sections if s.key in SECTION_NAME]
    lang_txt = ", ".join(f"{x['name']} {x['level']}".strip() for x in languages)
    kept_chars = sum(len(t) + 1 for t, _ in lines_raw)
    chars = f"{kept_chars:,}".replace(",", " ")
    read = f"{pages} {plural(pages, ('strona', 'strony', 'stron'))}, {chars} {plural(kept_chars, ('znak', 'znaki', 'znaków'))} tekstu"
    if repeated:
        read += f" (bez {repeated} powtórzonych linii)"
    weak_names = [n for n in weak_only if n not in spans_by_skill]
    dates_detail = "Nie znalazłem zakresów dat przy stanowiskach"
    if entries:
        dates_detail = (f"{len(entries)} {plural(len(entries), ('stanowisko', 'stanowiska', 'stanowisk'))} od {first[1]:02d}.{first[0]}, "
                        "lata dla każdej technologii")
        if weak_names:
            dates_detail += f"; {', '.join(weak_names[:3])} tylko we wzmiance, bez lat"
    level_detail = "Za mało danych"
    if level:
        why = f" i „{title_level}” w tytule" if title_level else f" i ostatnio „{role_level}”" if role_level else ""
        level_detail = f"{years_text(total_years)}{why}: poziom {level}"
    steps = [
        {"label": "Czytam plik", "detail": read},
        {"label": "Dzielę na sekcje", "detail": ", ".join(dict.fromkeys(found_secs)) or "Brak nagłówków sekcji: czytam całość"},
        {"label": "Szukam technologii",
         "detail": f"{named} {plural(named, ('nazwa', 'nazwy', 'nazw'))} ze słownika, z aliasami (np. „TS” to TypeScript)"},
        {"label": "Liczę lata z dat", "detail": dates_detail},
        {"label": "Ustalam poziom", "detail": level_detail},
        {"label": "Języki i miasto", "detail": " · ".join(x for x in (lang_txt, city or "") if x) or "Nie znalazłem"},
    ]

    def entry_out(e: Entry) -> dict[str, Any]:
        return {"role": e.role, "company": e.company, "location": e.location, "dates": e.dates,
                "start": f"{e.start[0]}-{e.start[1]:02d}", "end": None if e.current else f"{e.end[0]}-{e.end[1]:02d}",
                "months": e.months, "skills": e.skills, "weak": e.weak, "lines": [ln.out() for ln in e.lines]}

    return {
        "version": ANALYSIS_VERSION,
        "file": {"name": filename, "pages": pages, "chars": kept_chars, "repeated_lines": repeated},
        "person": {"name": person_name, "title": title, "city": city},
        "header": [ln.out() for ln in header.lines[:10]],
        "sections": [{"key": s.key, "title": s.title, "lines": [ln.out() for ln in s.lines] if not s.entries else [],
                      "entries": [entry_out(e) for e in s.entries]} for s in sections],
        "skills": skills,
        "no_dates": no_dates,
        "no_dates_info": no_dates_info,
        "competences": competences,
        "domains": domains,
        "weak": [{"name": n, "sources": weak_only[n]} for n in weak_names],
        "checks": checks,
        "positions": len(entries),
        "first_job": f"{first[0]}-{first[1]:02d}" if first else None,
        "total_years": total_years,
        "since_first_years": since_first,
        "stated_years": stated,
        "level": level,
        # What decided it: the title's word, the latest position's word, or the years
        "level_from": ("title" if title_level else "role" if role_level else "years") if level else None,
        "level_why": level_why,
        "roles": roles,
        "languages": languages,
        "city": city,
        "focus": focus,
        "steps": steps,
    }


def _score(a: dict[str, Any]) -> float:
    """How much sense a reading makes: positions with a role and a company (no heading words in them, no
    skill for a company), a name, sections, languages, skills with years."""
    sc = 0.0
    for e in (e for sec in a["sections"] for e in sec["entries"]):
        role, company = e["role"] or "", e["company"] or ""
        sc += 3 if ROLE_WORDS.search(role) else -1
        sc += 2 if company and not _exact(company) else 0
        if any(heading_of(w) for w in (role + " " + company).split()):
            sc -= 4
    sc += 3 if a["person"]["name"] else 0
    sc += len({x["key"] for x in a["sections"]}) + len(a["languages"]) + 0.3 * len(a["skills"]) + 0.1 * len(a["no_dates"])
    return sc


def read_cv(data: bytes, filename: str, today: date | None = None) -> tuple[str, int, dict[str, Any]]:
    """Read the file every way it can be read and keep the reading that makes the most sense:
    (text, pages, analysis). A ValueError says what cannot be read."""
    texts, pages = extract_candidates(data, filename)
    best: tuple[float, str, dict[str, Any]] | None = None
    for k, t in enumerate(texts):
        a = analyze(t, pages, filename, today)
        sc = _score(a) - 0.01 * k  # a tie: the plainest reading
        if best is None or sc > best[0]:
            best = (sc, t, a)
    assert best is not None
    return best[1], pages, best[2]
