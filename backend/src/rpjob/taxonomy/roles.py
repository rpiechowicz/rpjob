"""Roles, levels and cities: the portal's words mapped to ours."""

import re

#: NFJ category -> our role name. A category not listed here is not IT (sales, HR, logistics, ...)
CATEGORY_ROLE: dict[str, str] = {
    "backend": "Backend",
    "fullstack": "Fullstack",
    "frontend": "Frontend",
    "mobile": "Mobile",
    "devops": "DevOps",
    "sysAdministrator": "DevOps",
    "data": "Data",
    "businessIntelligence": "Data",
    "artificialIntelligence": "Data",
    "testing": "QA",
    "security": "Security",
    "embedded": "Embedded",
    "architecture": "Architekt",
    "projectManager": "PM",
    "productManagement": "PM",
    "agile": "PM",
    "businessAnalyst": "Analityk",
    "ux": "UX",
    "erp": "ERP",
    "support": "Support",
    "gameDev": "GameDev",
}
IT_CATEGORIES: frozenset[str] = frozenset(CATEGORY_ROLE)

#: What a title says the job is. The portals file adverts in their own drawers (JustJoin keeps business analysts
#: under "analytics" beside the data people, a Data Engineer under "python"), so a title that names the job outright
#: is believed over the drawer.
#:
#: The first three name the function, and win wherever they stand in the title: a "Mobile QA Engineer" tests, a
#: "Machine Learning Product Manager" manages, a "Penetration Tester" is Security before QA.
_FUNCTION_ROLE: tuple[tuple[str, re.Pattern[str]], ...] = tuple((role, re.compile(p, re.IGNORECASE)) for role, p in (
    ("Security", r"pentest|penetration"),
    ("QA", r"\bqa\b|\btester\w*|\btest(ing|ów)? (engineer|automation|lead|manager|analyst|architect)|\bsdet\b|quality assurance|"
           r"automation tester|in test\b|testowani"),
    ("PM", r"project (manager|lead|coordinator)|product (owner|manager)|scrum master|delivery (manager|lead)|program manager|"
           r"kierowni\w+ projekt|agile coach|\bpmo\b"),
))
#: The rest name the field, and of several the one named first is the job: a "Backend Developer with DevOps skills"
#: is Backend, a "Data Architect" Data, a "Solution Architect" an architect. Two that start at the same word
#: ("Business Intelligence Analyst") go by this order.
_FIELD_ROLE: tuple[tuple[str, re.Pattern[str]], ...] = tuple((role, re.compile(p, re.IGNORECASE)) for role, p in (
    ("Security", r"\bsecurity\b|cyber|\bsoc\b|bezpiecze[ńn]stw"),
    ("Data", r"\bdata (\w+ )?(engineer\w*|scien\w+|analy\w+|architect|developer|platform|model\w+|steward|governance|warehouse|lead)|"
             r"anality\w+ danych|\bbi\b|business intelligence|power ?bi|machine learning|big data|\betl\b|hurtowni|\bdwh\b|"
             r"\b(ai|ml|mlops|llm|genai)[\s/-]+(engineer|developer|specialist|scientist|researcher|lead)|inżynier\w* danych"),
    ("Analityk", r"\b(business|biznes\w*|systems?|\bit|product|process\w*|functional|requirements)[\s/-]+(\w+[\s/-]+)?anal(yst|ityk)|"
                 r"anality(k|czk)\w*[\s/-]+(ds\.? )?(biznes|system|it\b|proces|wymaga)|requirements engineer"),
    ("Architekt", r"archite[ck]t"),
    ("ERP", r"\bsap\b|\babap\b|\berp\b|dynamics 365|business central"),
    ("DevOps", r"dev(sec)?ops|\bsre\b|site reliability"),
    ("Fullstack", r"full[\s-]?stack"),
    ("Frontend", r"front[\s-]?end"),
    ("Backend", r"back[\s-]?end"),
    ("Mobile", r"android|\bios\b|mobile|flutter|react native"),
    ("Embedded", r"embedded|firmware|\bfpga\b"),
    ("UX", r"\bux\b|ui designer|product designer|projektant\w* (ux|ui|interfejs)"),
    ("Support", r"help ?desk|service desk|\bsupport\b|wsparci\w+ (it|technicz|użytkownik)"),
))
#: Any other analyst is one only where the drawer says nothing better: under "data" (JustJoin's "analytics") or nowhere.
#: A "DLP Analyst" filed under security stays there
_ANALYST = re.compile(r"anal(yst|ityk|ityczk)", re.IGNORECASE)
_ANALYST_FROM = ("Data", "Inne")
_BRACKETS = re.compile(r"\([^)]*\)|\[[^\]]*\]")


def title_role(title: str) -> str | None:
    """The role a title names outright, or None. What stands in brackets is an aside ("(Mobile)", "(Python)"), not the job."""
    t = _BRACKETS.sub(" ", title or "")
    for role, pattern in _FUNCTION_ROLE:
        if pattern.search(t):
            return role
    found = [(m.start(), i, role) for i, (role, pattern) in enumerate(_FIELD_ROLE) if (m := pattern.search(t))]
    return min(found)[2] if found else None


def role_of(category: str | None, title: str) -> str:
    """An offer's role: what its title names, else the portal's category."""
    by_category = CATEGORY_ROLE.get(category or "", "Inne")
    named = title_role(title)
    if named is None and by_category in _ANALYST_FROM and _ANALYST.search(_BRACKETS.sub(" ", title or "")):
        return "Analityk"
    return named or by_category

ROLES = ["Fullstack", "Frontend", "Backend", "Mobile", "DevOps", "Data", "QA", "Security",
         "Embedded", "Architekt", "PM", "Analityk", "UX", "ERP", "Support", "GameDev"]

LEVELS = ["Trainee", "Junior", "Mid", "Senior", "Expert", "Lead", "Head"]
#: Our four levels a search picks from -> the portal's seniorities they cover
LEVEL_COVERS = {
    "Junior": {"Trainee", "Junior"},
    "Mid": {"Mid"},
    "Senior": {"Senior", "Expert"},
    "Lead": {"Lead", "Head"},
}
NEIGHBOURS = {"Junior": {"Mid"}, "Mid": {"Junior", "Senior", "Expert"}, "Senior": {"Mid", "Lead"}, "Lead": {"Senior", "Expert"}}
#: The years in the trade an advert of a level is taken to ask for when it names none: the least that the adverts of
#: that level which do name them commonly ask (their lower quartile). Counted on 2026-12-17, when half of 10 276
#: adverts named years: Mid 3 (median 3), Senior 5 (5), Expert 5 (7), Lead 5 (6), Head 5.5 (8). A junior or trainee
#: advert is not guessed at: three in four junior ones name no years and half of the rest ask for one, a trainee one never
LEVEL_YEARS = {"Mid": 3, "Senior": 5, "Expert": 5, "Lead": 5, "Head": 5}

#: English and unaccented city names the portals use -> the Polish name
CITY_ALIASES: dict[str, str] = {
    "warsaw": "Warszawa", "warszawa": "Warszawa",
    "cracow": "Kraków", "krakow": "Kraków", "kraków": "Kraków",
    "wroclaw": "Wrocław", "wrocław": "Wrocław",
    "poznan": "Poznań", "poznań": "Poznań",
    "gdansk": "Gdańsk", "gdańsk": "Gdańsk",
    "lodz": "Łódź", "łódź": "Łódź",
    "bialystok": "Białystok", "rzeszow": "Rzeszów", "torun": "Toruń",
    "bielsko-biala": "Bielsko-Biała", "zielona gora": "Zielona Góra", "gliwice": "Gliwice",
}


def city_name(raw: str) -> str:
    c = " ".join(raw.split())
    return CITY_ALIASES.get(c.lower(), c)
