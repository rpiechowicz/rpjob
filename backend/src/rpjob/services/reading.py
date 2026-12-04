"""The CV's reading as the app shows it, and what follows from it.

The analysis itself is services.cv's (rules, no model). Here it becomes: the page with its finds
marked, the technologies with their evidence, the profile's facts, what the requirements start from,
what a newer CV changes, and what the matched offers ask for that the CV lacks.

There is no profile edited by hand: the skills an offer is compared with are the ones read from the
CV, plus the unsure ones the person confirmed (the analysis's "checks").
"""

from collections.abc import Iterable
from typing import Any

from rpjob.models import CvDocument, Offer
from rpjob.services.cv import LEVEL_WORDS, years_text
from rpjob.taxonomy import SKILLS
from rpjob.taxonomy.relations import NEAR

#: A language level of the CV as the requirements count it (2 A2 ... 6 C2, 7 native); none given: B2
LEVEL_NUMBER = {"A1": 2, "A2": 2, "B1": 3, "B2": 4, "C1": 5, "C2": 6, "ojczysty": 7}
UNKNOWN_LEVEL = 4
#: The letters only Polish has: enough of them and the CV is written in Polish
POLISH_LETTERS = "ąćęłńśźż"
POLISH_ENOUGH = 10

#: A skill adverts ask for -> what in a CV comes close to it (taxonomy.relations.NEAR, and a few general names). A hint
#: beside a gap ("W CV masz PostgreSQL. Jeśli to znasz, wystarczy dopisać.") and half the credit in the score, never a match
GENERAL: dict[str, tuple[str, ...]] = {
    "REST API": NEAR["REST API"],
    "SQL": ("PostgreSQL", "MySQL", "MS SQL", "Oracle", "MariaDB", "SQLite"),
    "NoSQL": ("MongoDB", "Redis", "Elasticsearch", "DynamoDB", "Cassandra"),
    "CI/CD": ("GitHub Actions", "GitLab CI", "Jenkins"),
}
CLOSE_TO: dict[str, tuple[str, ...]] = {**NEAR, **GENERAL}
GAPS_SHOWN = 6
#: A skill named by more than this share of the live adverts says little of a fit: it weighs less in the score
COMMON_SHARE = 0.2
#: What a skill the person confirmed by hand counts for: like one the CV lists; one used long ago like an old one
CONFIRMED_CREDIT = 0.85
CONFIRMED_STALE_CREDIT = 0.8


class Have(set):
    """The lower-cased names of the skills the person has (a set, as the matching always took), and what the CV says of
    them: how sure each is (`credit`, 0-1), its months (`months`), what in the CV is close to a skill it lacks (`near`,
    already halved), the years in IT (`years`, None without dated positions) and the names most adverts ask for (`common`)."""

    def __init__(self, names: Iterable[str] = (), *, credit: dict[str, float] | None = None, months: dict[str, int] | None = None,
                 near: dict[str, float] | None = None, years: int | None = None, common: set[str] | None = None) -> None:
        super().__init__(names)
        self.credit = credit or {}
        self.months = months or {}
        self.near = near or {}
        self.years = years
        self.common = common or set()


def confirmed_of(flow: dict[str, Any] | None) -> set[str]:
    """The keys of the checks the person switched on."""
    return {k for k, on in ((flow or {}).get("checks") or {}).items() if on}


def skills_of(analysis: dict[str, Any] | None, confirmed: set[str], named: dict[str, int] | None = None, adverts: int = 0) -> Have:
    """The skills the person has: read from the CV, or confirmed by them. `named`: how many of the `adverts` live now name
    each skill (search.named_in), for the ones that weigh less."""
    if not analysis:
        return Have()
    names = [x["name"] for x in analysis.get("skills", [])] + list(analysis.get("no_dates", []))
    credits = {n.lower(): c for n, c in (analysis.get("credits") or {}).items()}
    for check in analysis.get("checks", []):
        if check["key"] in confirmed:
            names += check["names"]
            for n in check["names"]:
                credits.setdefault(n.lower(), CONFIRMED_STALE_CREDIT if check["key"].startswith("stale-") else CONFIRMED_CREDIT)
    months = {x["name"].lower(): x["months"] for x in analysis.get("skills", [])}
    for x in analysis.get("no_dates_info", []):
        if x.get("stated_months"):
            months[x["name"].lower()] = x["stated_months"]
    have = {n.lower() for n in names}
    near: dict[str, float] = {}
    for wanted, members in CLOSE_TO.items():
        got = [credits.get(m.lower(), 1.0) for m in members if m.lower() in have]
        if got and wanted.lower() not in have:
            near[wanted.lower()] = 0.5 * max(got)
    common = {n for n, k in (named or {}).items() if adverts and k / adverts > COMMON_SHARE}
    years = analysis.get("total_years") if analysis.get("positions") else None
    return Have(have, credit=credits, months=months, near=near, years=years, common=common)


def _length(months: int) -> str:
    y, m = divmod(months, 12)
    return " ".join(x for x in (years_text(y) if y else "", f"{m} mies." if m else "") if x) or "mniej niż miesiąc"


def _years(months: int) -> str:
    return years_text(months // 12) if months >= 12 else f"{months} mies." if months else "–"


def _pieces(text: str, marks: list[list[Any]], unsure: set[str]) -> list[dict[str, str]]:
    """A line as plain text and marked finds: {"t": text, "k": kind, "n": the technology's name}."""
    out: list[dict[str, str]] = []
    pos = 0
    for a, b, kind in sorted(marks):
        if a < pos or b <= a:
            continue
        if a > pos:
            out.append({"t": text[pos:a]})
        if kind.startswith("tech:"):
            name = kind[5:]
            out.append({"t": text[a:b], "k": "ask" if name in unsure else "tech", "n": name})
        else:
            out.append({"t": text[a:b], "k": kind})
        pos = b
    if pos < len(text):
        out.append({"t": text[pos:]})
    return out


def _line(ln: dict[str, Any], unsure: set[str]) -> dict[str, Any]:
    return {"dot": bool(ln.get("bullet")), "label": bool(ln.get("label")), "p": _pieces(ln["text"], ln.get("marks", []), unsure)}


def _head(a: dict[str, Any], unsure: set[str]) -> dict[str, Any]:
    """The top of the page: the name, then the lines under it (title, city, contact)."""
    person = a.get("person") or {}
    name, title = person.get("name") or "", person.get("title") or ""
    lines = []
    for ln in a.get("header", []):
        if ln["text"] == name:
            continue
        marks = list(ln.get("marks", []))
        if ln["text"] == title and a.get("level_from") == "title":
            pattern = next((pat for level, pat in LEVEL_WORDS if level == a.get("level")), None)
            m = pattern.search(title) if pattern else None
            if m:
                marks.append([m.start(), m.end(), "level"])
        lines.append(_line({**ln, "marks": marks}, unsure))
    return {"name": name, "lines": lines[:4]}


def view(cv: CvDocument) -> dict[str, Any]:
    """What the Analysis view and the CV tab show of the CV on file."""
    a = cv.analysis
    unsure = {n for check in a.get("checks", []) for n in check["names"]}
    paper = []
    for sec in a.get("sections", []):
        if sec["entries"]:
            items = [{"role": e["role"], "company": e["company"], "dates": e["dates"], "lines": [_line(ln, unsure) for ln in e["lines"]]}
                     for e in sec["entries"]]
        else:
            items = [{"lines": [_line(ln, unsure) for ln in sec["lines"]]}] if sec["lines"] else []
        if items:
            paper.append({"title": sec["title"], "items": items})

    credits = a.get("credits") or {}
    undated = {x["name"]: x for x in a.get("no_dates_info", [])}
    skills = [
        {
            "name": x["name"], "months": x["months"], "years": _years(x["months"]), "now": bool(x["current"]),
            "where": [{"company": w["company"] or w["role"], "dates": w["dates"], "length": _length(w["months"]), "via": w["via"] or ""}
                      for w in x.get("where", [])],
            "listed": bool(x.get("listed_in")), "last": "" if x["current"] else x["last"],
            "credit": credits.get(x["name"], 1.0), "source": _dated_source(x),
        }
        for x in a.get("skills", [])
    ] + [{"name": n, "months": 0, "years": "–", "now": False, "where": [], "listed": True, "last": "",
          "credit": credits.get(n, 0.7), "source": _undated_source(n, undated.get(n) or {}, a.get("certs", []))}
         for n in a.get("no_dates", [])]

    listed = {x["name"] for x in skills}
    languages = [{"code": x["code"], "name": x["name"], "level": x["level"], "n": LEVEL_NUMBER.get(x["level"], UNKNOWN_LEVEL)}
                 for x in a.get("languages", [])]
    known = {x["code"]: x["n"] for x in languages}
    if "pl" not in known and sum(cv.text.lower().count(ch) for ch in POLISH_LETTERS) >= POLISH_ENOUGH:
        # A CV written in Polish rarely lists Polish: the requirements start with it all the same
        known["pl"] = LEVEL_NUMBER["ojczysty"]

    first = a.get("first_job")
    by_years = None
    if a.get("positions"):
        by_years = "Junior" if a["total_years"] < 2 else "Mid" if a["total_years"] < 5 else "Senior"
    name = cv.filename
    return {
        "file": {"name": name, "kind": "DOCX" if name.lower().endswith(".docx") else "PDF", "pages": cv.pages, "bytes": cv.size,
                 "at": int(cv.updated_at.timestamp() * 1000) if cv.updated_at else 0},
        #: What the title's pill lands on: "Z CV wychodzi [Senior Fullstack Developer]"
        "role": (a.get("person") or {}).get("title") or "",
        "head": _head(a, unsure),
        "rules": a.get("steps", []),
        "paper": paper,
        "skills": skills,
        "checks": [{"key": c["key"], "names": c["names"], "why": c["why"], "years": c.get("years") or 0} for c in a.get("checks", [])],
        "profile": {
            "name": (a.get("person") or {}).get("name") or "",
            "years": a.get("total_years") or 0,
            "since_first": a.get("since_first_years") or 0,
            "since": f"{first[5:7]}.{first[:4]}" if first else "",
            "positions": a.get("positions") or 0,
            "level": a.get("level") or "",
            "level_from": a.get("level_from") or "",
            #: The level the years alone would give: beside a level taken from a title it says whether the dates agree
            "level_by_years": by_years or "",
            "roles": a.get("roles", []),
            "city": a.get("city") or "",
            "languages": languages,
            #: Years of all work, IT or not, and the positions in IT: "8 lat w IT · i 7 lat poza IT"
            "years_all": a.get("total_years_all") or a.get("total_years") or 0,
            "positions_it": a.get("positions_it", a.get("positions")) or 0,
            #: Where the roles come from: "titles" (the positions' titles) or "stack" (the technologies used)
            "roles_from": a.get("roles_from") or "",
            "education": _education(a.get("education")),
            "certs": [{"name": c["name"], "year": c.get("year") or 0} for c in a.get("certs", [])],
            "team": {"size": team["size"], "led": bool(team.get("led"))} if (team := a.get("team")) and team.get("size") else None,
            #: "b2b" | "uop" | "uz" | "", and the company the CV says it with
            "contract": a.get("contract") or "",
            "contract_at": next((c["company"] for c in a.get("contracts", []) if c.get("kind") == a.get("contract")), ""),
            #: {"kind": "github" | "linkedin" | ..., "url": "github.com/name"}
            "links": [{"kind": kind, "url": url} for kind, url in (a.get("links") or {}).items()],
        },
        "beyond": [x["name"] for x in a.get("competences", [])] + [x["name"] for x in a.get("domains", [])],
        #: What the CV says the person is only learning: shown, never counted
        "learning": a.get("learning", []),
        #: Tools the CV lists that the dictionary does not know yet
        "unknown": a.get("unknown", []),
        #: What the requirements start from; `near`: general names the CV does not use but shows work with
        #: ("SQL" beside PostgreSQL), so they are not offered among the technologies to leave out
        "facts": {"techs": a.get("focus", []), "roles": a.get("roles", []), "level": a.get("level") or "", "city": a.get("city") or "",
                  "langs": known, "near": [n for n, members in GENERAL.items() if any(m in listed for m in members)]},
    }


def _dated_source(x: dict[str, Any]) -> dict[str, str]:
    """How the reading knows a skill used at a job, for the word beside it: only through another one it implies ("via"),
    only from the position's title or the employer's field, or named at the job ("job")."""
    where = x.get("where", [])
    hows = {w.get("how") for w in where}
    if where and hows == {"implied"}:
        return {"kind": "via", "of": next((w["via"] for w in where if w.get("via")), "")}
    if where and hows <= {"title", "domain"}:
        return {"kind": "title" if "title" in hows else "domain", "of": ""}
    return {"kind": "job", "of": ""}


def _undated_source(name: str, info: dict[str, Any], certs: list[dict[str, Any]]) -> dict[str, str]:
    """How the reading knows a skill listed without dates; in the order services.cv credits them (listed_credit): the
    person's own years, their rating, what implies it or a certificate, the list it stands in."""
    if (info.get("stated_months") or 0) >= 12:
        return {"kind": "stated", "of": _years(info["stated_months"])}
    if info.get("rated") == "basic":
        return {"kind": "basic", "of": ""}
    if info.get("rated") in ("good", "advanced"):
        return {"kind": "rated", "of": info["rated"]}
    if info.get("implied_by"):
        return {"kind": "via", "of": info["implied_by"][0]}
    cert = next((c["name"] for c in certs if name in c.get("skills", [])), None)
    if cert:
        return {"kind": "cert", "of": cert}
    return {"kind": "listed", "of": ""}


def _education(e: dict[str, Any] | None) -> dict[str, Any] | None:
    """The highest degree the CV names: {"degree": "magister" | "inżynier" | "licencjat" | "technik" | "doktor", "field",
    "school", "end": year or 0, "ongoing"}."""
    if not e or not e.get("degree"):
        return None
    return {"degree": e["degree"], "field": e.get("field") or "", "school": e.get("school") or "", "end": e.get("end") or 0,
            "ongoing": bool(e.get("ongoing"))}


def _fact_changes(old: dict[str, Any], new: dict[str, Any]) -> tuple[list[dict[str, str]], list[str]]:
    """The profile's facts a newer CV changes (as lines of the diff), and the names of those it leaves."""
    def langs(a: dict[str, Any]) -> str:
        return ", ".join(f"{x['name']} {x['level']}".strip() for x in a.get("languages", []))

    facts = [
        ("Poziom", old.get("level") or "", new.get("level") or "", f"poziom {new.get('level')}" if new.get("level") else ""),
        ("Doświadczenie", years_text(old.get("total_years") or 0), years_text(new.get("total_years") or 0),
         f"{years_text(new.get('total_years') or 0)} doświadczenia"),
        ("Role", " · ".join(old.get("roles", [])), " · ".join(new.get("roles", [])), "role"),
        ("Miasto", old.get("city") or "", new.get("city") or "", new.get("city") or ""),
        ("Języki", langs(old), langs(new), "języki"),
    ]
    changed = [{"kind": "fact", "name": name, "what": after or "brak", "detail": f"było: {before or 'brak'}"}
               for name, before, after, _ in facts if before != after]
    same = [word for _, before, after, word in facts if before == after and word]
    return changed, same


def diff(old: dict[str, Any], new: dict[str, Any], offers: list[Offer]) -> dict[str, Any]:
    """What a newer CV changes against the one on file: technologies that came, gained their years or
    went, the facts that moved, and how many of the person's offers name what came."""
    def dated(a: dict[str, Any]) -> dict[str, dict[str, Any]]:
        return {x["name"]: x for x in a.get("skills", [])}

    old_dated, new_dated = dated(old), dated(new)
    old_all = set(old_dated) | set(old.get("no_dates", []))
    new_all = set(new_dated) | set(new.get("no_dates", []))
    lines: list[dict[str, str]] = []
    fresh: dict[str, str] = {}
    order = [x["name"] for x in new.get("skills", [])] + list(new.get("no_dates", []))
    added = [n for n in order if n not in old_all]
    for n in added:
        x = new_dated.get(n)
        detail = f"{_years(x['months'])} · {', '.join(x['sources'][:2])}" if x else "bez dat · tylko w Umiejętnościach"
        lines.append({"kind": "new", "name": n, "what": "nowa technologia", "detail": detail})
        fresh[n] = "nowa"
    for n in order:
        if n in new_dated and n in old_all and n not in old_dated:
            now = _years(new_dated[n]["months"])
            lines.append({"kind": "years", "name": n, "what": "teraz z latami", "detail": f"było bez dat · jest {now}"})
            fresh[n] = "teraz z latami"
    for n in [x["name"] for x in old.get("skills", [])] + list(old.get("no_dates", [])):
        if n not in new_all:
            lines.append({"kind": "gone", "name": n, "what": "nie ma jej już w CV", "detail": "wypada z profilu"})
    changed, same = _fact_changes(old, new)
    lines += changed

    note = ""
    if added and offers:
        wanted = {n.lower() for n in added}
        naming = sum(1 for o in offers if wanted & {x.lower() for x in (o.must_skills or []) + (o.nice_skills or [])})
        if naming:
            stop = "Przestanie" if len(added) == 1 else "Przestaną"
            note = (f"{' albo '.join(added[:3])} wymienia {naming} z {len(offers)} Twoich ofert. "
                    f"{stop} w nich być brakiem, gdy zapiszesz to CV.")
    return {"lines": lines, "fresh": fresh, "note": note, "same": f"Bez zmian: {', '.join(same)}." if same else ""}


def gaps(have: set[str], offers: list[Offer], listed: list[str]) -> dict[str, Any]:
    """Technologies the person's offers name and the CV lacks, the most frequent first. `listed`: the
    CV's skills by their names, for the hint about what in it is close to a gap."""
    named: dict[str, list[int]] = {}
    for o in offers:
        must = set(o.must_skills or [])
        for n in dict.fromkeys((o.must_skills or []) + (o.nice_skills or [])):
            if n.lower() not in have and n in SKILLS:
                counts = named.setdefault(n, [0, 0])
                counts[0] += 1
                counts[1] += n in must
    top = sorted(named.items(), key=lambda kv: (-kv[1][0], -kv[1][1], kv[0]))[:GAPS_SHOWN]
    mine = set(listed)

    def close(name: str) -> str:
        near = [x for x in CLOSE_TO.get(name, ()) if x in mine][:3]
        return ", ".join(near[:-1]) + (" i " if len(near) > 1 else "") + near[-1] if near else ""

    return {"offers": len(offers), "items": [{"name": n, "offers": c[0], "required": c[1], "have": close(n)} for n, c in top]}
