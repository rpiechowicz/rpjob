"""Reading CVs the way they really come: synthetic people (no real data) in the layouts that break parsers.

The files in fixtures/corpus are real PDFs and DOCX files, made by make_corpus.py (tuned against) and
make_holdout.py (made after, to check the rules hold for what they have not seen): LinkedIn's export in
English and Polish, Europass in Word tables, two columns drawn row by row, a text box with Word's fallback
copy, the name in the page header, letter-spaced headings, Roman months, "do chwili obecnej", "od 2019",
no headings at all, a form ("Firma:", "Stanowisko:"), dates right-aligned beside the title.
"""

import json
import pathlib
import random
from datetime import date

import pytest

from rpjob.api.dev import SAMPLE_CV
from rpjob.services.cv import (
    _one,
    analyze,
    clean_lines,
    extract_candidates,
    find_range,
    normalize_text,
    read_cv,
    skill_spans,
    split_columns,
)

DIR = pathlib.Path(__file__).parent / "fixtures" / "corpus"
EXPECTED = json.loads((DIR / "expected.json").read_text(encoding="utf8"))
TODAY = date(2026, 11, 6)


@pytest.mark.parametrize("name", sorted(EXPECTED))
def test_corpus_cv(name):
    exp = EXPECTED[name]
    _, _, a = read_cv((DIR / name).read_bytes(), name, today=TODAY)
    problems: list[str] = []
    if a["person"]["name"] != exp["name"]:
        problems.append(f"name {a['person']['name']!r}")
    if a["city"] != exp["city"]:
        problems.append(f"city {a['city']!r}")
    if a["level"] != exp["level"]:
        problems.append(f"level {a['level']!r}")
    got = [(e["role"], e["company"], e["months"]) for s in a["sections"] for e in s["entries"]]
    if len(got) != len(exp["positions"]):
        problems.append(f"positions {got}")
    for (role, company, months), g in zip(exp["positions"], got, strict=False):
        if role.lower() not in g[0].lower() or company.lower() not in g[1].lower() or months != g[2]:
            problems.append(f"position {g}, expected {(role, company, months)}")
    by = {s["name"]: s["months"] for s in a["skills"]}
    stale = {n for c in a["checks"] for n in c["names"]}  # used long ago: read right, left to the person
    for skill, months in exp["skills"].items():
        if by.get(skill) != months and skill not in stale:
            problems.append(f"skill {skill}: {by.get(skill)}, expected {months}")
    langs = {x["code"]: x["level"] for x in a["languages"]}
    for code, level in exp["languages"].items():
        if langs.get(code) != level:
            problems.append(f"language {code}: {langs.get(code)!r}, expected {level!r}")
    assert not problems, "\n".join(problems)


@pytest.mark.parametrize(("text", "start", "end"), [
    ("01.03.2019 – 31.12.2021", (2019, 3), (2021, 12)),
    ("01/07/2015 – 28/02/2018", (2015, 7), (2018, 2)),
    ("2015-03 – 2018-05", (2015, 3), (2018, 5)),
    ("2018/03 → 2019/08", (2018, 3), (2019, 8)),
    ("III 2019 – XI 2020", (2019, 3), (2020, 11)),
    ("1 marca 2012 – 31 grudnia 2014", (2012, 3), (2014, 12)),
    ("lipiec 2011 - wrzesień 2011", (2011, 7), (2011, 9)),
    ("Sep '19 – Dec '21", (2019, 9), (2021, 12)),
    ("2015 r. – 2018 r.", (2015, 1), (2018, 12)),
    ("June 2018 to May 2020", (2018, 6), (2020, 5)),
    ("03.2019 – do chwili obecnej", (2019, 3), None),
    ("styczeń 2022 - obecnie (4 lata 11 miesięcy)", (2022, 1), None),
    ("od 03.2019", (2019, 3), None),
    ("since March 2020", (2020, 3), None),
])
def test_dates_every_way(text, start, end):
    m = find_range(text)
    assert m is not None, text
    assert _one(m.group(1), False) == start
    assert (_one(m.group(2), True) if m.group(2) else None) == end


def test_no_range_in_plain_numbers():
    for text in ("Java 17, Spring 6", "ISO 9001", "tel. 600 100 200", "Windows Server 2019", "React 18 i Node 20"):
        assert find_range(text) is None, text


def test_text_is_normalised():
    assert normalize_text("ﬁrmware de­velopment") == "firmware development"
    assert normalize_text(" Docker") == "• Docker"
    lines = [t for t, _ in clean_lines("Built a design sys-\ntem in React\n03.2019 –\nobecnie\nD O Ś W I A D C Z E N I E\nRole\tAcme")]
    assert lines == ["Built a design system in React", "03.2019 – obecnie", "DOŚWIADCZENIE", "Role   Acme"]


def test_ambiguous_names_only_as_names_among_others():
    names = lambda t: [c for _, _, c in skill_spans(t)]  # noqa: E731
    assert names("Senior .NET Developer, .NET 8 and C#") == [".NET", ".NET", "C#"]
    assert "Go" in names("Go and gRPC services on Kubernetes")
    assert "Go" not in names("Go to market with a new team")
    assert names("Files on S3, queues on SQS, Python") == ["AWS", "AWS", "Python"]


def test_two_columns_split_one_column_kept():
    left = ["CONTACT", "a@b.pl", "SKILLS", "Python", "SQL", "Airflow", "LANGUAGES", "English C1", "Polish native", "", ""]
    right = ["Maria Example", "Data Engineer", "EXPERIENCE", "Data Engineer — Acme", "Jun 2021 – Present",
             "Built pipelines in Python on AWS", "Analyst — Initech", "Feb 2018 – May 2021", "Reports in SQL and Tableau",
             "EDUCATION", "Some University"]
    page = "\n".join(f"{x:<40}{y}" for x, y in zip(left, right, strict=True))
    out = split_columns(page).split("\n")
    assert out.index("CONTACT") < out.index("Polish native") < out.index("Maria Example") < out.index("Some University")
    single = "\n".join(f"Senior Developer, Acme Corporation Ltd {k}        2019 – 2021" for k in range(10))
    assert split_columns(single) == single  # a column of dates is not a column of text


def test_text_box_is_read_once_and_header_first():
    texts, _ = extract_candidates((DIR / "textbox_pl.docx").read_bytes(), "cv.docx")
    t = texts[0]
    assert t.startswith("Michał Dąbrowski")
    assert t.count("Security Analyst | PKO Bank Polski") == 1


def test_files_that_cannot_be_read_say_so():
    with pytest.raises(ValueError, match="doc"):
        extract_candidates(b"\xd0\xcf\x11\xe0" + b"\0" * 600, "cv.doc")
    with pytest.raises(ValueError):
        extract_candidates(b"plain text", "cv.txt")


def test_never_breaks_on_odd_input():
    """Shuffled, cut, salted with junk: the analysis comes back whole every time, with sane positions."""
    base = SAMPLE_CV.read_text(encoding="utf8").split("\n") + \
        (DIR.parent / "cv_layered.txt").read_text(encoding="utf8").split("\n")
    junk = ["", " ", "–", "2019 –", "obecnie", "• ", "D O Ś", "|||", "Firma:", "Stanowisko:", "od 2019", "III 2019 – II 2018",
            "2099 – 2100", "1960 – 1965", "", "ﬁ", "a" * 600, "Doświadczenie", "Skills: ", "(4 years 2 months)",
            "Allegro", "5 years 2 months", "Senior Developer", "01.01.2020 – 01.01.2019", "Okres: od 13.2020", "Go, S3, .NET"]
    rnd = random.Random(7)
    for _ in range(300):
        lines = base[:]
        rnd.shuffle(lines)
        lines = lines[: rnd.randint(0, len(lines))] + rnd.sample(junk, rnd.randint(0, len(junk)))
        rnd.shuffle(lines)
        a = analyze("\n".join(lines), 1, "cv.pdf", today=TODAY)
        for s in a["sections"]:
            for e in s["entries"]:
                assert 1 <= e["months"] <= 12 * 57, e
                assert e["start"] <= (e["end"] or "9999"), e
        assert all(x["months"] > 0 for x in a["skills"])
    for text in ("", "\n" * 2000, "x", "Doświadczenie\n" * 300, "2019 – 2021\n" * 500):
        assert analyze(text, 1, "cv.pdf", today=TODAY)["version"]
