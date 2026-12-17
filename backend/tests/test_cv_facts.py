"""What the CV's reading finds besides positions and skills, and how sure it is of each skill; the dictionary learned
from the adverts; the score that weighs a skill by that sureness.

The files are made by fixtures/corpus/make_facts.py (made-up people): a business analyst (a project inside a position,
ratings, learning, certificates, years outside IT, a promotion, B2B, a link behind its word, headings no dictionary
knows), a QA engineer in Word, a developer after another career.
"""

import pathlib
from datetime import date
from types import SimpleNamespace

import pytest

from rpjob.services import cvfacts, vocab
from rpjob.services.cv import analyze, domain_skills, read_cv, skill_spans, stack_roles, title_skills
from rpjob.services.matching import credit, score, skill_years
from rpjob.services.reading import Have, skills_of
from rpjob.services.search import Criteria
from rpjob.taxonomy import canonical, canonical_list, find_learned, is_noise, split_tag

DIR = pathlib.Path(__file__).parent / "fixtures" / "corpus"
TODAY = date(2026, 11, 6)


def read(name: str) -> dict:
    return read_cv((DIR / name).read_bytes(), name, today=TODAY)[2]


@pytest.fixture(scope="module")
def ba():
    return read("facts_ba_pl.pdf")


@pytest.fixture(scope="module")
def qa():
    return read("facts_qa_en.docx")


@pytest.fixture(scope="module")
def dev():
    return read("facts_dev_pl.pdf")


# --- the business analyst ----------------------------------------------------------------------


def test_a_project_inside_a_position_is_part_of_it(ba):
    entries = [e for s in ba["sections"] for e in s["entries"]]
    sub = [e for e in entries if e["sub_of"]]
    assert [(e["company"], e["sub_of"], e["months"]) for e in sub] == [("Projekt: bankowość mobilna", "PKO Bank Polski", 22)]
    assert ba["positions"] == 3  # the project is no position
    # Its skills keep its own months
    assert {s["name"]: s["months"] for s in ba["skills"]}["Enterprise Architect"] == 22


def test_years_in_it_leave_out_the_shop(ba):
    assert (ba["total_years"], ba["total_years_all"], ba["positions_it"]) == (8, 15, 2)
    shop = next(e for s in ba["sections"] for e in s["entries"] if e["company"] == "Biedronka")
    assert shop["it"] is False
    assert "poza IT jeszcze 7 lat" in ba["level_why"]


def test_titles_and_businesses_count_as_skills(ba):
    where = {s["name"]: {w["how"] for w in s["where"]} for s in ba["skills"]}
    assert where["Business Analysis"] == {"title"}
    assert where["Financial Services"] == {"domain"}  # a bank


def test_what_she_only_learns_is_no_skill(ba):
    have = {s["name"] for s in ba["skills"]} | set(ba["no_dates"])
    assert set(ba["learning"]) == {"Python", "Rust", "Go"}
    assert not have & set(ba["learning"])


def test_ratings_and_credits(ba):
    assert ba["ratings"]["BPMN"]["level"] == "advanced"
    assert ba["ratings"]["SQL"] == {"level": "basic"}  # "2/5"
    assert ba["ratings"]["UML"]["months"] == 72  # "6 lat doświadczenia w BPMN i UML"
    c = ba["credits"]
    assert c["Business Analysis"] == 1.0 and c["SQL"] == 0.6 and c["Camunda"] == 0.85 and c["Scrum Master"] == 0.8


def test_certificates_degree_team_contract_promotion_link(ba):
    assert {x["name"] for x in ba["certs"]} == {"IIBA", "Professional Scrum Master"}
    edu = ba["education"]
    assert (edu["degree"], edu["it"], edu["school"]) == ("magister", True, "Uniwersytet Ekonomiczny w Krakowie")
    assert ba["team"] == {"size": 6, "led": True}  # the shop's 12 people are not an IT team
    assert ba["contract"] == "b2b"
    assert [(p["from"], p["to"]) for p in ba["promotions"]] == [("Business Analyst", "Senior Business Analyst")]
    # The page shows only "GitHub": the address is behind it
    assert ba["links"] == {"github": "github.com/ewa-przykladowa"}
    # "B2B" is the contract, not part of the company
    assert next(e for s in ba["sections"] for e in s["entries"] if e["role"] == "Senior Business Analyst")["company"] == "PKO Bank Polski"


def test_headings_in_heading_type_the_dictionary_does_not_know(ba):
    # "Hackathony" is a section of its own; "Toolbox", a list of tools, belongs to the skills
    assert [s["title"] for s in ba["sections"] if s["key"].startswith("other-")] == ["Hackathony"]
    assert "Lucidchart" in ba["no_dates"]
    assert set(ba["unknown"]) == {"Signavio", "Bizagi", "Balsamiq"}


# --- the QA engineer, the developer ---------------------------------------------------------------


def test_the_qa_engineer(qa):
    where = {s["name"]: {w["how"] for w in s["where"]} for s in qa["skills"]}
    assert where["Manual Testing"] == {"title"} and "Test Automation" in where  # "a test framework" names it too
    assert {"Financial Services", "Telecom"} <= set(where)  # a banking app, Orange
    assert qa["ratings"]["Selenium"] == {"level": "advanced", "months": 60}
    assert qa["credits"]["Cypress"] == 0.6  # ●●○○○
    assert qa["learning"] == ["Rust"]
    assert (qa["contract"], qa["team"]) == ("b2b", {"size": 4, "led": True})
    assert qa["links"] == {"linkedin": "linkedin.com/in/tom-example-qa"}
    assert qa["education"]["degree"] == "licencjat" and qa["education"]["field"] == "Computer Science"
    assert [s["title"] for s in qa["sections"] if s["key"].startswith("other-")] == ["Hackathons"]


def test_the_developer_after_another_career(dev):
    assert (dev["total_years"], dev["total_years_all"], dev["level"]) == (4, 12, "Mid")
    assert (dev["roles"], dev["roles_from"]) == (["Frontend"], "stack")  # "Programista" names no role
    assert dev["credits"]["React"] == 0.7  # only a course
    assert dev["education"]["degree"] == "technik" and dev["education"]["school"] == "Technikum Informatyczne w Poznaniu"


# --- the rules one by one ---------------------------------------------------------------------------


@pytest.mark.parametrize("text, want", [
    (" – zaawansowany", {"level": "advanced"}),
    (" (3 lata)", {"months": 36}),
    (" ★★★★☆", {"level": "advanced"}),
    (" ●●○○○", {"level": "basic"}),
    (" 3/5", {"level": "good"}),
    (" – podstawy", {"level": "basic"}),
    (" 2+ yrs, good", {"level": "good", "months": 24}),
    (" 18", None),
])
def test_rating_of(text, want):
    assert cvfacts.rating_of(text) == want


def test_learning_spans_end_with_the_clause():
    line = "Java, Spring; obecnie uczę się Rusta i Go, ale znam Kotlin"
    spans = cvfacts.learning_spans(line)
    assert len(spans) == 1
    a, b = spans[0]
    assert "Rusta i Go" in line[a:b] and "Kotlin" not in line[a:b]


def test_certificates_education_team_contract_links():
    assert [c["name"] for c in cvfacts.certificates(["AZ-104, CKA (2023)", "AWS Certified Solutions Architect – Associate"])] == \
        ["Azure Administrator (AZ-104)", "CKA", "AWS Solutions Architect"]
    edu = cvfacts.education(["Politechnika Gdańska", "Informatyka, inżynier", "2014 – 2018"], [(2, ((2014, 10), (2018, 6)))])
    assert (edu["degree"], edu["it"], edu["school"], edu["end"]) == ("inżynier", True, "Politechnika Gdańska", 2018)
    assert cvfacts.team_size(["Kierowałem zespołem 8 programistów", "zespół 15 osób"]) == {"size": 8, "led": True}
    assert cvfacts.contract_of("Senior Dev | Acme | B2B") == "b2b"
    assert cvfacts.contract_of("umowa o pracę, pełny etat") == "uop"
    assert cvfacts.links_in(["https://github.com/someone/repo", "linkedin.com/in/someone"]) == \
        {"github": "github.com/someone/repo", "linkedin": "linkedin.com/in/someone"}


def test_titles_businesses_and_the_stack_say_skills_and_roles():
    assert title_skills("QA Automation Engineer") == ["Test Automation"]
    assert title_skills("Tester manualny") == ["Manual Testing"]
    assert "Team Leadership" in title_skills("Tech Lead")
    assert title_skills("Senior Java Developer") == []
    assert domain_skills("mBank S.A.", "Java Developer", []) == ["Financial Services"]
    assert domain_skills("Acme", "Developer", ["Checkout for an online shop"]) == ["E-commerce"]
    assert domain_skills("Acme", "Developer", ["Payments in an app"]) == []  # a payment is no bank
    assert domain_skills("Biedronka", "Kierownik sklepu", []) == []  # a shop is no e-commerce
    assert stack_roles({"frontend": 60, "backend": 50, "cloud": 30}) == ["Fullstack", "Frontend", "Backend"]
    # Docker, AWS and Jest beside a backend: a developer's tools, not another role
    assert stack_roles({"backend": 60, "cloud": 40, "testing": 40}) == ["Backend"]


def test_the_languages_c_and_r_and_two_item_lists():
    assert [c for *_, c in skill_spans("Embedded software in C and Python")] == ["C", "Python"]
    assert [c for *_, c in skill_spans("Data analysis in R and SQL")] == ["Data Analysis", "R", "SQL"]
    assert [c for *_, c in skill_spans("R&D team, C-level reporting in Python")] == ["Python"]
    assert [c for *_, c in skill_spans("Rust, Go")] == ["Rust", "Go"]


def test_a_heading_needs_heading_type():
    text = "Jan Testowy\nDoświadczenie\nDeveloper | Acme | 2020 – 2024\nJava, Spring\nToolbox\nDocker, Terraform, Ansible\n"
    plain = analyze(text, 1, "cv.pdf", today=TODAY)
    hinted = analyze(text, 1, "cv.pdf", today=TODAY, hints={"toolbox"})
    # Without the type "Toolbox" is a line of the last position: its tools get the position's years
    assert "Terraform" in {s["name"] for s in plain["skills"]}
    assert "Terraform" in hinted["no_dates"] and "Terraform" not in {s["name"] for s in hinted["skills"]}


# --- the dictionary learned from the adverts --------------------------------------------------------


def test_combined_tags_and_noise():
    assert split_tag("HTML/CSS") == ["HTML", "CSS"]
    assert split_tag("C/C++") == ["C", "C++"]
    assert split_tag("Java & Spring") == ["Java", "Spring"]
    assert split_tag("Foo/Bar") is None  # an unknown part: kept whole
    assert canonical_list(["HTML/CSS", "React", "Scrum"]) == ["HTML", "CSS", "React"]
    assert canonical("Komunikatywność") is None and is_noise("Senior Developer")
    assert canonical("Postgres") == "PostgreSQL"


def test_spellings_and_learned_names():
    sq = vocab._squashed_index()
    assert vocab.spelling_of("postgre sql", sq) == "PostgreSQL"
    assert vocab.spelling_of("microsoft excel", sq) == "Excel"
    assert vocab.spelling_of("spring framework", sq) == "Spring"
    assert vocab.spelling_of("oracle apex", sq) is None  # without the vendor too vague: APEX is not Apex
    assert find_learned("We used Apache Beam daily", []) == [(8, 19, "Apache Beam")]
    learned = vocab.learn([["Signavio Process Manager", "Java"], ["Signavio Process Manager"], ["lowercase thing"], ["lowercase thing"]])
    assert "signavio process manager" in learned["names"] and "lowercase thing" not in learned["names"]


# --- the score ------------------------------------------------------------------------------------


def offer(**kw):
    base = {"must_skills": [], "nice_skills": [], "seniority": [], "b2b_max": 25_000, "b2b_min": None, "uop_max": None, "uop_min": None,
            "mode": "remote", "cities": [], "experience_years": None, "requirement_groups": None}
    return SimpleNamespace(**{**base, **kw})


def test_a_skill_counts_by_how_sure_the_cv_is():
    c = Criteria()
    sure = Have({"react", "postgresql"}, credit={"react": 1.0, "postgresql": 1.0})
    listed = Have({"react", "postgresql"}, credit={"react": 1.0, "postgresql": 0.6})
    o = offer(must_skills=["React", "PostgreSQL"])
    assert score(sure, c, o).parts[0] == 5.0 and score(listed, c, o).parts[0] == 4.0
    # A plain set: every skill sure, as before
    assert score({"react", "postgresql"}, c, o).parts[0] == 5.0


def test_something_close_counts_half_and_a_common_skill_weighs_less():
    analysis = {"skills": [{"name": "PostgreSQL", "months": 40}], "no_dates": [], "credits": {"PostgreSQL": 1.0}, "positions": 2,
                "total_years": 4}
    have = skills_of(analysis, set(), {"git": 900, "kafka": 50}, 1000)
    assert credit(have, "MySQL") == 0.5 and "mysql" not in have
    assert have.common == {"git"}
    o = offer(must_skills=["PostgreSQL", "Git"])
    # PostgreSQL 1 (weight 1), Git 0 (weight 0.6): 5 * 1 / 1.6
    assert score(have, Criteria(), o).parts[0] == 3.1


def test_years_the_advert_asks_for():
    o = offer(must_skills=["React"], experience_years=6,
              requirement_groups=[{"kind": "experience", "items": ["4+ years of experience with React"]}])
    assert skill_years(o) == {"react": 4}
    have = Have({"react"}, months={"react": 24}, years=3)
    assert credit(have, "React", skill_years(o)) == 0.5  # two years of four
    # Three years in IT of the six asked: half of the level part
    assert score(have, Criteria(), o).parts[2] == 0.8


def test_a_skill_from_the_adverts_text_is_weighed_like_a_tagged_one_only_for_less():
    """How sure the CV is of it, what is close to it, how common it is and the years asked of it count for a skill
    the advert names in its text as they do for one it tags."""
    c = Criteria()
    tags = ["React", "TypeScript", "CSS", "HTML"]
    front = {x.lower() for x in tags}
    # Four tags, all had, and one name in the text, half a tag: lacked -> 4 / 4.5
    assert score(Have(front), c, offer(must_skills=tags, text_skills=["Kafka"])).parts[0] == 4.4
    # Listed only (0.6) -> (4 + 0.5 * 0.6) / 4.5
    listed = Have(front | {"kafka"}, credit={"kafka": 0.6})
    assert score(listed, c, offer(must_skills=tags, text_skills=["Kafka"])).parts[0] == 4.8
    # Something close to it (half), not the skill itself -> (4 + 0.5 * 0.5) / 4.5
    close = Have(front, near={"mysql": 0.5})
    assert score(close, c, offer(must_skills=tags, text_skills=["MySQL"])).parts[0] == 4.7
    # A name most adverts have weighs 0.6 of a rare one in the text too: lacked -> 4 / (4 + 0.5 * 0.6)
    common = Have(front, common={"git"})
    assert score(common, c, offer(must_skills=tags, text_skills=["Git"])).parts[0] == 4.7
    # "4+ years with Kafka" and two in the CV: half of the skill -> (4 + 0.5 * 0.5) / 4.5
    young = Have(front | {"kafka"}, months={"kafka": 24})
    o = offer(must_skills=tags, text_skills=["Kafka"],
              requirement_groups=[{"kind": "experience", "items": ["4+ years of experience with Kafka"]}])
    assert score(young, c, o).parts[0] == 4.7


def test_docx_parts_are_read_within_bounds():
    """A DOCX is a zip: a part that unpacks past its cap is skipped, not read, so a small upload cannot unpack to
    gigabytes; a link is found whatever order its attributes come in."""
    import io
    import zipfile

    from rpjob.services.cv import _docx_hints, _docx_text

    w = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"'
    rel = 'xmlns="http://schemas.openxmlformats.org/package/2006/relationships"'
    big = b"<x>" + b"a" * (cvfacts.DOCX_PART_MAX + 1) + b"</x>"
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("word/document.xml", f"<w:document {w}><w:body><w:p><w:r><w:t>Anna Nowak</w:t></w:r></w:p></w:body></w:document>")
        z.writestr("word/header1.xml", big)
        z.writestr("word/_rels/header1.xml.rels", big)
        z.writestr("word/_rels/document.xml.rels",
                   f'<Relationships {rel}><Relationship Id="r1" TargetMode="External" Target="https://github.com/anna"'
                   ' Type="hyperlink"/></Relationships>')
    data = buf.getvalue()
    assert len(data) < 20_000
    assert cvfacts.file_links(data, "cv.docx") == ["https://github.com/anna"]
    assert _docx_text(data) == "Anna Nowak"
    assert isinstance(_docx_hints(data), set)
    with zipfile.ZipFile(io.BytesIO(data)) as z, pytest.raises(ValueError):
        cvfacts.docx_part(z, "word/header1.xml")


def test_the_view_sends_what_the_reading_tells_besides(ba, qa, dev):
    """The analysis screen gets the new facts: years outside IT, education, certificates, team, contract, links, what the
    person is only learning, the tools the dictionary does not know, and for each skill how sure the CV is of it and why."""
    from datetime import datetime

    from rpjob.services.reading import view

    def shown(a: dict) -> dict:
        return view(SimpleNamespace(analysis=a, text="", filename="cv.pdf", pages=1, size=1, updated_at=datetime(2026, 11, 6)))

    v = shown(ba)
    p = v["profile"]
    assert (p["years"], p["years_all"], p["positions"], p["positions_it"]) == (8, 15, 3, 2)
    assert p["education"] == {"degree": "magister", "field": "Informatyka i Ekonometria", "school": "Uniwersytet Ekonomiczny w Krakowie",
                              "end": 2012, "ongoing": False}
    assert [c["name"] for c in p["certs"]] == ["Professional Scrum Master", "IIBA"]
    assert p["team"] == {"size": 6, "led": True}
    assert (p["contract"], p["contract_at"]) == ("b2b", "PKO Bank Polski")
    assert p["links"] == [{"kind": "github", "url": "github.com/ewa-przykladowa"}]
    assert v["learning"] == ["Rust", "Go", "Python"] and v["unknown"] == ["Signavio", "Bizagi", "Balsamiq"]
    src = {s["name"]: (s["source"]["kind"], s["source"]["of"], s["credit"]) for s in v["skills"]}
    assert src["Business Analysis"] == ("title", "", 1.0)
    assert src["Financial Services"] == ("domain", "", 1.0)
    assert src["UML"] == ("via", "Enterprise Architect", 0.9)
    assert src["SQL"] == ("basic", "", 0.6)
    assert src["Scrum Master"] == ("cert", "Professional Scrum Master", 0.8)
    assert src["Camunda"] == ("listed", "", 0.85)

    src = {s["name"]: (s["source"]["kind"], s["source"]["of"]) for s in shown(qa)["skills"]}
    assert src["Selenium"] == ("stated", "5 lat") and src["Performance Testing"] == ("via", "k6")
    assert src["Playwright"] == ("job", "")

    p = shown(dev)["profile"]
    assert (p["roles_from"], p["team"], p["contract"], p["links"], p["certs"]) == ("stack", None, "", [], [])
