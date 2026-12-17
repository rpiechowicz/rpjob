"""Synthetic CVs (made-up people, no real data) for what a CV says besides positions and skills: a project inside a
position, a skill rated by the person, what they only learn, certificates, a job outside IT, the degree, the team,
the contract, a promotion, a link behind its text, a heading no dictionary knows (set in heading type). What a correct
reading gives is in tests/test_cv_facts.py. Run with the backend's venv; it does not touch expected.json."""
import pathlib

from docx import Document
from docx.opc.constants import RELATIONSHIP_TYPE as RT
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from fpdf import FPDF

OUT = pathlib.Path(__file__).parent
FONT = "C:/Windows/Fonts/arial.ttf"
FONT_B = "C:/Windows/Fonts/arialbd.ttf"


def pdf(name: str, lines: list[tuple[str, str] | str]) -> None:
    """Lines with a style: "h" a heading (bold, larger), "b" bold, "link:<url>" a line whose last word links to the url."""
    doc = FPDF(format="A4")
    doc.add_font("A", "", FONT)
    doc.add_font("A", "B", FONT_B)
    doc.set_auto_page_break(True, 15)
    doc.add_page()
    for item in lines:
        text, style = (item, "") if isinstance(item, str) else item
        doc.set_x(15)
        if style.startswith("link:"):
            head, word = text.rsplit(" ", 1)
            doc.set_font("A", "", 10.5)
            doc.cell(doc.get_string_width(head + " "), 6, head + " ")
            doc.cell(doc.get_string_width(word), 6, word, link=style[5:])
            doc.ln(6)
            continue
        doc.set_font("A", "B" if style in ("h", "b") else "", 13 if style == "h" else 10.5)
        doc.multi_cell(180, 6, text)
    doc.output(str(OUT / name))


def docx_link(paragraph, text: str, url: str) -> None:
    """A hyperlink run: the page shows `text`, the address sits in the document's relationships."""
    r_id = paragraph.part.relate_to(url, RT.HYPERLINK, is_external=True)
    link = OxmlElement("w:hyperlink")
    link.set(qn("r:id"), r_id)
    run = OxmlElement("w:r")
    t = OxmlElement("w:t")
    t.text = text
    run.append(t)
    link.append(run)
    paragraph._p.append(link)


# 1. A business analyst: a project with its own dates inside the position, ratings beside the skills, what she learns,
# certificates, eight years in IT after seven in a shop, a promotion in the same bank, B2B, the GitHub address only
# behind the word "GitHub", two headings no dictionary knows ("Toolbox", a list of tools; "Hackathony")
pdf("facts_ba_pl.pdf", [
    ("Ewa Przykładowa", "h"), "Senior Business Analyst",
    ("Warszawa · ewa.przykladowa@example.com · GitHub", "link:https://github.com/ewa-przykladowa"),
    ("O MNIE", "h"),
    "Analityczka biznesowa z 6 lat doświadczenia w BPMN i UML. Obecnie uczę się Pythona.",
    ("DOŚWIADCZENIE", "h"),
    ("Senior Business Analyst | PKO Bank Polski | B2B | 03.2021 – obecnie", "b"),
    "Projekt: bankowość mobilna | 03.2022 – 12.2023",
    "• Zbieranie wymagań i modele procesów w BPMN, dokumentacja w Enterprise Architect.",
    "• Prowadziłam zespół 6 analityków.",
    ("Business Analyst | PKO Bank Polski | 01.2019 – 02.2021", "b"),
    "• Specyfikacje w Confluence, user stories w Jira, testy akceptacyjne z biznesem.",
    ("Kierownik sklepu | Biedronka | 01.2012 – 12.2018", "b"),
    "• Zarządzanie zespołem 12 osób, grafik i raporty w Excel.",
    ("UMIEJĘTNOŚCI", "h"),
    "BPMN – zaawansowany, UML (4 lata), SQL 2/5, Camunda, Signavio, Bizagi",
    "W trakcie nauki:",
    "Rust, Go",
    ("Toolbox", "h"),
    "Lucidchart, Balsamiq, Miro",
    ("CERTYFIKATY", "h"),
    "IIBA ECBA (2020), Professional Scrum Master I",
    ("Hackathony", "h"),
    "Prototyp aplikacji dla seniorów zbudowany w zespole w 48 godzin.",
    ("EDUKACJA", "h"),
    "Uniwersytet Ekonomiczny w Krakowie, magister, kierunek: Informatyka i Ekonometria, 2007 – 2012",
    ("JĘZYKI", "h"),
    "angielski C1",
])


# 2. A QA engineer in Word: titles that say the work (automation now, manual before), a bank and a telecom, a contract,
# a team led, stars beside the skills, what he learns, ISTQB, the LinkedIn address only behind its word, a heading in
# Word's heading style no dictionary knows ("Hackathons")
def docx_qa() -> None:
    d = Document()
    d.add_paragraph().add_run("Tom Example").bold = True
    d.add_paragraph("QA Automation Engineer")
    p = d.add_paragraph("Gdańsk · tom.example@example.com · ")
    docx_link(p, "LinkedIn", "https://www.linkedin.com/in/tom-example-qa")
    for head, body in (
        ("Summary", ["QA engineer with 5+ years of experience with Selenium and Java. Currently learning Rust."]),
        ("Experience", ["QA Automation Engineer | Nordea | Contract | Jun 2022 – Present",
                        "• Built a Playwright test framework in TypeScript for the mobile banking app.",
                        "• Led a team of 4 testers.",
                        "Manual Tester | Orange Polska | Mar 2019 – May 2022",
                        "• Test cases in TestRail, API tests in Postman."]),
        ("Skills", ["Selenium ●●●●○, Cypress ●●○○○, Postman, k6, Gatling"]),
        ("Certifications", ["ISTQB Foundation Level (2019)"]),
        ("Hackathons", ["Won second place at a fintech hackathon with a team of four."]),
        ("Education", ["Gdańsk University of Technology, BSc Computer Science, 2015 – 2019"]),
        ("Languages", ["English C1, Polish native"]),
    ):
        d.add_heading(head, level=1)
        for line in body:
            d.add_paragraph(line)
    d.save(str(OUT / "facts_qa_en.docx"))


docx_qa()

# 3. A developer after another career: a title that names no role (the stack says Frontend), four years in IT after
# eight as a waiter (the level from the years in IT), a course in the courses section, a technical school
pdf("facts_dev_pl.pdf", [
    ("Piotr Wzorcowy", "h"), "Programista", "Poznań · piotr.wzorcowy@example.com",
    ("DOŚWIADCZENIE", "h"),
    ("Programista | Software House Sp. z o.o. | 04.2023 – obecnie", "b"),
    "• Aplikacje w Vue.js, Nuxt i TypeScript; testy w Vitest.",
    ("Kelner | Restauracja Pod Lipą | 06.2015 – 03.2023", "b"),
    "• Obsługa gości i rozliczenia zmian.",
    ("UMIEJĘTNOŚCI", "h"),
    "Vue.js, Nuxt, Pinia, TypeScript, Tailwind",
    ("KURSY", "h"),
    "Kurs React – Udemy",
    ("EDUKACJA", "h"),
    "Technikum Informatyczne w Poznaniu, technik informatyk, 2011 – 2015",
])
