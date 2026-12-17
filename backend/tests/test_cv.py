"""The CV rules on a sample CV (the one on the canvas), date formats, and real DOCX/PDF files."""

import io
from datetime import date
from pathlib import Path

import pytest

from rpjob.api.dev import SAMPLE_CV
from rpjob.services.cv import _one, analyze, clean_lines, extract_text, find_range, fold, heading_of, union_months

SAMPLE = SAMPLE_CV.read_text(encoding="utf-8")
TODAY = date(2026, 11, 6)


@pytest.fixture(scope="module")
def result():
    return analyze(SAMPLE, 2, "CV_Rafal_2026.pdf", today=TODAY)


def test_person_level_roles(result):
    assert result["person"] == {"name": "Rafał P.", "title": "Senior Fullstack Developer", "city": "Kraków"}
    assert result["level"] == "Senior"
    assert result["roles"] == ["Fullstack", "Frontend"]
    assert result["total_years"] == 9 and result["first_job"] == "2017-09" and result["positions"] == 3


def test_skills_get_the_months_of_their_positions(result):
    years = {s["name"]: s["years"] for s in result["skills"]}
    assert years["React"] == 7  # Acme 03.2022-now + Brightlab 06.2019-02.2022
    assert years["TypeScript"] == years["Node.js"] == years["AWS"] == 4
    assert years["Python"] == years["Jest"] == 2
    assert years["JavaScript"] == years["HTML"] == 9  # React implies them, Webmakers names them
    by_name = {s["name"]: s for s in result["skills"]}
    assert result["skills"][0]["name"] == "React"  # named the longest; JavaScript has 9 years, mostly through React
    assert by_name["React"]["sources"] == ["Acme Software", "Brightlab"]
    assert by_name["HTML"]["implied_by"] == [] and by_name["Node.js"]["implied_by"] == []  # both named in the CV
    assert result["focus"] == ["React", "TypeScript"]


def test_unsure_ones_go_to_checks(result):
    checks = {c["key"]: c for c in result["checks"]}
    assert checks["hedge-Vue.js"]["names"] == ["Vue.js"]  # "trochę Vue.js"
    assert set(checks) == {"hedge-Vue.js"}
    assert result["no_dates"] == ["Next.js", "Git", "Linux", "Tailwind"]
    names = {s["name"] for s in result["skills"]}
    assert not names & {"Vue.js", "Next.js"}


def test_languages_city_steps(result):
    assert result["languages"] == [
        {"code": "en", "name": "angielski", "level": "C1"}, {"code": "pl", "name": "polski", "level": "ojczysty"}
    ]
    assert result["city"] == "Kraków"
    details = [s["detail"] for s in result["steps"]]
    assert details[1] == "Doświadczenie, Umiejętności, Języki, Edukacja"
    # 21 named, and SQL (from PostgreSQL) and Test Automation (from Playwright) that follow from them
    assert details[2].startswith("23 nazwy")
    assert details[3].startswith("3 stanowiska od 09.2017")
    assert details[5] == "angielski C1, polski ojczysty · Kraków"


def test_marks_point_at_the_words(result):
    line = result["sections"][0]["entries"][0]["lines"][0]
    words = [line["text"][a:b] for a, b, kind in line["marks"] if kind.startswith("tech:")]
    assert words == ["React", "TypeScript", "Node.js", "NestJS", "PostgreSQL"]
    header = result["header"][2]
    assert [k for _, _, k in header["marks"]] == ["city"]  # "GitHub" in the contacts is not a skill


@pytest.mark.parametrize(
    ("text", "start", "end"),
    [
        ("03.2022 – obecnie", (2022, 3), None),
        ("06/2019 - 02/2022", (2019, 6), (2022, 2)),
        ("Jan 2020 – Present", (2020, 1), None),
        ("styczeń 2020 – teraz", (2020, 1), None),
        ("wrzesień 2017 - maj 2019", (2017, 9), (2019, 5)),
        ("2019 – 2022", (2019, 1), (2022, 12)),
        ("2021-04 to 2023-01", (2021, 4), (2023, 1)),
    ],
)
def test_date_ranges(text, start, end):
    line = f"Developer · Firma {text}"
    m = find_range(line)
    assert m, text
    assert _one(m.group(1), False) == start
    assert _one(m.group(2), True) == end


def test_folding_keeps_positions():
    line = "Październik 2020 – wrzesień 2021, Łódź"
    assert len(fold(line)) == len(line)
    m = find_range(line)
    assert line[m.start():m.end()] == "Październik 2020 – wrzesień 2021"


def test_overlapping_positions_count_once():
    assert union_months([((2020, 1), (2020, 12)), ((2020, 6), (2021, 5))]) == 17


def test_headings_and_bullets():
    assert heading_of("DOŚWIADCZENIE ZAWODOWE") == "experience"
    assert heading_of("Skills:") == "skills"
    assert heading_of("Rozwój platformy w React") is None
    assert clean_lines("• Testy w Jest\n\n– Docker") == [("Testy w Jest", True), ("Docker", True)]


def test_docx_file():
    from docx import Document

    doc = Document()
    for line in SAMPLE.splitlines():
        doc.add_paragraph(line)
    buf = io.BytesIO()
    doc.save(buf)
    text, pages = extract_text(buf.getvalue(), "cv.docx")
    a = analyze(text, pages, "cv.docx", today=TODAY)
    assert a["level"] == "Senior" and {s["name"]: s["years"] for s in a["skills"]}["React"] == 7


# Any font with Polish letters will do: the first one this machine has
FONTS = ("C:/Windows/Fonts/arial.ttf", "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", "/Library/Fonts/Arial.ttf",
         "/System/Library/Fonts/Supplemental/Arial.ttf")
FONT = next((Path(f) for f in FONTS if Path(f).exists()), None)


@pytest.mark.skipif(FONT is None, reason="needs a TTF font with Polish letters")
def test_pdf_file():
    from fpdf import FPDF

    pdf = FPDF()
    pdf.add_page()
    pdf.add_font("Arial", fname=str(FONT))
    pdf.set_font("Arial", size=11)
    for line in SAMPLE.splitlines():
        pdf.multi_cell(0, 6, line or " ", new_x="LMARGIN", new_y="NEXT")
    text, pages = extract_text(bytes(pdf.output()), "cv.pdf")
    a = analyze(text, pages, "cv.pdf", today=TODAY)
    assert pages == 1
    assert a["city"] == "Kraków" and a["level"] == "Senior"
    assert {s["name"]: s["years"] for s in a["skills"]}["React"] == 7


LAYERED = (Path(__file__).parent / "fixtures" / "cv_layered.txt").read_text(encoding="utf-8")


@pytest.fixture(scope="module")
def layered():
    """A two-column CV exported with its second page three times over, the skills block read in
    the middle of a position, the location on the date line and the level under each language."""
    return analyze(LAYERED, 2, "cv.pdf", today=TODAY)


def test_repeated_pages_and_page_marks_are_dropped(layered):
    assert layered["file"]["repeated_lines"] > 10
    assert layered["positions"] == 4
    assert [s["key"] for s in layered["sections"]].count("experience") == 1


def test_role_company_location(layered):
    entries = layered["sections"][[s["key"] for s in layered["sections"]].index("experience")]["entries"]
    assert [(e["role"], e["company"], e["location"]) for e in entries] == [
        ("Full Stack Developer", "Northwind Labs", "Remote"),
        ("Frontend Developer (Frontend Lead)", "Bluefin", "Remote"),
        ("Software Engineer", "Kestrel", "Wrocław"),
        ("Full Stack Web Developer", "Old Shop Sp. z o.o.", "Kraków"),
    ]


def test_skill_block_is_not_a_position(layered):
    years = {s["name"]: s["months"] for s in layered["skills"]}
    # PHP: only Old Shop (14 months); the skills block and "integrated with" at Kestrel do not count
    assert years["PHP"] == years["Laravel"] == 14
    skills = next(s for s in layered["sections"] if s["key"] == "skills")
    assert any(ln["text"] == "PHP, Laravel" for ln in skills["lines"])
    assert [ln["text"] for ln in skills["lines"] if ln["label"]] == ["Frontend", "Backend"]


def test_implied_and_stacked_skills(layered):
    years = {s["name"]: s["months"] for s in layered["skills"]}
    assert years["Vue.js"] == years["JavaScript"] == 95  # Nuxt at Kestrel is Vue too: Jan 2019 - Nov 2026
    assert years["Docker"] == 38 + 10  # Bluefin, and Kestrel's stack line the PDF put at the end


def test_implied_ones_say_from_what(layered):
    by_name = {s["name"]: s for s in layered["skills"]}
    assert "Vue.js" in by_name["HTML"]["implied_by"]
    assert [s["name"] for s in layered["skills"]][:2] == ["Vue.js", "TypeScript"]  # named the longest, not implied
    assert by_name["Vue.js"]["implied_by"] == []


def test_tagline_languages_level(layered):
    assert layered["focus"] == ["Vue.js", "Nuxt", "TypeScript", "NestJS"]
    assert layered["languages"] == [
        {"code": "pl", "name": "polski", "level": "ojczysty"}, {"code": "en", "name": "angielski", "level": "C1"}
    ]
    assert layered["level"] == "Senior" and layered["stated_years"] == 7
    assert layered["roles"][:2] == ["Frontend", "Fullstack"]
    assert layered["city"] == "Wrocław"


def test_skills_after_a_slash_but_not_in_links():
    from rpjob.taxonomy import find_in_text

    found = find_in_text("Python (FastAPI), React, PostgreSQL/PostGIS, Leaflet")
    assert found == ["Python", "FastAPI", "React", "PostgreSQL", "PostGIS", "Leaflet"]
    assert find_in_text("HTML/CSS, React/Redux") == ["HTML", "CSS", "React", "Redux"]
    assert find_in_text("CI/CD, PL/SQL") == ["CI/CD", "PL/SQL"]  # whole names, not "SQL" after the slash
    assert find_in_text("github.com/someone/react-app and https://example.com/vue") == []
    assert find_in_text("Node.js/Express.js") == ["Node.js", "Express.js"]


def test_every_skill_has_one_group():
    from rpjob.taxonomy import GROUPS, SKILLS

    grouped = [n for names in GROUPS.values() for n in names]
    assert sorted(grouped) == sorted(SKILLS), set(SKILLS) ^ set(grouped)


def test_skills_say_where_and_how(layered):
    by_name = {s["name"]: s for s in layered["skills"]}
    assert by_name["Vue.js"]["group"] == "frontend" and by_name["Docker"]["group"] == "cloud"
    vue = by_name["Vue.js"]["where"]
    assert {w["company"]: w["how"] for w in vue} == {"Northwind Labs": "named", "Bluefin": "named", "Kestrel": "implied",
                                                     "Old Shop Sp. z o.o.": "named"}  # Kestrel names Nuxt only
    assert any(w["how"] == "implied" for w in by_name["HTML"]["where"])
    assert next(w for w in vue if w["company"] == "Kestrel")["via"] == "Nuxt"
    assert sum(w["months"] for w in by_name["PHP"]["where"]) == 14


def test_competences_and_domains_from_descriptions(layered, result):
    comp = {c["key"]: c for c in layered["competences"]}
    assert {"lead", "ui-library", "packages"} <= set(comp)
    assert "Bluefin" in comp["lead"]["sources"]
    assert "cms" in {d["key"] for d in layered["domains"]}
    sample = {c["key"] for c in result["competences"]}
    assert {"mentoring", "review", "agile", "recruiting"} <= sample


def test_level_says_what_decided(result, layered):
    assert layered["level"] == "Senior" and layered["level_from"] == "title"
    assert result["level_from"] in {"title", "role", "years"}
