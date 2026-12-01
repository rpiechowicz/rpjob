"""Six more synthetic CVs, made after the rules were tuned on the first nine: what the rules have not seen."""
import json
import pathlib

from docx import Document
from fpdf import FPDF

OUT = pathlib.Path(__file__).parent
FONT = "C:/Windows/Fonts/arial.ttf"
EXP = json.loads((OUT / "expected.json").read_text(encoding="utf8"))


def pdf(name: str, rows: list) -> None:
    """str: a line; ("L", text, dates): text left, dates right-aligned on the same row."""
    doc = FPDF(format="A4")
    doc.add_font("A", "", FONT)
    doc.set_auto_page_break(True, 15)
    doc.add_page()
    doc.set_font("A", "", 10.5)
    for r in rows:
        if isinstance(r, tuple):
            _, text, dates = r
            y = doc.get_y()
            doc.set_xy(15, y)
            doc.cell(140, 6, text)
            doc.set_xy(155, y)
            doc.cell(40, 6, dates, align="R")
            doc.ln(6)
        else:
            doc.set_x(15)
            doc.multi_cell(180, 6, r)
    doc.output(str(OUT / name))


# h1: company first, role under it, dates under that; "WORK EXPERIENCE"; mm/yyyy
pdf("h1_company_first.pdf", [
    "Lukas Brown", "Backend Engineer · Remote · lukas.b@example.com",
    "WORK EXPERIENCE",
    "Acme Corp", "Senior Backend Engineer", "03/2020 – 06/2023", "Go and gRPC services on Google Cloud; Redis caching; Kubernetes.",
    "Initech", "Backend Developer", "01/2017 – 02/2020", "PHP and Symfony REST APIs with MySQL.",
    "EDUCATION", "University of Edinburgh, BSc Informatics, 2013 – 2016",
    "SKILLS", "Go, gRPC, GCP, Redis, Kubernetes, PHP, Symfony, MySQL",
])
EXP["h1_company_first.pdf"] = {
    "name": "Lukas Brown", "city": None, "level": "Senior",
    "positions": [["Senior Backend Engineer", "Acme Corp", 40], ["Backend Developer", "Initech", 38]],
    "skills": {"Go": 40, "gRPC": 40, "GCP": 40, "Redis": 40, "PHP": 38, "Symfony": 38, "MySQL": 38},
    "languages": {},
}

# h2: positions as bullets, date first; "w firmie"; a heading with a colon
pdf("h2_bullets_pl.pdf", [
    "Marek Lis", "Programista Java", "Lublin, marek.lis@example.com",
    "Doświadczenie zawodowe:",
    "• 2020 – obecnie – Senior Java Developer w firmie Asseco Data Systems",
    "Mikroserwisy w Spring Boot, Kafka, PostgreSQL.",
    "• 2016-2019 – Programista Java w firmie Sygnity S.A.",
    "Systemy w Java EE i Oracle.",
    "Wykształcenie:", "• 2011-2016 – Politechnika Lubelska, informatyka",
    "Języki: angielski (B2)",
])
EXP["h2_bullets_pl.pdf"] = {
    "name": "Marek Lis", "city": "Lublin", "level": "Senior",
    "positions": [["Senior Java Developer", "Asseco Data Systems", 83], ["Programista Java", "Sygnity", 48]],
    "skills": {"Java": 131, "Spring": 83, "Kafka": 83, "PostgreSQL": 83, "Oracle": 48},
    "languages": {"en": "B2"},
}


# h3: DOCX in a two-column table: sidebar cell, main cell
def h3() -> None:
    d = Document()
    t = d.add_table(rows=1, cols=2)
    left, right = t.rows[0].cells
    left.text = "Kontakt"
    for x in ("ewa.nowicka@example.com", "Gdynia", "Umiejętności", "Kotlin", "Android", "Jetpack", "Firebase", "Języki", "angielski – C1"):
        left.add_paragraph(x)
    right.text = "Ewa Nowicka"
    for x in ("Android Developer", "Doświadczenie", "Android Developer | Tidio | Gdańsk", "05.2021 – obecnie",
              "Aplikacja mobilna w Kotlin z Firebase.", "Junior Android Developer | Spartez", "07.2019 – 04.2021",
              "Aplikacje w Java i Kotlin na Androida."):
        right.add_paragraph(x)
    d.save(OUT / "h3_table_cols.docx")


h3()
EXP["h3_table_cols.docx"] = {
    "name": "Ewa Nowicka", "city": "Gdynia", "level": "Senior",
    "positions": [["Android Developer", "Tidio", 67], ["Junior Android Developer", "Spartez", 22]],
    "skills": {"Kotlin": 89, "Firebase": 67},
    "languages": {"en": "C1"},
}

# h4: dates right-aligned on the title's row, "Company — Role"
pdf("h4_right_dates.pdf", [
    "Joanna Krawczyk", "UX/UI Designer", "Kraków · joanna.k@example.com",
    "Experience",
    ("L", "Lead Product Designer — Brainly", "Sep 2022 – Present"),
    "Design system in Figma; research and prototyping for the mobile app.",
    ("L", "UX Designer — Software House XYZ", "Feb 2019 – Aug 2022"),
    "Wireframes and prototypes in Figma and Sketch; usability testing.",
    "Languages", "English – fluent", "Polish – native",
])
EXP["h4_right_dates.pdf"] = {
    "name": "Joanna Krawczyk", "city": "Kraków", "level": "Lead",
    "positions": [["Lead Product Designer", "Brainly", 51], ["UX Designer", "Software House XYZ", 43]],
    "skills": {"Figma": 94},
    "languages": {"en": "C1", "pl": "ojczysty"},
}

# h5: "June 2018 to Present", role and company on separate lines above the dates
pdf("h5_to_present.pdf", [
    "Daniel Smith", "DevOps Engineer", "daniel.smith@example.com",
    "Professional Experience",
    "Senior DevOps Engineer", "ING Tech Poland", "June 2018 to Present", "Warsaw",
    "Terraform and Ansible on AWS; Jenkins pipelines; Prometheus and Grafana monitoring.",
    "System Administrator", "Netia", "March 2015 to May 2018", "Linux servers, Bash scripting, Nagios.",
])
EXP["h5_to_present.pdf"] = {
    "name": "Daniel Smith", "city": "Warszawa", "level": "Senior",
    "positions": [["Senior DevOps Engineer", "ING Tech Poland", 102], ["System Administrator", "Netia", 39]],
    "skills": {"Terraform": 102, "Ansible": 102, "AWS": 102, "Prometheus": 102, "Linux": 141},
    "languages": {},
}


# h6: DOCX Polish with "od 2019" open range and a "Stanowisko:" / "Firma:" form
def h6() -> None:
    d = Document()
    for x in ("Kamil Wróbel", "Analityk danych · Szczecin", "Doświadczenie",
              "Firma: PKO BP", "Stanowisko: Analityk danych", "Okres: od 03.2019",
              "Raporty w Power BI i SQL, modele w Python (pandas).",
              "Firma: Orange", "Stanowisko: Młodszy analityk", "Okres: 09.2016 – 02.2019", "Analizy w Excel i SQL.",
              "Języki", "angielski – B2"):
        d.add_paragraph(x)
    d.save(OUT / "h6_form_fields.docx")


h6()
EXP["h6_form_fields.docx"] = {
    "name": "Kamil Wróbel", "city": "Szczecin", "level": "Senior",
    "positions": [["Analityk danych", "PKO BP", 93], ["Młodszy analityk", "Orange", 30]],
    "skills": {"Power BI": 93, "SQL": 123, "Python": 93, "pandas": 93},
    "languages": {"en": "B2"},
}

(OUT / "expected.json").write_text(json.dumps(EXP, ensure_ascii=False, indent=1), encoding="utf8")
print("holdout added:", [k for k in EXP if k.startswith("h")])
