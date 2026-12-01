"""Roles, levels and cities: the portal's words mapped to ours."""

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
