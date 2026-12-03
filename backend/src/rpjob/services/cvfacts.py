"""What a CV says besides positions and technologies, read by rules: how the person rates a skill, what they are
only learning, certificates, education, team size, the form of contract, links. Pure functions over text, so
each rule can be tested on its own; services.cv calls them while it reads.
"""

import re
import unicodedata
from typing import Any

# ---------- How the person rates a skill ----------

#: Words a CV rates a skill with -> one of three levels
_RATE_WORDS: tuple[tuple[str, re.Pattern[str]], ...] = (
    ("advanced", re.compile(r"\b(expert\w*|ekspert\w*|advanced|zaawansowan\w*|bieg[lł]\w*|very good|bardzo dobr\w*|excellent"
                            r"|proficient|mastery|senior)\b", re.I)),
    ("good", re.compile(r"\b(good|dobr[aey]\w*|intermediate|[sś]rednio\w*|solid|working knowledge|regular|komercyjn\w*)\b", re.I)),
    ("basic", re.compile(r"\b(basic\w*|podstaw\w*|beginner|pocz[aą]tkuj\w*|elementar\w*|familiar|junior|troch[eę]|some)\b", re.I)),
)
#: "(5 lat)", "– 3 years", "2+ yrs", "4y"
_RATE_YEARS = re.compile(r"(\d{1,2}(?:[.,]5)?)\s*\+?\s*(?:years?|yrs?|y\b|lat[a]?\b|rok\w*|l\.)", re.I)
#: "★★★★☆", "●●●○○", "■■■□□", "4/5", "80%"
_STARS = re.compile(r"([★●■◆⬤]+)([☆○□◇◯]*)")
_OUT_OF = re.compile(r"\b([1-5])\s*/\s*5\b|\b(\d{1,3})\s*%")


def rating_of(text: str) -> dict[str, Any] | None:
    """What a piece of text beside a skill says of it: {"level": advanced|good|basic, "months": N} (either may be missing)."""
    out: dict[str, Any] = {}
    m = _RATE_YEARS.search(text)
    if m:
        years = float(m.group(1).replace(",", "."))
        if 0 < years <= 40:
            out["months"] = round(years * 12)
    stars = _STARS.search(text)
    if stars:
        full, total = len(stars.group(1)), len(stars.group(1)) + len(stars.group(2))
        share = full / total if total >= 3 else None
        if share is not None:
            out["level"] = "advanced" if share >= 0.75 else "good" if share >= 0.45 else "basic"
    if "level" not in out:
        m2 = _OUT_OF.search(text)
        if m2:
            share = int(m2.group(1)) / 5 if m2.group(1) else int(m2.group(2)) / 100
            out["level"] = "advanced" if share >= 0.75 else "good" if share >= 0.45 else "basic"
    if "level" not in out:
        for level, pat in _RATE_WORDS:
            if pat.search(text):
                out["level"] = level
                break
    return out or None


#: A label that rates what follows it: "Zaawansowany:", "Basic knowledge:", a line "Podstawowe" over a list
RATE_LABEL = re.compile(r"^\s*(?:(?:very good|bardzo dobr\w*|advanced|zaawansowan\w*|expert\w*|ekspert\w*|bieg[lł]\w*|dobr\w*|good"
                        r"|intermediate|[sś]rednio\w*|basic\w*|podstaw\w*|beginner|familiar(?: with)?)\s*"
                        r"(?:knowledge|level|znajomo[sś][cć]|poziom|w stopniu \w+)?)\s*(?::|$)", re.I)


# ---------- What the person is only learning ----------

#: From such words to the end of the clause, the skills named are being learned, not known
LEARNING = re.compile(
    r"(currently learning|now learning|i am learning|i'm learning|learning:|self[- ]learning|want to learn|plan(?:ning)? to learn"
    r"|would like to learn|hope to learn|interested in|exploring|in progress:|chc[eę] (?:si[eę] )?(?:nauczy[cć]|pozna[cć]|rozwija[cć])"
    r"|ucz[eę] si[eę]|w trakcie nauki|obecnie poznaj[eę]|poznaj[eę]|planuj[eę] (?:nauk[eę]|pozna[cć]|nauczy[cć])"
    r"|zamierzam (?:si[eę] )?nauczy[cć]"
    r"|interesuj[eę] si[eę]|zainteresowan\w* (?:technologi\w*|tematyk\w*)?|no experience (?:with|in)|bez do[sś]wiadczenia (?:w|z)"
    r"|nie znam|learning goals?|cele rozwojowe|next to learn|do nauki)",
    re.I,
)


def learning_spans(text: str) -> list[tuple[int, int]]:
    """Where in a line the skills named are only being learned: from the phrase to the end of its clause."""
    out = []
    for m in LEARNING.finditer(text):
        end = len(text)
        stop = re.search(r"[.;!?]|\s(?:but|ale|a|while|whereas)\s", text[m.end():])
        if stop:
            end = m.end() + stop.start()
        out.append((m.start(), end))
    return out


# ---------- Certificates ----------

#: (pattern, name, skills it shows): the codes and names IT certificates are written with
CERTS: tuple[tuple[re.Pattern[str], str, tuple[str, ...]], ...] = tuple((re.compile(p, re.I), n, s) for p, n, s in (
    (r"\baz-?900\b|azure fundamentals", "Azure Fundamentals (AZ-900)", ("Azure",)),
    (r"\baz-?104\b|azure administrator", "Azure Administrator (AZ-104)", ("Azure",)),
    (r"\baz-?204\b|azure developer", "Azure Developer (AZ-204)", ("Azure",)),
    (r"\baz-?305\b|azure solutions architect", "Azure Solutions Architect (AZ-305)", ("Azure", "Cloud Architecture")),
    (r"\baz-?400\b|azure devops engineer", "Azure DevOps Engineer (AZ-400)", ("Azure", "CI/CD")),
    (r"\baz-?500\b|azure security engineer", "Azure Security Engineer (AZ-500)", ("Azure", "Cloud Security")),
    (r"\bdp-?203\b|azure data engineer", "Azure Data Engineer (DP-203)", ("Azure", "ETL")),
    (r"\bdp-?900\b|azure data fundamentals", "Azure Data Fundamentals (DP-900)", ("Azure",)),
    (r"\bdp-?600\b|fabric analytics engineer", "Fabric Analytics Engineer (DP-600)", ("Microsoft Fabric",)),
    (r"\bai-?102\b|azure ai engineer", "Azure AI Engineer (AI-102)", ("Azure", "LLM")),
    (r"\bai-?900\b|azure ai fundamentals", "Azure AI Fundamentals (AI-900)", ("Azure",)),
    (r"\bpl-?300\b|power bi data analyst", "Power BI Data Analyst (PL-300)", ("Power BI",)),
    (r"\bsc-?(?:200|300|900)\b", "Microsoft Security (SC)", ("Microsoft Defender",)),
    (r"aws certified solutions architect|\bsaa-c0\d\b|\bsap-c0\d\b", "AWS Solutions Architect", ("AWS", "Cloud Architecture")),
    (r"aws certified developer|\bdva-c0\d\b", "AWS Developer", ("AWS",)),
    (r"aws certified sysops|\bsoa-c0\d\b", "AWS SysOps Administrator", ("AWS",)),
    (r"aws certified devops|\bdop-c0\d\b", "AWS DevOps Engineer", ("AWS", "CI/CD")),
    (r"aws certified cloud practitioner|\bclf-c0\d\b", "AWS Cloud Practitioner", ("AWS",)),
    (r"aws certified (?:security|data engineer|machine learning|database|advanced networking)", "AWS Specialty", ("AWS",)),
    (r"google (?:cloud )?(?:certified )?(?:associate cloud engineer|professional cloud \w+|professional data engineer)", "Google Cloud",
     ("GCP",)),
    (r"\bckad\b|certified kubernetes application developer", "CKAD", ("Kubernetes",)),
    (r"\bcka\b|certified kubernetes administrator", "CKA", ("Kubernetes",)),
    (r"\bcks\b|certified kubernetes security", "CKS", ("Kubernetes",)),
    (r"terraform associate|hashicorp certified", "HashiCorp Terraform Associate", ("Terraform",)),
    (r"\bistqb\b|\bctfl\b|\bctal\b", "ISTQB", ("ISTQB",)),
    (r"\bprince ?2\b", "PRINCE2", ("PRINCE2",)),
    (r"\bpmp\b|project management professional", "PMP", ("PMP",)),
    (r"\bcapm\b", "CAPM", ("Project Management",)),
    (r"\bipma\b", "IPMA", ("IPMA",)),
    (r"\bpsm ?(?:i{1,3}|[123])?\b|professional scrum master", "Professional Scrum Master", ("Scrum Master",)),
    (r"\bcsm\b|certified scrummaster|certified scrum master", "Certified ScrumMaster", ("Scrum Master",)),
    (r"\bpspo\b|\bcspo\b|scrum product owner", "Scrum Product Owner", ("Product Management",)),
    (r"\bitil\b", "ITIL", ("ITIL",)),
    (r"\bccna\b", "CCNA", ("CCNA",)),
    (r"\bccnp\b", "CCNP", ("CCNP",)),
    (r"\bccie\b", "CCIE", ("Cisco",)),
    (r"comptia a\+", "CompTIA A+", ("IT Support",)),
    (r"comptia network\+", "CompTIA Network+", ("LAN/WAN",)),
    (r"comptia security\+", "CompTIA Security+", ("Network Security",)),
    (r"comptia (?:cysa|pentest)\+", "CompTIA CySA+/PenTest+", ("Penetration Testing",)),
    (r"\bcissp\b", "CISSP", ("CISSP",)),
    (r"\bcism\b", "CISM", ("CISM",)),
    (r"\bcisa\b", "CISA", ("CISA",)),
    (r"\bceh\b|certified ethical hacker", "CEH", ("Penetration Testing",)),
    (r"\boscp\b|\bejpt\b|\boswe\b", "Offensive Security", ("Penetration Testing",)),
    (r"oracle certified (?:professional|associate)[^,;\n]*java|\bocpjp\b|\bocp\b[^,;\n]*java|java se \d+ (?:developer|programmer)",
     "Oracle Java (OCA/OCP)", ("Java",)),
    (r"salesforce certified", "Salesforce Certified", ("Salesforce",)),
    (r"sap certified", "SAP Certified", ("SAP",)),
    (r"\bireb\b|\bcpre\b", "IREB CPRE", ("Requirements Analysis",)),
    (r"\becba\b|\bccba\b|\bcbap\b|\biiba\b", "IIBA", ("Business Analysis",)),
    (r"\bocebs?\b", "OCEB (BPMN)", ("BPMN",)),
    (r"\btogaf\b", "TOGAF", ("TOGAF",)),
    (r"databricks certified", "Databricks Certified", ("Databricks",)),
    (r"snowpro", "SnowPro", ("Snowflake",)),
    (r"\brhcsa\b|\brhce\b|\blpic\b|linux foundation certified", "Linux", ("Linux",)),
    (r"\bmcsa\b|\bmcse\b", "MCSA/MCSE", ("Windows Server",)),
    (r"\bvcp\b|vmware certified", "VMware VCP", ("VMware",)),
    (r"\bnse ?[1-8]\b|fortinet certified", "Fortinet NSE", ("Fortinet",)),
    (r"\bpcnsa\b|\bpcnse\b", "Palo Alto PCNSA/PCNSE", ("Palo Alto",)),
    (r"\bsafe (?:agilist|practitioner|scrum master|\d)", "SAFe", ("SAFe",)),
    (r"google analytics (?:iq|certified|individual)", "Google Analytics", ()),
))


def certificates(lines: list[str]) -> list[dict[str, Any]]:
    """Certificates named in the lines, each once: {"name", "skills", "line": index of the line, "year"}."""
    out: list[dict[str, Any]] = []
    seen: set[str] = set()
    for k, line in enumerate(lines):
        for pat, name, skills in CERTS:
            if name in seen or not pat.search(line):
                continue
            seen.add(name)
            year = re.search(r"\b(19[89]\d|20[0-4]\d)\b", line)
            out.append({"name": name, "skills": list(skills), "line": k, "year": int(year.group(1)) if year else None})
    return out


# ---------- Education ----------

_DEGREES: tuple[tuple[str, int, re.Pattern[str]], ...] = (
    ("doktor", 5, re.compile(r"\b(ph\.?\s?d|doktor\w*|dr in[zż]|doctorate)\b", re.I)),
    ("magister", 4, re.compile(r"\b(magister\w*|mgr|master\w*|msc|m\.sc|ms\b|ma\b|studia (?:ii|drugiego) stopnia"
                               r"|uzupe[lł]niaj\w* magister\w*)", re.I)),
    ("inżynier", 3, re.compile(r"\b(in[zż]ynier\w*|in[zż]\.|engineer(?:ing)? degree|bachelor of engineering|beng)", re.I)),
    ("licencjat", 3, re.compile(r"\b(licencjat\w*|bachelor\w*|bsc|b\.sc|ba\b|studia (?:i|pierwszego) stopnia)", re.I)),
    ("studia podyplomowe", 2, re.compile(r"\b(podyplomow\w*|postgraduate)\b", re.I)),
    ("technik", 1, re.compile(r"\b(technikum|technik\b|szko[lł]a policealna)", re.I)),
)
_IT_FIELD = re.compile(r"\b(informaty\w*|informatics|computer science|computer engineering|software|oprogramowani\w*"
                       r"|teleinformaty\w*|telekomunikac\w*"
                       r"|telecommunications?|elektronik\w*|electronics|automatyk\w*|robotyk\w*|mechatroni\w*|cyberbezpiecze\w*"
                       r"|cybersecurity|data science|sztuczn\w* inteligencj\w*|artificial intelligence|matematyk\w*|mathematics"
                       r"|in[zż]ynieri\w* (?:danych|oprogramowania|system\w*)|information technology|\bit\b|ekonometri\w*"
                       r"|fizyk\w*|physics)",
                       re.I)
_FIELD_AFTER = re.compile(r"(?:kierunek|field of study|specjalno[sś][cć]|specialization|major|wydzia[lł])\s*[:\-–]?\s*"
                          r"([^,;|·\n]{3,60})", re.I)
#: "BSc Informatics", "Master of Science in Computer Science", "MSc, Data Science"
_FIELD_DEGREE = re.compile(r"\b(?:b\.?sc|m\.?sc|b\.?a|m\.?a|bachelor|master)(?:'s)?(?: of (?:science|arts|engineering))?(?: degree)?"
                           r"(?: in)?[\s,:]+([A-Z][^,;|·()\n]{2,50})")
_SCHOOL = re.compile(r"(uniwersytet|university|politechnik|polytechnic|akademi|academy|szko[lł]a|school|college|wy[zż]sz|institute|instytut"
                     r"|technikum|liceum|zesp[oó][lł] szk[oó][lł])", re.I)
_YEARS = re.compile(r"\(?\b(?:\d{1,2}[./])?(?:19|20)\d\d\b(?:\s*(?:-|–|—|do|to)\s*(?:(?:\d{1,2}[./])?(?:19|20)\d\d\b|[^\W\d_]+))?\)?")


def _school_of(line: str) -> str:
    """The school's name in a line: its part that names a school, without the dates and the degree beside it."""
    parts = [p.strip(" -–—") for p in re.split(r"[,|·]|\s[-–—]\s", _YEARS.sub(" ", line))]
    return next((re.sub(r"\s{2,}", " ", p) for p in parts if _SCHOOL.search(p)), "")
_ONGOING = re.compile(r"\b(w trakcie|obecnie|present|current(?:ly)?|ongoing|in progress|student\w*|do chwili obecnej|teraz)\b", re.I)


def education(lines: list[str], ranges: list[tuple[int, Any]]) -> dict[str, Any] | None:
    """The highest degree in the education section's lines: {"degree", "field", "it", "school", "ongoing", "end"}.
    `ranges`: (line index, (start, end or None)) of the dated lines there."""
    best: dict[str, Any] | None = None
    for k, line in enumerate(lines):
        for name, rank, pat in _DEGREES:
            if not pat.search(line):
                continue
            # The school, the field and the dates are often on the lines around the degree
            near = " · ".join(lines[max(0, k - 1):k + 2])
            field = _FIELD_AFTER.search(near) or _FIELD_DEGREE.search(line)
            field_text = field.group(1).strip() if field else ""
            if not field_text:
                it = _IT_FIELD.search(line) or _IT_FIELD.search(near)
                field_text = it.group(0) if it else ""
            school = next((_school_of(x) for x in [line] + lines[max(0, k - 1):k + 2] if _school_of(x)), "")
            dated = [r for j, r in ranges if abs(j - k) <= 1]
            end = None
            ongoing = bool(_ONGOING.search(near))
            if dated:
                start_end = dated[0]
                ongoing = ongoing or start_end[1] is None
                end = start_end[1][0] if start_end[1] else None
            cand = {"degree": name, "rank": rank, "field": field_text[:60], "it": bool(_IT_FIELD.search(near)),
                    "school": school[:80], "ongoing": ongoing, "end": end}
            if best is None or rank > best["rank"] or (rank == best["rank"] and cand["it"] and not best["it"]):
                best = cand
            break
    if best:
        best.pop("rank")
    return best


# ---------- Team size, form of contract ----------

_TEAM = re.compile(
    r"(?:team|zesp[oó][lł]\w*|grup\w*)\s+(?:of\s+|z[lł]o[zż]on\w* z\s+|li?cz[aą]c\w*\s+)?(\d{1,3})\s*(?:-|–)?\s*"
    r"(?:os[oó]b\w*|people|persons?"
    r"|developers?|engineers?|programist\w*|members?|cz[lł]onk\w*|devs?|specjalist\w*|testers?)?"
    r"|(\d{1,3})\s*(?:-|–)?\s*(?:person|osobow\w*|people|os\.)\s+(?:team|zesp[oó][lł]\w*)"
    r"|(?:led|managed|leading|managing|mentored|supervised|kierowa\w*|zarz[aą]dza\w*|prowadzi\w*|nadzorowa\w*)\s+(?:a\s+)?(?:team\s+of\s+|zesp[oó][lł]\w*\s+)?"
    r"(\d{1,3})\s*(?:developers?|engineers?|people|os[oó]b\w*|programist\w*|testers?|members?|specjalist\w*)",
    re.I,
)
_LEADS = re.compile(r"\b(led|lead|leading|managed|managing|kierowa\w*|zarz[aą]dza\w*|prowadzi\w*|lider\w*|leader\w*|mentor\w*"
                    r"|head of)\b", re.I)


def team_size(lines: list[str]) -> dict[str, Any] | None:
    """The biggest team the lines name: {"size": N, "led": whether the person led it}."""
    best: dict[str, Any] | None = None
    for line in lines:
        for m in _TEAM.finditer(line):
            n = int(next(g for g in m.groups() if g))
            if not 2 <= n <= 300:
                continue
            led = bool(_LEADS.search(line))
            if best is None or (led, n) > (best["led"], best["size"]):
                best = {"size": n, "led": led}
    return best


CONTRACT = (("b2b", re.compile(r"\b(b2b|kontrakt\w*|contract(?:or)?\b|freelanc\w*|self[- ]employed|samozatrudni\w*"
                               r"|w[lł]asn\w* dzia[lł]alno\w*|jednoosobow\w* dzia[lł]alno\w*)", re.I)),
            ("uop", re.compile(r"\b(uop|umow\w* o prac\w*|employment contract|full[- ]time employee|etat\w*)\b", re.I)),
            ("uz", re.compile(r"\b(umow\w* zleceni\w*|umow\w* o dzie[lł]o)\b", re.I)))


def contract_of(text: str) -> str | None:
    for kind, pat in CONTRACT:
        if pat.search(text):
            return kind
    return None


# ---------- Links ----------

_URL = re.compile(r"(?:https?://)?(?:www\.)?((?:github|gitlab|bitbucket)\.(?:com|org)/[\w.-]+(?:/[\w.-]+)?|linkedin\.com/in/[\w%-]+"
                  r"|stackoverflow\.com/users/\d+(?:/[\w-]+)?|behance\.net/[\w-]+|dribbble\.com/[\w-]+|medium\.com/@?[\w.-]+"
                  r"|kaggle\.com/[\w-]+|dev\.to/[\w-]+)", re.I)
LINK_KINDS = (("github", "github."), ("gitlab", "gitlab."), ("bitbucket", "bitbucket."), ("linkedin", "linkedin."),
              ("stackoverflow", "stackoverflow."), ("behance", "behance."), ("dribbble", "dribbble."), ("medium", "medium."),
              ("kaggle", "kaggle."), ("devto", "dev.to"))


def links_in(texts: list[str]) -> dict[str, str]:
    """Profiles the CV links to: {"github": "github.com/name", ...}, the first of each kind."""
    out: dict[str, str] = {}
    for t in texts:
        for m in _URL.finditer(t or ""):
            url = m.group(1).rstrip(".,)")
            kind = next((k for k, host in LINK_KINDS if host in url.lower()), None)
            if kind and kind not in out:
                out[kind] = url
    return out


#: An upload is at most 5 MB packed, but a zip can unpack to far more: the body may unpack to DOCX_BODY_MAX bytes, any
#: other part (a page header, a list of links) to DOCX_PART_MAX, and only DOCX_PARTS_MAX headers or lists are read
DOCX_BODY_MAX = 40_000_000
DOCX_PART_MAX = 1_000_000
DOCX_PARTS_MAX = 12
LINKS_MAX = 40


def docx_part(z: Any, name: str, limit: int = DOCX_PART_MAX) -> bytes:
    """One part of a DOCX (z: an open zipfile.ZipFile), refused with ValueError when it unpacks past limit; the read
    stops at limit whatever the packed data holds."""
    if z.getinfo(name).file_size > limit:
        raise ValueError("Za duży dokument")
    with z.open(name) as f:
        return f.read(limit)


def file_links(data: bytes, filename: str) -> list[str]:
    """The addresses a file's links point to (a PDF's link annotations, a DOCX's hyperlinks): a CV often shows only
    "GitHub" and keeps the address behind it."""
    out: list[str] = []
    try:
        if data[:5] == b"%PDF-" or filename.lower().endswith(".pdf"):
            import io

            from pypdf import PdfReader

            reader = PdfReader(io.BytesIO(data))
            for page in reader.pages[:6]:
                for ref in page.get("/Annots") or []:
                    annot = ref.get_object()
                    action = annot.get("/A") or {}
                    uri = action.get("/URI") if hasattr(action, "get") else None
                    if uri:
                        out.append(str(uri))
                    if len(out) >= LINKS_MAX:
                        return out
        elif data[:2] == b"PK":
            import io
            import zipfile

            from defusedxml import ElementTree as ET  # an uploaded file: no entity expansion, no external entities

            z = zipfile.ZipFile(io.BytesIO(data))
            rels = [n for n in z.namelist() if re.fullmatch(r"word/_rels/(?:document|header\d*|footer\d*)\.xml\.rels", n)]
            for name in sorted(rels, key=lambda n: (not n.startswith("word/_rels/document"), n))[:DOCX_PARTS_MAX]:
                try:
                    root = ET.fromstring(docx_part(z, name))
                except ValueError:
                    continue
                for rel in root.iter():
                    target = rel.get("Target") or ""
                    if rel.get("TargetMode") == "External" and re.match(r"https?://", target):
                        out.append(target)
                if len(out) >= LINKS_MAX:
                    break
    except Exception:
        return out[:LINKS_MAX]
    return out[:LINKS_MAX]


# ---------- Helpers ----------

def fold(s: str) -> str:
    s = s.lower().replace("ł", "l")
    return "".join(c for c in unicodedata.normalize("NFD", s) if unicodedata.category(c) != "Mn")
