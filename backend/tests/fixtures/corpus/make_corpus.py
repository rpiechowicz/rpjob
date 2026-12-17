"""Synthetic CVs (made-up people, no real data) as real PDF and DOCX files, in the layouts that break parsers,
with what a correct reading gives (expected.json). Run with the backend's venv."""
import copy
import json
import pathlib

from docx import Document
from docx.oxml import parse_xml
from docx.oxml.ns import nsdecls
from fpdf import FPDF

OUT = pathlib.Path(__file__).parent
OUT.mkdir(exist_ok=True)
FONT = "C:/Windows/Fonts/arial.ttf"
FONT_B = "C:/Windows/Fonts/arialbd.ttf"
EXPECTED: dict[str, dict] = {}


def pdf_lines(name: str, lines: list[str | tuple[str, str]], size: float = 10.5) -> None:
    """One column; a (left, right) tuple puts two texts on one row (dates beside the title)."""
    pdf = FPDF(format="A4")
    pdf.add_font("A", "", FONT)
    pdf.add_font("A", "B", FONT_B)
    pdf.set_auto_page_break(True, 15)
    pdf.add_page()
    for ln in lines:
        if isinstance(ln, tuple):
            left, right = ln
            y = pdf.get_y()
            pdf.set_font("A", "", size)
            pdf.set_xy(15, y)
            pdf.cell(48, 6, left)
            pdf.set_xy(65, y)
            pdf.cell(130, 6, right)
            pdf.ln(6)
            continue
        bold = ln.isupper() and len(ln) > 3
        pdf.set_font("A", "B" if bold else "", size + (1.5 if bold else 0))
        pdf.set_x(15)
        pdf.multi_cell(180, 6, ln)
    pdf.output(str(OUT / name))


def pdf_two_columns(name: str, left: list[str], right: list[str]) -> None:
    """A sidebar and a main column drawn row by row: the worst case for text order."""
    pdf = FPDF(format="A4")
    pdf.add_font("A", "", FONT)
    pdf.set_auto_page_break(False)
    pdf.add_page()
    pdf.set_font("A", "", 10)
    y = 18.0
    for k in range(max(len(left), len(right))):
        if k < len(left) and left[k]:
            pdf.set_xy(12, y)
            pdf.cell(52, 6, left[k])
        if k < len(right) and right[k]:
            pdf.set_xy(70, y)
            pdf.cell(130, 6, right[k])
        y += 6.4
    pdf.output(str(OUT / name))


# 1. LinkedIn export, English: the sidebar comes out first, two roles under one company, durations in brackets
pdf_lines("linkedin_en.pdf", [
    "Contact", "jan.kowalski@example.com", "www.linkedin.com/in/jan-kowalski-example (LinkedIn)",
    "Top Skills", "Spring Boot", "Kubernetes", "Microservices",
    "Languages", "English (Full Professional)", "Polish (Native or Bilingual)", "German (Elementary)",
    "Certifications", "Oracle Certified Professional Java SE 11",
    "Jan Kowalski", "Senior Software Engineer at Allegro | Java | Spring | AWS", "Warsaw, Mazowieckie, Poland",
    "Summary", "Backend engineer with 9 years of experience building high-traffic e-commerce systems in Java and Kotlin.",
    "Experience", "Allegro", "5 years 2 months",
    "Senior Software Engineer", "January 2022 - Present (4 years 11 months)", "Warsaw, Mazowieckie, Poland",
    "Design and build checkout microservices in Java 17 and Spring Boot running on Kubernetes.",
    "Introduced Kafka-based event processing and observability with Prometheus and Grafana.",
    "Software Engineer", "October 2019 - December 2021 (2 years 3 months)", "Warsaw, Mazowieckie, Poland",
    "Developed REST APIs in Java and Kotlin; migrated services from Oracle to PostgreSQL.",
    "Comarch", "Junior Java Developer", "July 2017 - September 2019 (2 years 3 months)", "Kraków, Małopolskie, Poland",
    "Maintained billing modules in Java 8, Hibernate and Oracle; wrote tests in JUnit.",
    "Education", "AGH University of Science and Technology", "Master of Science - MS, Computer Science · (2012 - 2017)",
    "Page 1 of 1",
])
EXPECTED["linkedin_en.pdf"] = {
    "name": "Jan Kowalski", "city": "Warszawa", "level": "Senior",
    "positions": [["Senior Software Engineer", "Allegro", 59], ["Software Engineer", "Allegro", 27],
                  ["Junior Java Developer", "Comarch", 27]],
    "skills": {"Java": 113, "Spring": 59, "Kubernetes": 59, "Kafka": 59, "Kotlin": 27, "PostgreSQL": 27, "Oracle": 54,
               "Hibernate": 27, "JUnit": 27},
    "languages": {"en": "C1", "pl": "ojczysty", "de": "A2"},
}

# 2. LinkedIn export, Polish
pdf_lines("linkedin_pl.pdf", [
    "Dane kontaktowe", "anna.nowak@example.com", "www.linkedin.com/in/anna-nowak-qa (LinkedIn)",
    "Najważniejsze umiejętności", "Cypress", "Testowanie API", "Selenium WebDriver",
    "Języki", "Angielski (Pełna biegłość zawodowa)", "Polski (Język ojczysty lub dwujęzyczność)",
    "Anna Nowak", "QA Automation Engineer w Luxoft", "Wrocław, Województwo dolnośląskie, Polska",
    "Podsumowanie", "Testerka automatyzująca z 6-letnim doświadczeniem w testach aplikacji webowych i API.",
    "Doświadczenie", "Luxoft", "QA Automation Engineer", "styczeń 2022 - obecnie (4 lata 11 miesięcy)",
    "Wrocław, Województwo dolnośląskie, Polska",
    "Automatyzacja testów E2E w Cypress i TypeScript, testy API w Postman i REST Assured.",
    "Testy wydajnościowe w JMeter, integracja z Jenkins.",
    "Nokia", "Tester oprogramowania", "październik 2018 - grudzień 2021 (3 lata 3 miesiące)",
    "Wrocław, Województwo dolnośląskie, Polska",
    "Testy manualne i automatyczne w Selenium z Javą, raportowanie w Jira.",
    "Wykształcenie", "Politechnika Wrocławska", "inżynier, Informatyka · (2014 - 2018)",
    "Strona 1 z 1",
])
EXPECTED["linkedin_pl.pdf"] = {
    "name": "Anna Nowak", "city": "Wrocław", "level": "Senior",
    "positions": [["QA Automation Engineer", "Luxoft", 59], ["Tester oprogramowania", "Nokia", 39]],
    "skills": {"Cypress": 59, "TypeScript": 59, "Postman": 59, "JMeter": 59, "CI/CD": 59, "Selenium": 39, "Java": 39},
    "languages": {"en": "C1", "pl": "ojczysty"},
}


# 3. Europass in DOCX: dates in the left cell, the rest in the right one; dd/mm/yyyy
def docx_europass() -> None:
    d = Document()
    d.add_paragraph("Piotr Wiśniewski")
    d.add_paragraph("Kraków, Polska | piotr.w@example.com | +48 600 000 000")
    d.add_paragraph("DOŚWIADCZENIE ZAWODOWE")
    t = d.add_table(rows=0, cols=2)
    for dates, body in [
        ("01/03/2018 – OBECNIE", ["Administrator sieci", "Orange Polska S.A.", "Kraków, Polska",
                                   "• Utrzymanie sieci LAN/WAN opartej o Cisco i MikroTik (VLAN, OSPF, BGP).",
                                   "• Administracja Windows Server i Active Directory, wirtualizacja VMware.",
                                   "• Monitoring w Zabbix."]),
        ("01/07/2015 – 28/02/2018", ["Technik IT / Helpdesk", "Computerland S.A.", "Kraków",
                                      "• Wsparcie użytkowników, konfiguracja sprzętu sieciowego Cisco.", "• Skrypty PowerShell."]),
    ]:
        row = t.add_row().cells
        row[0].text = dates
        row[1].text = body[0]
        for b in body[1:]:
            row[1].add_paragraph(b)
    d.add_paragraph("WYKSZTAŁCENIE")
    t2 = d.add_table(rows=0, cols=2)
    r = t2.add_row().cells
    r[0].text = "10/2011 – 06/2015"
    r[1].text = "Inżynier telekomunikacji"
    r[1].add_paragraph("AGH Kraków")
    d.add_paragraph("UMIEJĘTNOŚCI")
    d.add_paragraph("Sieci: Cisco IOS, MikroTik, VLAN, OSPF, BGP, VPN")
    d.add_paragraph("Systemy: Windows Server, Linux, VMware ESXi")
    d.add_paragraph("Certyfikaty: CCNA, CCNP")
    d.add_paragraph("JĘZYKI OBCE")
    t3 = d.add_table(rows=0, cols=2)
    for lang, lvl in (("Angielski", "B2"), ("Niemiecki", "A2")):
        c = t3.add_row().cells
        c[0].text, c[1].text = lang, lvl
    d.save(OUT / "europass_pl.docx")


docx_europass()
EXPECTED["europass_pl.docx"] = {
    "name": "Piotr Wiśniewski", "city": "Kraków", "level": "Senior",
    "positions": [["Administrator sieci", "Orange Polska", 105], ["Technik IT", "Computerland", 32]],
    "skills": {"Cisco": 137, "MikroTik": 105, "OSPF": 105, "BGP": 105, "Windows Server": 105, "Active Directory": 105,
               "VMware": 105, "Zabbix": 105, "PowerShell": 32},
    "languages": {"en": "B2", "de": "A2"},
}

# 4. Classic Polish CV: Roman months, dates beside the title on one row
pdf_lines("classic_pl.pdf", [
    "Tomasz Zieliński", "Senior .NET Developer", "Rzeszów · tomasz.z@example.com · +48 500 100 200",
    "PROFIL", "Programista .NET z ponad 10-letnim doświadczeniem w systemach bankowych.",
    "DOŚWIADCZENIE ZAWODOWE",
    ("III 2019 – obecnie", "Senior .NET Developer, Asseco Poland, Rzeszów"),
    "• Rozwój systemu transakcyjnego w C# i .NET 8, mikroserwisy w Azure.",
    "• Baza danych MS SQL, kolejki RabbitMQ.",
    ("IX 2016 – II 2019", ".NET Developer – Sii Polska"),
    "• Aplikacje webowe ASP.NET MVC i Angular dla klienta z branży ubezpieczeń.",
    ("2014 – 2016", "Programista C# | Infover"),
    "• Desktopowe aplikacje WPF, raporty w SQL Server.",
    "WYKSZTAŁCENIE",
    ("2009 – 2014", "Politechnika Rzeszowska, Informatyka (mgr inż.)"),
    "UMIEJĘTNOŚCI", "C#, .NET, ASP.NET, Azure, MS SQL, Angular, RabbitMQ, Docker, Git",
    "JĘZYKI", "angielski – biegły, niemiecki – podstawowy",
])
EXPECTED["classic_pl.pdf"] = {
    "name": "Tomasz Zieliński", "city": "Rzeszów", "level": "Senior",
    "positions": [["Senior .NET Developer", "Asseco Poland", 93], [".NET Developer", "Sii Polska", 30], ["Programista C#", "Infover", 36]],
    # WPF is .NET
    "skills": {"C#": 155, ".NET": 155, "Azure": 93, "MS SQL": 129, "Angular": 30, "RabbitMQ": 93},
    "languages": {"en": "C1", "de": "A2"},
}

# 5. Two columns drawn row by row: sidebar and main interleave in the text
pdf_two_columns("twocol_en.pdf", [
    "CONTACT", "maria.l@example.com", "Gdańsk, Poland", "", "SKILLS", "Python", "Apache Spark", "Airflow", "AWS", "SQL", "dbt",
    "", "LANGUAGES", "English – C1", "Polish – native",
], [
    "Maria Lewandowska", "Senior Data Engineer", "", "EXPERIENCE",
    "Senior Data Engineer — Spotify", "Jun 2021 – Present",
    "• Built batch and streaming pipelines in Python and Apache Spark on AWS.",
    "• Orchestrated workflows with Airflow; modelled data in dbt and Snowflake.",
    "Data Engineer — Nordea", "Feb 2018 – May 2021", "• ETL in Python and SQL on Oracle; reporting in Power BI.",
    "Junior BI Developer — Kainos", "Sep 2016 – Jan 2018", "• SQL reports and Tableau dashboards.",
    "EDUCATION", "Gdańsk University of Technology", "MSc Computer Science, 2011 – 2016",
])
EXPECTED["twocol_en.pdf"] = {
    "name": "Maria Lewandowska", "city": "Gdańsk", "level": "Senior",
    "positions": [["Senior Data Engineer", "Spotify", 66], ["Data Engineer", "Nordea", 40], ["Junior BI Developer", "Kainos", 17]],
    "skills": {"Python": 106, "Apache Spark": 66, "Airflow": 66, "AWS": 66, "dbt": 66, "Snowflake": 66, "SQL": 123, "Oracle": 40,
               "Power BI": 40, "Tableau": 17},  # SQL at Spotify too: dbt is SQL
    "languages": {"en": "C1", "pl": "ojczysty"},
}


# 6. Every way of writing dates; a tab between the title and the dates
def docx_dates() -> None:
    d = Document()
    d.add_paragraph("Krzysztof Wójcik")
    d.add_paragraph("Embedded Software Engineer · Łódź · k.wojcik@example.com")
    d.add_paragraph("Doświadczenie")
    for head, body in [
        ("Embedded Software Engineer, Bosch\t09.2019 – teraz", "Firmware dla sterowników w C++ na STM32 z FreeRTOS; build w Yocto."),
        ("Firmware Developer — Nokia\t2018/03 → 2019/08", "Sterowniki w C++ dla embedded Linux, testy w Python."),
        ("C++ Developer | Comarch\t2015 r. – 2018 r.", "Moduły telekomunikacyjne w C++ i Qt."),
        ("Programista | Sygnity\t1 marca 2012 – 31 grudnia 2014", "Aplikacje w C++ i Java dla energetyki."),
        ("Stażysta | ABB\tlipiec 2011 - wrzesień 2011", "Testy oprogramowania sterowników."),
    ]:
        d.add_paragraph(head)
        d.add_paragraph(body, style="List Bullet")
    d.add_paragraph("Umiejętności")
    d.add_paragraph("C++, STM32, FreeRTOS, Yocto, Linux, Python, Qt, Git")
    d.add_paragraph("Języki")
    d.add_paragraph("angielski – B2")
    d.save(OUT / "dates_mix.docx")


docx_dates()
EXPECTED["dates_mix.docx"] = {
    "name": "Krzysztof Wójcik", "city": "Łódź", "level": "Senior",
    "positions": [["Embedded Software Engineer", "Bosch", 87], ["Firmware Developer", "Nokia", 18], ["C++ Developer", "Comarch", 48],
                  ["Programista", "Sygnity", 34], ["Stażysta", "ABB", 3]],
    "skills": {"C++": 177, "STM32": 87, "FreeRTOS": 87, "Yocto": 87, "Qt": 48},
    "languages": {"en": "B2"},
}

# 7. No section headings at all
pdf_lines("nohead_en.pdf", [
    "Ola Kaczmarek", "Frontend Developer", "Poznań | ola.k@example.com",
    "Frontend Developer, Allegro Pay    2022 – present",
    "Building payment UI in React and TypeScript with Next.js.",
    "Junior Frontend Developer, Netguru    2020 – 2021",
    "React Native and React apps for startups; styled-components.",
    "Adam Mickiewicz University, Computer Science    2016 – 2020",
    "Skills: React, TypeScript, Next.js, Redux, Jest, Cypress",
    "English C1",
])
EXPECTED["nohead_en.pdf"] = {
    "name": "Ola Kaczmarek", "city": "Poznań", "level": "Senior",
    "positions": [["Frontend Developer", "Allegro Pay", 59], ["Junior Frontend Developer", "Netguru", 24]],
    "skills": {"React": 83, "TypeScript": 59, "Next.js": 59, "React Native": 24},
    "languages": {"en": "C1"},
}


# 8. DOCX with the name in the page header, spaced-letter headings, a position inside a text box (Choice + Fallback)
NS_EXTRA = ('xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006" '
            'xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape" xmlns:v="urn:schemas-microsoft-com:vml"')


def docx_textbox() -> None:
    d = Document()
    hdr = d.sections[0].header
    hdr.paragraphs[0].text = "Michał Dąbrowski"
    hdr.add_paragraph("Security Analyst · Warszawa · michal.d@example.com")
    d.add_paragraph("D O Ś W I A D C Z E N I E")
    inner = "".join(f"<w:p><w:r><w:t xml:space=\"preserve\">{t}</w:t></w:r></w:p>" for t in (
        "Security Analyst | PKO Bank Polski | Warszawa", "06.2020 – obecnie",
        "Monitoring SIEM w Splunk, analiza incydentów.", "Testy penetracyjne aplikacji webowych (Burp Suite, OWASP Top 10)."))
    xml = (f'<w:r {nsdecls("w", "wp", "a")} {NS_EXTRA}><mc:AlternateContent><mc:Choice Requires="wps"><w:drawing>'
           '<wp:inline><wp:extent cx="5000000" cy="1500000"/><wp:docPr id="1" name="tb"/><a:graphic><a:graphicData '
           'uri="http://schemas.microsoft.com/office/word/2010/wordprocessingShape"><wps:wsp><wps:txbx><w:txbxContent>'
           f'{inner}</w:txbxContent></wps:txbx><wps:bodyPr/></wps:wsp></a:graphicData></a:graphic></wp:inline></w:drawing>'
           f'</mc:Choice><mc:Fallback><w:pict><v:shape><v:textbox><w:txbxContent>{inner}</w:txbxContent></v:textbox></v:shape>'
           '</w:pict></mc:Fallback></mc:AlternateContent></w:r>')
    p = d.add_paragraph()
    p._p.append(parse_xml(xml))
    d.add_paragraph("Administrator systemów | Atos | Bydgoszcz")
    d.add_paragraph("02.2017 – 05.2020")
    d.add_paragraph("Administracja Linux i Windows Server, skrypty Bash i Python.")
    d.add_paragraph("U M I E J Ę T N O Ś C I")
    d.add_paragraph("Splunk, Burp Suite, Nmap, Wireshark, Python, Linux")
    d.add_paragraph("J Ę Z Y K I")
    d.add_paragraph("angielski C1")
    d.save(OUT / "textbox_pl.docx")


docx_textbox()
EXPECTED["textbox_pl.docx"] = {
    "name": "Michał Dąbrowski", "city": "Warszawa", "level": "Senior",
    "positions": [["Security Analyst", "PKO Bank Polski", 78], ["Administrator systemów", "Atos", 40]],
    "skills": {"Splunk": 78, "SIEM": 78, "Burp Suite": 78, "Windows Server": 40, "Python": 40},
    "languages": {"en": "C1"},
}


# 9. A Polish SAP CV: "do chwili obecnej", ISO-like dates, "Język angielski – poziom C1"
def docx_sap() -> None:
    d = Document()
    for t in ("Agnieszka Kamińska", "Konsultant SAP FI/CO", "Katowice · a.kaminska@example.com", "Przebieg pracy zawodowej",
              "06.2018 – do chwili obecnej", "Senior SAP FI/CO Consultant – Deloitte",
              "Wdrożenia SAP S/4HANA FI/CO, programowanie w ABAP.", "2015-03 – 2018-05", "Konsultant SAP FI | Capgemini",
              "Utrzymanie SAP ECC, raporty w ABAP i SQL.", "Kompetencje", "SAP FI/CO, SAP S/4HANA, ABAP, SQL",
              "Języki obce", "Język angielski – poziom C1", "Język niemiecki – poziom B1"):
        d.add_paragraph(t)
    d.save(OUT / "sap_pl.docx")


docx_sap()
EXPECTED["sap_pl.docx"] = {
    "name": "Agnieszka Kamińska", "city": "Katowice", "level": "Senior",
    "positions": [["Senior SAP FI/CO Consultant", "Deloitte", 102], ["Konsultant SAP FI", "Capgemini", 39]],
    "skills": {"SAP": 141, "ABAP": 141},
    "languages": {"en": "C1", "de": "B1"},
}

(OUT / "expected.json").write_text(json.dumps(EXPECTED, ensure_ascii=False, indent=1), encoding="utf8")
print("made", len(EXPECTED), "CVs in", OUT)
_ = copy
