"""The skills dictionary: one canonical name per technology, the spellings portals use for it,
and the words portals tag offers with that are not skills at all.

Everything that compares an offer with a profile goes through canonical(): "ReactJS",
"React.js" and "react" are all React, "AWS Lambda" and "S3" count as AWS, "AI" or "Testing"
count as nothing. No model, no tokens: a dictionary and a few rules, so the result is the same
every time and can be fixed by editing this file.
"""

import json
import pathlib
import re
from functools import lru_cache
from typing import Any

from rpjob.taxonomy.added import (
    ADDED,
    ALSO,
    ALSO_NEW_AREA,
    AS_WRITTEN,
    NOISE_MORE,
    NOISE_PATTERN,
    NOT_NOISE,
    TEXT_SKIP_MORE,
)

#: canonical name -> spellings (lower case). The canonical name's own lower case is implied.
SKILLS: dict[str, tuple[str, ...]] = {
    # Frontend
    "JavaScript": ("js", "es6", "ecmascript", "javascript (es6)", "vanilla js", "javascriptem", "javascriptu", "javascripcie"),
    "TypeScript": ("ts", "typescriptem", "typescriptu", "typescripcie"),
    "React": ("reactjs", "react.js", "react js", "react 18", "react 19", "reactem", "reacta", "reakcie"),
    "React Native": ("react-native",),
    "Next.js": ("nextjs", "next", "next js"),
    "Vue.js": ("vue", "vuejs", "vue 3", "vue3", "vue.js-em", "vuem"),
    "Nuxt": ("nuxt.js", "nuxtjs", "nuxt 3", "nuxt 2"),
    "Pinia": (),
    "Vuex": (),
    "Vuetify": (),
    "Quasar": (),
    "PWA": ("progressive web app", "progressive web apps"),
    "Angular": ("angularjs", "angular 2+", "angular 17", "angular 19", "angularem", "angulara", "angularze"),
    "Svelte": ("sveltekit",),
    "Redux": ("redux toolkit", "rtk"),
    "RxJS": (),
    "NgRx": (),
    "HTML": ("html5",),
    "CSS": ("css3", "scss", "sass", "less", "styled-components", "css-in-js"),
    "Tailwind": ("tailwind css", "tailwindcss"),
    "Webpack": (),
    "Vite": (),
    "Storybook": (),
    "Pug": (),
    "Figma": (),
    "Leaflet": (),
    "Contentful": (),
    "D3.js": ("d3",),
    "Three.js": ("threejs",),
    "GoJS": (),
    "Electron": (),
    # JavaScript backend
    "Node.js": ("nodejs", "node", "node js"),
    "NestJS": ("nest.js", "nest"),
    "Express.js": ("express", "expressjs"),
    "Prisma": (),
    # Python
    "Python": ("python 3", "python3", "pythonem", "pythona", "pythonie"),
    "Django": ("django rest framework", "drf"),
    "Flask": (),
    "FastAPI": (),
    "Pydantic": (),
    "SQLAlchemy": (),
    "Alembic": (),
    "pandas": (),
    "NumPy": (),
    "pytest": (),
    "Celery": (),
    # JVM
    "Java": ("java 8", "java 11", "java 17", "java 21", "java ee", "jakarta ee", "javą", "javie", "javy", "jave"),
    "Spring": (
        "springiem",
        "springa",
        "spring boot",
        "spring framework",
        "spring mvc",
        "spring security",
        "spring data",
        "spring cloud",
        "spring integration",
    ),
    "Hibernate": ("jpa",),
    "Quarkus": (),
    "Kotlin": (),
    "Scala": (),
    "JUnit": (),
    "Maven": (),
    "Gradle": (),
    # .NET
    "C#": ("csharp",),
    ".NET": (".net core", "asp.net", "asp.net core", "dotnet", ".net 8"),
    # Other languages
    "C++": ("cpp",),
    "Go": ("golang",),
    "Rust": (),
    "PHP": ("php-em", "phpie"),
    "Laravel": (),
    "Symfony": (),
    "Ruby": (),
    "Ruby on Rails": ("rails", "ror"),
    "Elixir": (),
    # Mobile
    "Swift": ("swiftui",),
    "Objective-C": (),
    "Flutter": (),
    "Dart": (),
    "Android": (),
    "Jetpack Compose": ("jetpack", "compose multiplatform"),
    "Firebase": ("firestore",),
    "iOS": (),
    # Data stores
    "SQL": ("sql databases", "relational database", "relational databases", "rdbms"),
    "PostgreSQL": ("postgres", "postgre", "postgresql 16"),
    "PostGIS": (),
    "MinIO": (),
    "MySQL": ("mariadb",),
    "Oracle": ("oracle db", "oracle database"),
    "PL/SQL": ("plsql",),
    "MS SQL": ("mssql", "sql server", "t-sql", "tsql"),
    "SQLite": (),
    "MongoDB": ("mongo",),
    "Redis": (),
    "Elasticsearch": ("elastic search", "elk", "elk stack", "opensearch"),
    "Snowflake": (),
    "BigQuery": ("google bigquery",),
    "Databricks": (),
    # Messaging and APIs
    "Kafka": ("apache kafka",),
    "RabbitMQ": (),
    "GraphQL": (),
    "REST API": ("rest", "restful", "restful api", "restful apis", "rest apis", "restful services"),
    "gRPC": (),
    "WebSocket": ("websockets",),
    "OpenAPI": ("swagger",),
    "OAuth": ("oauth2", "oauth 2.0", "openid connect", "oidc"),
    "Keycloak": (),
    "JWT": (),
    "Microservices": ("microservice architecture", "mikroserwisy", "microservices architecture", "microservice",
                      "mikroserwis", "mikroserwisów", "mikroserwisowa"),
    # Cloud and infrastructure
    "Docker": ("dockerem", "dockera", "dockerze"),
    "Kubernetes": ("k8s", "gke", "eks", "aks", "amazon eks", "google kubernetes engine", "openshift", "kubernetesem", "kubernetesie"),
    "Helm": (),
    "Terraform": (),
    "Ansible": (),
    "AWS": (
        "amazon web services",
        "aws lambda",
        "lambda",
        "aws s3",
        "s3",
        "dynamodb",
        "aws dynamodb",
        "aws ecs",
        "ecs",
        "amazon rds",
        "amazon sqs",
        "sqs",
        "aws cdk",
        "cloudformation",
        "api gateway",
    ),
    "Azure": ("microsoft azure", "azure functions", "azure devops"),
    "GCP": ("google cloud", "google cloud platform", "pub/sub", "cloud run"),
    "Linux": ("unix", "bash", "shell", "linuxie", "linuksie", "linuxa", "linuksa", "embedded linux", "linux embedded"),
    "Git": ("github", "gitlab", "bitbucket"),
    "CI/CD": (
        "ci",
        "cd",
        "ci/cd pipelines",
        "jenkins",
        "github actions",
        "gitlab ci",
        "azure pipelines",
    ),
    "Prometheus": (),
    "Grafana": (),
    "Nginx": (),
    # Testing
    "Postman": (),
    "JMeter": ("apache jmeter",),
    "REST Assured": ("rest-assured", "restassured"),
    "Appium": (),
    "Robot Framework": (),
    "TestNG": (),
    "Cucumber": ("gherkin",),
    "SoapUI": (),
    "ISTQB": (),
    "Jest": (),
    "Vitest": (),
    "Cypress": (),
    "Playwright": (),
    "Selenium": (),
    "TDD": ("test driven development",),
    # Networks
    "Cisco": ("cisco ios", "cisco ios-xe", "cisco asa", "cisco meraki", "ios-xe"),
    "CCNA": (),
    "CCNP": (),
    "MikroTik": ("routeros",),
    "Juniper": ("junos",),
    "Fortinet": ("fortigate",),
    "Palo Alto": ("palo alto networks",),
    "VLAN": ("vlans", "vlan-y", "vlanów"),
    "OSPF": (),
    "BGP": (),
    "VPN": ("ipsec", "openvpn", "wireguard"),
    "TCP/IP": ("tcp ip", "tcp"),
    "DNS": (),
    "DHCP": (),
    "LAN/WAN": ("lan", "wan", "lan wan", "sd-wan", "wlan"),
    "Wireshark": (),
    # Systems
    "Windows Server": ("windows server 2016", "windows server 2019", "windows server 2022"),
    "Active Directory": ("ad ds", "azure ad", "entra id"),
    "VMware": ("vmware esxi", "esxi", "vsphere", "vcenter"),
    "Hyper-V": ("hyper v",),
    "Proxmox": (),
    "Zabbix": (),
    "Nagios": (),
    "PowerShell": ("powershell scripting",),
    "Microsoft 365": ("office 365", "m365", "o365", "exchange online"),
    "Intune": (),
    "SCCM": ("mecm",),
    # Security
    "SIEM": (),
    "Splunk": (),
    "Burp Suite": ("burp",),
    "Nmap": (),
    "OWASP": ("owasp top 10",),
    "Metasploit": (),
    "QRadar": (),
    # Embedded
    "STM32": (),
    "FreeRTOS": (),
    "Yocto": ("yocto project",),
    "Qt": ("qt5", "qt6", "qml"),
    "Arduino": (),
    "Raspberry Pi": (),
    # Data and AI
    "Apache Spark": ("spark", "pyspark"),
    "Airflow": ("apache airflow",),
    "dbt": (),
    "Power BI": ("powerbi",),
    "Tableau": (),
    "Machine Learning": ("ml",),
    "LLM": (
        "llms",
        "openai",
        "gpt",
        "claude",
        "anthropic",
        "langchain",
        "generative ai",
        "genai",
        "rag",
        "azure openai",
        "cloud llm",
    ),
    # Enterprise
    "SAP": ("sap fi/co", "sap fi", "sap co", "sap s/4hana", "s/4hana", "sap ecc", "sap hana", "sap mm", "sap sd", "sap erp",
            "sap bw", "sap basis"),
    "ABAP": ("sap abap",),
    "Salesforce": (),
}

#: Tags portals put on offers that are not skills: they never count for or against a match
NOISE: frozenset[str] = frozenset(
    {
        "ai",
        "testing",
        "automated testing",
        "unit testing",
        "unit tests",
        "integration test",
        "integration tests",
        "ui",
        "ux",
        "ui/ux",
        "user interface",
        "api",
        "apis",
        "cloud",
        "backend",
        "back-end",
        "frontend",
        "front-end",
        "full stack",
        "fullstack",
        "web applications",
        "web development",
        "web",
        "mobile",
        "agile",
        "scrum",
        "kanban",
        "english",
        "polish",
        "german",
        "angielski",
        "polski",
        "communication",
        "problem solving",
        "teamwork",
        "json",
        "xml",
        "http",
        "https",
        "design patterns",
        "oop",
        "solid",
        "sdlc",
        "clean code",
        "code review",
        "jira",
        "confluence",
        "adtech",
        "risk management",
        "data management",
        "data analysis",
        "data modeling",
        "data",
        "storage",
        "sso",
        "pub",
        "networking",
        "security",
        "devops",
        "it",
        "npm",
        "yarn",
        "iam",
        "scalable backend services",
        "growth frameworks",
        "pirate metrics",
        "crm",
        "a/b testing",
        "etl",
        "elt",
    }
)

#: Spellings too ambiguous to look for in running text (they are fine as tags)
_TEXT_SKIP: frozenset[str] = frozenset(
    {
        "js",
        "ts",
        "go",
        "next",
        "node",
        "nest",
        "rest",
        "express",
        "ci",
        "cd",
        "ml",
        "rag",
        "gpt",
        "claude",
        "lambda",
        "s3",
        "ecs",
        "sqs",
        "shell",
        "bash",
        "spark",
        "rails",
        "ror",
        "electron",
        "less",
        "c",
        "r",
        "dart",
        "swift",
        "ruby",
        "rust",
        "helm",
        "sap",
        "unix",
        "mongo",
        "d3",
        "cloud run",
    }
)


def _norm(name: str) -> str:
    """Lower case, no parenthetical remarks, single spaces."""
    s = re.sub(r"\([^)]*\)", " ", name.lower())
    return re.sub(r"\s+", " ", s).strip(" .,;:-")


# What the adverts' own tags added (taxonomy.added): merged in once, here
for _area, _names in ADDED.items():
    for _canon, _aliases in _names.items():
        SKILLS[_canon] = tuple(dict.fromkeys(SKILLS.get(_canon, ()) + _aliases))
for _canon, _aliases in ALSO.items():
    SKILLS[_canon] = tuple(dict.fromkeys(SKILLS.get(_canon, ()) + _aliases))
NOISE = frozenset((NOISE | NOISE_MORE) - NOT_NOISE)
_TEXT_SKIP = _TEXT_SKIP | TEXT_SKIP_MORE
_NOISE_RE = re.compile(NOISE_PATTERN, re.IGNORECASE)


@lru_cache
def _index() -> dict[str, str]:
    idx: dict[str, str] = {}
    for canon, aliases in SKILLS.items():
        for alias in aliases:
            idx[_norm(alias)] = canon
    for canon in SKILLS:  # a canonical name is never another's spelling
        idx[_norm(canon)] = canon
    return idx


# ---------- Learned from the adverts (rpjob vocab --write) ----------

LEARNED_FILE = pathlib.Path(__file__).with_name("learned.json")


@lru_cache
def _learned() -> dict[str, Any]:
    """{"names": {norm: [name, adverts naming it, looked for in text]}, "spellings": {norm: canonical}}"""
    try:
        data = json.loads(LEARNED_FILE.read_text(encoding="utf8"))
    except (OSError, ValueError):
        return {"names": {}, "spellings": {}}
    idx = _index()
    names = {k: v for k, v in (data.get("names") or {}).items() if k not in idx and k not in NOISE}
    spellings = {k: v for k, v in (data.get("spellings") or {}).items() if v in SKILLS and k not in idx}
    return {"names": names, "spellings": spellings}


def learned_name(token: str) -> str | None:
    """A name the adverts use that the dictionary does not hold, as the adverts mostly write it."""
    hit = _learned()["names"].get(_norm(token))
    return hit[0] if hit else None


def is_noise(name: str) -> bool:
    n = _norm(name)
    return n in NOISE or (n not in _index() and bool(_NOISE_RE.search(n)))


def _known(n: str) -> str | None:
    """A normalised tag -> its canonical skill: the dictionary, a version dropped ("Java 21"), a learned spelling."""
    idx = _index()
    if n in idx:
        return idx[n]
    stripped = re.sub(r"\s*\d+(\.\d+)*\+?$", "", n)  # "Java 21", "Angular 19": drop a trailing version
    if stripped != n and stripped in idx:
        return idx[stripped]
    return _learned()["spellings"].get(n)


def canonical(name: str) -> str | None:
    """The canonical skill for a portal's tag, the tag itself (tidied, or as the adverts mostly write it) if
    unknown, or None if it is noise. Unknown tags are kept: they still count, they just match only themselves."""
    n = _norm(name)
    if not n or n in NOISE:
        return None
    known = _known(n)
    if known:
        return known
    if _NOISE_RE.search(n):
        return None
    hit = _learned()["names"].get(n)
    return hit[0] if hit else name.strip()


_PARTS = re.compile(r"\s*(?:/|,|&|(?<=\s)\+(?=\s)|\band\b|\bi\b|\boraz\b)\s*")


def split_tag(name: str) -> list[str] | None:
    """A tag naming several skills at once ("HTML/CSS", "Linux / Unix", "AWS/Azure/GCP") -> those skills; None
    when it is one name or a part is not a skill we know. Only parts that are noise: an empty list."""
    n = _norm(name)
    if not n or _known(n) or n in NOISE:
        return None
    parts = [_norm(p) for p in _PARTS.split(n) if _norm(p)]
    if len(parts) < 2:
        return None
    out: list[str] = []
    for p in parts:
        k = _known(p)
        if k:
            if k not in out:
                out.append(k)
        elif not (p in NOISE or _NOISE_RE.search(p)):
            return None
    return out


def canonical_list(names: list[str]) -> list[str]:
    """Canonical skills of the tags, noise left out, each once, in the tags' order; a tag naming several skills gives each."""
    out: list[str] = []
    for name in names:
        parts = split_tag(name)
        for c in parts if parts is not None else [canonical(name)]:
            if c and c not in out:
                out.append(c)
    return out


@lru_cache
def _text_patterns() -> list[tuple[re.Pattern[str], str]]:
    pats: list[tuple[re.Pattern[str], str]] = []
    for alias, canon in _index().items():
        if alias in _TEXT_SKIP or len(alias) < 2:
            continue
        body = re.escape(alias).replace(r"\ ", r"\s+")
        # After a slash too: "PostgreSQL/PostGIS", "HTML/CSS", "React/Redux" (links are masked first)
        pats.append((re.compile(rf"(?<![\w.+#-]){body}(?![\w+#])", re.IGNORECASE), canon))
    # A name that starts with a dot (".NET") loses it to _norm: matched as written
    for canon in SKILLS:
        if canon.startswith("."):
            pats.append((re.compile(rf"(?<![\w.]){re.escape(canon)}(?![\w+#])", re.IGNORECASE), canon))
    # Acronyms and products that are plain words otherwise: only written exactly so ("PM", "SAFe", "Excel")
    for written, canon in AS_WRITTEN.items():
        pats.append((re.compile(rf"(?<![\w.+#/&-]){re.escape(written)}(?![\w+#&'’-])"), canon))
    # longest first, so "react native" wins over "react"
    pats.sort(key=lambda p: -len(p[0].pattern))
    return pats


@lru_cache
def _learned_text() -> re.Pattern[str] | None:
    """The learned names worth looking for in sentences: named by five adverts or more, and either several words or
    written like a product ("TestRail", "SonarQube", "XGBoost"), never a plain lower-case word."""
    names = [v[0] for v in _learned()["names"].values() if v[2]]
    if not names:
        return None
    body = "|".join(re.escape(n).replace(r"\ ", r"\s+") for n in sorted(names, key=len, reverse=True))
    return re.compile(rf"(?<![\w.+#/-])(?:{body})(?![\w+#])")


#: Links: "github.com/user/react-app" names no skill. Blanked out, the same length, before matching.
_LINK = re.compile(
    r"(?:https?://|www\.)\S+|\b(?:[\w-]+\.)+(?:com|pl|io|app|dev|org|eu|me|co|ai|gg|so|xyz|info|tech)/\S*",
    re.IGNORECASE,
)


def find_spans(text: str) -> list[tuple[int, int, str]]:
    """Where skills are named in free text: (start, end, canonical), longest match first, no
    overlaps, in text order."""
    if not text:
        return []
    plain = _LINK.sub(lambda m: " " * len(m.group()), text)
    found: list[tuple[int, int, str]] = []
    for pat, canon in _text_patterns():
        for m in pat.finditer(plain):
            if any(a < m.end() and m.start() < b for a, b, _ in found):
                continue
            found.append((m.start(), m.end(), canon))
    return sorted(found)


def find_learned(text: str, taken: list[tuple[int, int, str]]) -> list[tuple[int, int, str]]:
    """Learned names (the adverts' own, rpjob vocab) in free text, where no dictionary find is: (start, end, name)."""
    pat = _learned_text()
    if pat is None or not text:
        return []
    plain = _LINK.sub(lambda m: " " * len(m.group()), text)
    out: list[tuple[int, int, str]] = []
    for m in pat.finditer(plain):
        if not any(a < m.end() and m.start() < b for a, b, _ in taken):
            name = learned_name(m.group(0))
            if name:
                out.append((m.start(), m.end(), name))
    return out


def find_in_text(text: str) -> list[str]:
    """Canonical skills named in free text (requirements, tasks), each once, in order found."""
    out: list[str] = []
    for _, _, canon in find_spans(text):
        if canon not in out:
            out.append(canon)
    return out


#: The areas the analysis groups skills by. Every skill is in exactly one (a test checks).
GROUPS: dict[str, tuple[str, ...]] = {
    "frontend": ("JavaScript", "TypeScript", "React", "Next.js", "Vue.js", "Nuxt", "Pinia", "Vuex", "Vuetify", "Quasar", "PWA",
                 "Angular", "Svelte", "Redux", "RxJS", "NgRx", "HTML", "CSS", "Tailwind", "Webpack", "Vite", "Storybook", "Pug",
                 "Leaflet", "Contentful", "D3.js", "Three.js", "GoJS", "Electron"),
    "backend": ("Node.js", "NestJS", "Express.js", "Prisma", "Python", "Django", "Flask", "FastAPI", "Pydantic", "SQLAlchemy",
                "Alembic", "Celery", "Java", "Spring", "Hibernate", "Quarkus", "Kotlin", "Scala", "Maven", "Gradle", "C#", ".NET",
                "C++", "Go", "Rust", "PHP", "Laravel", "Symfony", "Ruby", "Ruby on Rails", "Elixir"),
    "api": ("REST API", "GraphQL", "OpenAPI", "gRPC", "WebSocket", "Microservices", "Kafka", "RabbitMQ", "OAuth", "Keycloak", "JWT"),
    "data": ("SQL", "PostgreSQL", "PostGIS", "MySQL", "MongoDB", "Redis", "Elasticsearch", "MinIO", "Oracle", "PL/SQL", "MS SQL",
             "SQLite", "Snowflake", "BigQuery", "Databricks"),
    "cloud": ("Docker", "Kubernetes", "Helm", "Terraform", "Ansible", "AWS", "Azure", "GCP", "Linux", "CI/CD", "Prometheus",
              "Grafana", "Nginx"),
    "testing": ("Jest", "Vitest", "Cypress", "Playwright", "Selenium", "TDD", "pytest", "JUnit", "Postman", "JMeter", "REST Assured", "Appium",
                "Robot Framework", "TestNG", "Cucumber", "SoapUI", "ISTQB"),
    "mobile": ("React Native", "Swift", "Objective-C", "Flutter", "Dart", "Android", "iOS", "Jetpack Compose", "Firebase"),
    "ai": ("pandas", "NumPy", "Apache Spark", "Airflow", "dbt", "Power BI", "Tableau", "Machine Learning", "LLM"),
    "tools": ("Git", "Figma"),
    "network": ("Cisco", "CCNA", "CCNP", "MikroTik", "Juniper", "Fortinet", "Palo Alto", "VLAN", "OSPF", "BGP", "VPN", "TCP/IP", "DNS", "DHCP",
                "LAN/WAN", "Wireshark"),
    "infra": ("Windows Server", "Active Directory", "VMware", "Hyper-V", "Proxmox", "Zabbix", "Nagios", "PowerShell", "Microsoft 365",
              "Intune", "SCCM"),
    "security": ("SIEM", "Splunk", "Burp Suite", "Nmap", "OWASP", "Metasploit", "QRadar"),
    "embedded": ("STM32", "FreeRTOS", "Yocto", "Qt", "Arduino", "Raspberry Pi"),
    "erp": ("SAP", "ABAP", "Salesforce"),
}
for _area, _names in ADDED.items():
    GROUPS[_area] = tuple(dict.fromkeys(GROUPS.get(_area, ()) + tuple(_names)))
for _canon, _area in ALSO_NEW_AREA.items():
    GROUPS[_area] = tuple(dict.fromkeys(GROUPS.get(_area, ()) + (_canon,)))
_GROUP_OF = {name: g for g, names in GROUPS.items() for name in names}


def group_of(name: str) -> str:
    """The area a canonical skill belongs to ("Vue.js" -> "frontend"); "other" for one not grouped yet."""
    return _GROUP_OF.get(name, "other")
