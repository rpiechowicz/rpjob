"""What an advert is read as: its parts told apart by their headings, the years it asks for, the role its title
names, the title and the pay that make two portals' adverts one job, and the day an offer is closed."""

import contextlib
from datetime import UTC, datetime, timedelta

from sqlalchemy import select
from test_ingest import item

from rpjob.models import Offer
from rpjob.services import ingest
from rpjob.services import normalize as nz
from rpjob.services.matching import score
from rpjob.services.requirements import parse_requirements, section_of, years_asked
from rpjob.services.search import Criteria, facts_of
from rpjob.sources.base import Detail
from rpjob.taxonomy.roles import role_of

#: An advert as JustJoin hands it: one text, the headings as styled paragraphs, every bullet a paragraph in a list item
ADVERT = """
<p>Acme od 20 lat na rynku buduje systemy płatności w Javie i Kotlinie.</p>
<p class="ql-header-3">Twoje zadania</p>
<ul><li><p>Rozwój usług w Spring Boot</p></li><li><p>Utrzymanie potoków CI/CD w GitLab</p></li></ul>
<p><strong>Nasze wymagania:</strong></p>
<ul>
  <li><p>Minimum 5 lat komercyjnego doświadczenia jako backend developer</p></li>
  <li><p>2 lata pracy z Kafka</p></li>
  <li><p>Bardzo dobra znajomość Java i PostgreSQL</p></li>
  <li><p>Samodzielność i dobra komunikacja w zespole</p></li>
</ul>
<p class="ql-header-3">Mile widziane</p>
<ul><li><p>Doświadczenie z AWS</p></li><li><p>Znajomość Terraform</p></li></ul>
<p class="ql-header-3">Oferujemy</p>
<ul><li><p>Szkolenia z Kubernetes i budżet na konferencje</p></li></ul>
"""


def test_an_advert_in_one_text_is_read_part_by_part():
    r = parse_requirements(ADVERT, whole=True)
    kinds = {g["kind"]: g["items"] for g in r.groups}
    assert kinds["experience"] == ["Minimum 5 lat komercyjnego doświadczenia jako backend developer", "2 lata pracy z Kafka"]
    assert kinds["work"] == ["Samodzielność i dobra komunikacja w zespole"]
    assert kinds["nice"] == ["Doświadczenie z AWS", "Znajomość Terraform"]
    assert r.tasks == ["Rozwój usług w Spring Boot", "Utrzymanie potoków CI/CD w GitLab"]
    # Named where it is asked of the person or is the work: the requirements and the tasks
    assert r.skills_in_text == ["Kafka", "Java", "PostgreSQL", "Spring", "CI/CD", "Git"]
    assert r.nice_skills == ["AWS", "Terraform"]
    # Kotlin stands in the company's story and Kubernetes among the benefits: neither is asked for
    assert not {"Kotlin", "Kubernetes"} & set(r.skills_in_text + r.nice_skills)
    # The most years the requirements name, not the fewest, and not the company's age
    assert r.experience_years == 5 and r.sectioned


def test_an_advert_with_no_heading_we_know_is_not_guessed_at():
    r = parse_requirements("<p>Szukamy osoby do zespołu.</p><ul><li>Python i Django</li><li>5 lat w branży</li></ul>", whole=True)
    assert r.groups == [] and r.experience_years is None and not r.sectioned
    assert r.skills_in_text == ["Python", "Django"]
    # A heading in bold that names no part we know opens nothing of the requirements
    advert = "<h3>The human factor of IT</h3><ul><li>Python</li></ul><h3>Benefits</h3><ul><li>React workshops</li></ul>"
    r = parse_requirements(advert, whole=True)
    assert r.groups == [] and r.skills_in_text == ["Python"]


def test_a_field_of_requirements_is_all_required_until_nice_to_have():
    advert = "<ul><li>3+ years of experience with React</li></ul><p>Nice to have:</p><ul><li>Experience with GraphQL</li></ul>"
    r = parse_requirements(advert)
    assert r.experience_years == 3 and r.skills_in_text == ["React"] and r.nice_skills == ["GraphQL"]
    assert [g["kind"] for g in r.groups] == ["experience", "nice"]


def test_a_heading_is_told_from_a_sentence():
    assert section_of("Kogo szukamy?") == "must" and section_of("What we offer") == "offer"
    assert section_of("Your responsibilities") == "tasks" and section_of("Nice to have") == "nice"
    assert section_of("Company profile") == "about" and section_of("Oferta jest dla Ciebie, jeśli") == "must"
    # A plain line is a heading only when it is little else, and "Experience: 5 years" is a requirement, not one
    advert = ("<p>Requirements</p><p>Experience: 5 years of experience in Java development work</p>"
              "<p>We value people who know our requirements well.</p>")
    r = parse_requirements(advert, whole=True)
    assert r.experience_years == 5 and sum(len(g["items"]) for g in r.groups) == 2


def test_years_are_those_asked_of_the_person():
    assert years_asked(["4 years of experience as a developer", "1 year of experience as a leader"]) == 4
    assert years_asked(["Minimum 7 lat doświadczenia z .NET", "2 lata doświadczenia z GraphQL"]) == 7
    assert years_asked(["Firma z ponad 15 lat działalności i doświadczenia"]) is None
    assert years_asked(["Minimum 3-letnie doświadczenie komercyjne"]) == 3 and years_asked(["Roczne doświadczenie w testach"]) == 1
    assert years_asked(["Umowa na 2 lata"]) is None and years_asked(["30 years of experience building banks"]) is None


def test_the_role_is_what_the_title_names():
    # JustJoin files business analysts beside the data people
    assert role_of("businessIntelligence", "Senior Business Analyst") == "Analityk"
    assert role_of("businessIntelligence", "Analityk IT (k/m)") == "Analityk"
    assert role_of("businessIntelligence", "Data Analyst") == "Data" and role_of("businessIntelligence", "BI Developer") == "Data"
    assert role_of("testing", "Penetration Tester") == "Security" and role_of("mobile", "Mobile QA Engineer") == "QA"
    assert role_of("backend", "Backend Developer with DevOps skills") == "Backend"
    assert role_of("backend", "Data Engineer (Python)") == "Data"
    assert role_of("data", "Machine Learning Product Manager") == "PM" and role_of("devops", "Solution Architect (DevOps)") == "Architekt"
    # A title that names none leaves the portal's word; an analyst of another drawer stays in it
    assert role_of("backend", "Java Developer") == "Backend" and role_of("security", "DLP Analyst") == "Security"
    assert role_of("erp", "SAP PM/EAM Consultant") == "ERP"


def test_what_is_not_the_job_is_not_in_the_title_key():
    same = ["Java Developer", "Java Developer (k/m)", "Java Developer [B2B, remote]", "Java Developer m/w/d", "Java Developer - zdalnie"]
    assert {nz.title_key(t) for t in same} == {"java developer"}
    # What a bracket says of the job stays, and a word that is part of the job's name is no aside
    assert nz.title_key("Developer (Java)") != nz.title_key("Developer (Python)")
    assert nz.title_key("Remote Sensing Engineer") == "remote sensing engineer" and nz.title_key("Contract Manager") == "contract manager"


def test_a_pay_no_month_can_be_is_not_counted():
    year = nz.pay_from_types({"b2b": {"period": "Month", "range": [158_953, 295_198]}})
    assert (year["b2b_min"], year["b2b_max"]) == (13_246, 24_600) and year["pay_raw"]["b2b"]["said"] == "Month"
    odd = nz.pay_from_types({"b2b": {"period": "Month", "range": [2_100, 2_300]}})
    assert "b2b_min" not in odd and odd["pay_raw"]["b2b"] == {"period": "Month", "min": 2_100, "max": 2_300, "currency": "PLN", "odd": True}
    assert "b2b_min" not in nz.pay_from_types({"b2b": {"period": "Day", "range": [1.3, 1.5]}})
    assert nz.pay_from_types({"b2b": {"period": "Hour", "range": [150, 160]}})["b2b_min"] == 25_200


def pay(low: int, high: int) -> dict:
    return {"b2b_min": low, "b2b_max": high, "pay_raw": {"b2b": {"min": float(low), "max": float(high)}}}


def test_another_portals_advert_with_a_pay_close_by_is_the_same_job(db):
    ingest.upsert_list(db, [item("nfj", 1)], "nfj")
    stats = ingest.upsert_list(db, [item("jjit", 1, title="Senior Fullstack Developer (B2B)", pay=pay(20_000, 27_000))], "jjit")
    db.commit()
    offer = db.scalar(select(Offer))
    assert stats["joined"] == 1 and len(db.scalars(select(Offer)).all()) == 1
    assert sorted(s.source for s in offer.sources) == ["jjit", "nfj"] and offer.b2b_max == 28_000
    # The next day both list it again: still one offer, and neither's figure is a change of pay
    for _ in range(2):
        ingest.upsert_list(db, [item("nfj", 1)], "nfj")
        ingest.upsert_list(db, [item("jjit", 1, title="Senior Fullstack Developer (B2B)", pay=pay(20_000, 27_000))], "jjit")
    db.commit()
    assert len(db.scalars(select(Offer)).all()) == 1 and offer.pay_history == [] and offer.b2b_max == 28_000


def test_a_pay_far_off_or_another_level_is_a_job_of_its_own(db):
    ingest.upsert_list(db, [item("nfj", 1)], "nfj")
    two = [item("jjit", 1, pay=pay(12_000, 16_000)), item("jjit", 2, pay=pay(20_000, 27_000), seniority=["Junior"])]
    ingest.upsert_list(db, two, "jjit")
    db.commit()
    assert len(db.scalars(select(Offer)).all()) == 3
    # The same portal's adverts at two pays are two jobs, however close
    ingest.upsert_list(db, [item("nfj", 1), item("nfj", 2, pay=pay(20_000, 27_500))], "nfj")
    db.commit()
    assert len(db.scalars(select(Offer)).all()) == 4


def test_an_advert_with_no_pay_joins_the_one_job_it_can_be(db):
    ingest.upsert_list(db, [item("nfj", 1)], "nfj")
    ingest.upsert_list(db, [item("jjit", 1, pay={"pay_raw": {}})], "jjit")
    db.commit()
    assert len(db.scalars(select(Offer)).all()) == 1
    # Two it could be: nothing says which, so it is kept apart
    ingest.upsert_list(db, [item("nfj", 5, title="Java Developer"), item("nfj", 6, title="Java Developer", pay=pay(15_000, 18_000))], "nfj")
    ingest.upsert_list(db, [item("jjit", 1, pay={"pay_raw": {}}), item("jjit", 7, title="Java Developer", pay={"pay_raw": {}})], "jjit")
    db.commit()
    assert len(db.scalars(select(Offer).where(Offer.title == "Java Developer")).all()) == 3


def test_a_title_told_anew_keeps_the_offer_and_its_pay(db):
    ingest.upsert_list(db, [item("nfj", 1)], "nfj")
    offer = db.scalar(select(Offer))
    ingest.apply_detail(db, offer, Detail(pay={"b2b_min": 20_000, "b2b_max": 28_000, "uop_min": 15_000, "uop_max": 20_000}))
    # A key kept under an older reading of the title: the list finds the offer by its advert and does not touch the pay
    offer.dedupe_key = "acme|senior fullstack developer k m|b2b20000-28000"
    db.commit()
    ingest.upsert_list(db, [item("nfj", 1)], "nfj")
    db.commit()
    assert len(db.scalars(select(Offer)).all()) == 1 and offer.dedupe_key == "acme|senior fullstack developer|b2b20000-28000"
    assert offer.uop_max == 20_000 and offer.pay_history == []


def test_an_offer_past_its_day_is_closed_and_a_prolonged_one_is_back(db):
    now = datetime.now(UTC)
    other = item("jjit", 2, title="Other", expires_at=now + timedelta(days=9))
    ingest.upsert_list(db, [item("jjit", 1, expires_at=now - timedelta(days=3)), other], "jjit")
    assert ingest.close_expired(db) == 1
    db.commit()
    db.expire_all()
    assert {o.title: o.active for o in db.scalars(select(Offer))} == {"Senior Fullstack Developer": False, "Other": True}
    ingest.upsert_list(db, [item("jjit", 1, expires_at=now + timedelta(days=30)), other], "jjit")
    assert ingest.close_expired(db) == 0
    # An offer of several adverts runs as long as the last of them: a page that ended earlier does not close it
    offer = db.scalar(select(Offer).where(Offer.title == "Other"))
    ingest.apply_detail(db, offer, Detail(expires_at=now + timedelta(days=2)))
    assert offer.expires_at > now + timedelta(days=8)


def test_the_page_adds_what_its_text_names(db):
    ingest.upsert_list(db, [item("jjit", 1, tags=["Java"])], "jjit")
    offer = db.scalar(select(Offer))
    ingest.apply_detail(db, offer, Detail(must=["Java"], requirements_html=ADVERT, whole=True))
    assert offer.must_skills == ["Java"] and offer.nice_skills == ["AWS", "Terraform"]
    assert "Kafka" in offer.text_skills and "Java" not in offer.text_skills and "Kubernetes" not in offer.text_skills
    assert offer.experience_years == 5 and offer.tasks[0] == "Rozwój usług w Spring Boot"
    # Read again, it says the same
    ingest.apply_detail(db, offer, Detail(must=["Java"], requirements_html=ADVERT, whole=True))
    assert offer.nice_skills == ["AWS", "Terraform"]
    assert facts_of(offer).role == "Fullstack"


def test_what_the_text_names_counts_in_the_score(db):
    ingest.upsert_list(db, [item("jjit", 1, tags=["Java"])], "jjit")
    offer = db.scalar(select(Offer))
    before = score({"java"}, Criteria(), offer).parts
    ingest.apply_detail(db, offer, Detail(must=["Java"], requirements_html=ADVERT, whole=True))
    named = {x.lower() for x in offer.text_skills}
    assert {"kafka", "postgresql"} <= named
    lacking, having = score({"java"}, Criteria(), offer).parts, score({"java"} | named, Criteria(), offer).parts
    # The one tag is had either way: before the page was read that was all of the required part
    assert before[0] == having[0] == 5.0
    # The text asks for more than the tag: without any of it a fifth of the part is gone (the text's cap), the tag's rest stays
    assert lacking[0] == 4.0
    assert score({"java", "kafka"}, Criteria(), offer).parts[0] > lacking[0]


class Refusing:
    """A portal that answers every page with an error."""

    asked = 0

    def _client(self):
        return contextlib.nullcontext()

    def fetch_detail(self, external_id: str, client) -> dict:
        self.asked += 1
        raise RuntimeError("429")

    def pause(self) -> None:
        pass


def test_a_portal_that_refuses_page_after_page_is_left_alone(db, monkeypatch):
    ingest.upsert_list(db, [item("jjit", n, title=f"Job {n}") for n in range(40)], "jjit")
    db.commit()
    portal = Refusing()
    monkeypatch.setitem(ingest.SOURCES, "jjit", portal)
    got = ingest.fetch_details(db, source="jjit")
    assert got["details"] == 0 and portal.asked == got["detail_failed"] == 12
