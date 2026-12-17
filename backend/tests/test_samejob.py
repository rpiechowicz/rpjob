"""One job on two portals is one offer: told by what the two adverts say once their pages are read, with the title or
the pay to bear it out. What people left on either is kept, and tomorrow's lists find it still one."""

from datetime import UTC, date, datetime
from types import SimpleNamespace

from sqlalchemy import select
from test_ingest import detail, item, posting

from rpjob.models import Application, Offer, OfferSource, UserOffer
from rpjob.services import ingest, samejob
from rpjob.sources import nfj

LINES = [
    "Minimum pięć lat doświadczenia w budowaniu aplikacji webowych w React i TypeScript",
    "Bardzo dobra znajomość Node.js oraz projektowania interfejsów REST i GraphQL",
    "Doświadczenie w pracy z relacyjnymi bazami danych, najlepiej PostgreSQL",
    "Umiejętność pisania testów jednostkowych i integracyjnych w Jest oraz Playwright",
    "Praktyka w prowadzeniu przeglądów kodu i wdrażaniu młodszych osób w zespole",
    "Swobodna komunikacja po angielsku w mowie i piśmie na poziomie B2",
]
TASKS = [
    "Rozwój panelu klienta dla międzynarodowej platformy płatniczej w zespole produktowym",
    "Projektowanie nowych usług wspólnie z zespołem architektów i analityków biznesowych",
    "Dbanie o wydajność, bezpieczeństwo i dostępność aplikacji działającej na produkcji",
]
#: Another job altogether
OTHER = [
    "Co najmniej trzy lata pracy przy utrzymaniu klastrów Kubernetes w chmurze Azure",
    "Znajomość narzędzi Terraform i Ansible w codziennej automatyzacji infrastruktury",
    "Doświadczenie w budowaniu potoków CI/CD w GitLab oraz monitoringu w Grafanie",
    "Gotowość do pełnienia dyżurów on-call raz na sześć tygodni w rotacji",
    "Wykształcenie wyższe techniczne lub równoważne doświadczenie zawodowe w branży",
    "Dobra organizacja pracy własnej i odpowiedzialność za powierzone środowiska klienta",
]
OTHER_TASKS = [
    "Utrzymanie środowisk testowych i produkcyjnych dla kilku zespołów programistów",
    "Automatyzacja wdrożeń oraz reagowanie na awarie zgłaszane przez system monitoringu",
    "Przygotowywanie dokumentacji technicznej i przeglądów po każdym większym incydencie",
]
#: The company's own paragraph, the same in its every advert
ABOUT = (
    "Acme od dwudziestu lat buduje oprogramowanie dla banków i firm ubezpieczeniowych w całej Europie.\n"
    "Oferujemy prywatną opiekę medyczną, kartę sportową oraz budżet szkoleniowy dla każdej osoby w zespole."
)
FAR = (15_000, 21_000)


def ad(n: int, portal: str, title: str = "Senior Fullstack Developer", pay: tuple[int, int] | None = (20_000, 28_000),
       lines: list[str] = LINES, tasks: list[str] = TASKS, company: str = "acme", company_id: int = 1, about: str = ABOUT,
       kind: str = "b2b") -> samejob.Advert:
    """An advert as the rule sees it."""
    amounts = dict.fromkeys(("b2b_min", "b2b_max", "uop_min", "uop_max"))
    if pay:
        amounts[f"{kind}_min"], amounts[f"{kind}_max"] = pay
    groups = [{"kind": "experience", "items": lines}]
    row = SimpleNamespace(id=n, company_id=company_id, title=title, requirement_groups=groups, tasks=tasks, description=about, **amounts)
    return samejob.advert(row, company, [portal])


def test_one_text_with_the_title_or_the_pay_is_one_job():
    first = ad(1, "nfj")
    # The same title: each portal counts a month's pay its own way, and names the level its own way
    assert samejob.same_jobs([first, ad(2, "jjit", pay=FAR)]) == [[1, 2]]
    assert samejob.same_jobs([first, ad(2, "jjit", pay=None)]) == [[1, 2]]
    # The same pay under another title
    assert samejob.same_jobs([first, ad(2, "jjit", title="React Engineer (bankowość)", pay=(20_160, 28_000))]) == [[1, 2]]
    # Neither: one text of the company's for two jobs
    assert samejob.same_jobs([first, ad(2, "jjit", title="React Engineer", pay=FAR)]) == []
    assert samejob.same_jobs([first, ad(2, "jjit", title="React Engineer", pay=None)]) == []
    # A B2B rate and a contract's pay say nothing of each other
    assert samejob.same_jobs([first, ad(2, "jjit", title="React Engineer", kind="uop")]) == []
    # Another text under the same title and pay: two jobs (and the company's own paragraph makes them no more alike)
    assert samejob.same_jobs([first, ad(2, "jjit", pay=(21_000, 28_000), lines=OTHER, tasks=OTHER_TASKS)]) == []
    assert samejob.alike(first, ad(2, "jjit", lines=OTHER, tasks=OTHER_TASKS)) == 0


def test_a_company_that_words_several_jobs_alike_gets_each_joined_to_its_own():
    # On a contract of employment and on B2B, on both portals, all four with one text
    adverts = [
        ad(1, "nfj", title="Java Engineer", pay=(14_000, 22_000), kind="uop"),
        ad(2, "nfj", title="Java Consultant", pay=(21_000, 27_000)),
        ad(3, "jjit", title="Java Engineer", pay=(14_000, 22_000), kind="uop"),
        ad(4, "jjit", title="Java Consultant", pay=(21_000, 27_000)),
    ]
    assert sorted(samejob.same_jobs(adverts)) == [[1, 3], [2, 4]]
    # Two adverts a portal keeps apart are two jobs: the third goes with the one whose pay agrees too, the other stays alone
    twins = [ad(1, "nfj"), ad(2, "jjit", pay=FAR), ad(3, "jjit")]
    assert samejob.same_jobs(twins) == [[1, 3]]
    assert samejob.same_jobs([ad(1, "nfj"), ad(2, "nfj", pay=FAR)]) == []
    # Three portals, one job
    third = ad(3, "solid", title="Fullstack Developer (React, Node.js)")
    assert samejob.same_jobs([ad(1, "nfj"), ad(2, "jjit", pay=FAR), third]) == [[1, 2, 3]]


def test_texts_alike_in_part_need_the_title_and_the_pay():
    first = ad(1, "nfj")
    # The requirements are the same, the tasks are worded anew
    def partly(**over):
        return ad(2, "jjit", tasks=OTHER_TASKS, **over)
    assert samejob.PARTLY <= samejob.alike(first, partly()) < samejob.ALIKE
    assert samejob.same_jobs([first, partly()]) == [[1, 2]]
    assert samejob.same_jobs([first, partly(pay=FAR)]) == []
    assert samejob.same_jobs([first, partly(title="React Engineer")]) == []


def test_a_bullet_counts_the_same_wherever_the_portal_put_it():
    first = ad(1, "nfj")
    # One portal hands the tasks over as tasks, the other leaves them in the page's text, full stops and all
    in_text = ad(2, "jjit", tasks=[], about=ABOUT + "\nTwoje zadania:\n" + "\n".join(f"{t}." for t in TASKS))
    assert samejob.alike(first, in_text) == 1
    # A page whose requirements were found under no heading: the other advert's are looked for in its text
    unread = ad(2, "jjit", lines=[], tasks=[], about="\n".join([ABOUT, *LINES, *TASKS]))
    assert samejob.alike(first, unread) == 1 and samejob.same_jobs([first, unread]) == [[1, 2]]
    # Too short a text says nothing
    assert samejob.alike(ad(1, "nfj", lines=LINES[:1], tasks=[]), ad(2, "jjit", lines=LINES[:1], tasks=[], about="")) == 0


def test_companies_whose_names_begin_alike_are_one_and_two_recruiters_are_not():
    assert samejob.name_words("gft poland") == samejob.name_words("gft polska") == ("gft",)
    assert samejob.akin(("sii",), ("sii",)) and samejob.akin(("sollers", "consulting"), ("sollers", "consulting", "sp", "z.o.o"))
    assert not samejob.akin(("it", "factory"), ("it", "kontrakt")) and not samejob.akin((), ("acme",))
    first = ad(1, "nfj", company="acme polska")
    assert samejob.same_jobs([first, ad(2, "jjit", company="acme", company_id=2)]) == [[1, 2]]
    assert samejob.same_jobs([first, ad(2, "jjit", company="acme software house", company_id=2)]) == [[1, 2]]
    # The same opening advertised by another recruiter is that recruiter's offer
    assert samejob.same_jobs([first, ad(2, "jjit", company="other recruiters", company_id=2)]) == []
    assert samejob.same_jobs([first, ad(2, "jjit", company="acmeria", company_id=2)]) == []


# --- in the database -----------------------------------------------------------------------------


def pay(low: int, high: int) -> dict:
    return {"b2b_min": low, "b2b_max": high, "pay_raw": {"b2b": {"min": float(low), "max": float(high)}}}


def page(db, external_id: str, lines: list[str] = LINES, tasks: list[str] = TASKS) -> Offer:
    """The page of an advert some list brought, read."""
    src = db.scalar(select(OfferSource).where(OfferSource.external_id == external_id))
    src.raw_detail, src.detail_fetched_at = {"id": external_id}, datetime.now(UTC)
    offer = src.offer
    offer.requirement_groups, offer.tasks = [{"kind": "experience", "items": lines}], tasks
    offer.description, offer.has_detail = ABOUT, True
    db.flush()
    return offer


#: What JustJoin says of the job NFJ lists as item("nfj", 1): another pay, another level, a company named a little otherwise
JJIT = {"company": "Acme Polska", "pay": pay(15_000, 21_000), "seniority": ["Mid"], "mode": "hybrid", "cities": ["Warszawa"]}


def nfj_list(db) -> dict:
    return ingest.upsert_list(db, [item("nfj", 1)], "nfj")


def jjit_list(db) -> dict:
    return ingest.upsert_list(db, [item("jjit", 1, **JJIT), item("jjit", 2, title="DevOps Engineer")], "jjit")


def both(db) -> tuple[Offer, Offer]:
    """One job as NFJ lists it and as JustJoin does, beside another job of JustJoin's; every page read. The lists
    alone make two offers of the one job: neither the company's name nor the pay is the same."""
    nfj_list(db)
    jjit_list(db)
    page(db, "jjit-2", OTHER, OTHER_TASKS)
    first, second = page(db, "nfj-1"), page(db, "jjit-1")
    assert first.id != second.id
    return first, second


def test_two_offers_that_are_one_job_become_one(db):
    first, second = both(db)
    first_id, second_id, seen = first.id, second.id, first.first_seen_at
    assert samejob.join_same(db) == 1
    db.commit()
    db.expire_all()
    # The one seen first stays, with both postings and what either portal said of the job
    assert db.get(Offer, second_id) is None and len(db.scalars(select(Offer)).all()) == 2
    one = db.get(Offer, first_id)
    assert sorted(x.source for x in one.sources) == ["jjit", "nfj"] and all(x.active for x in one.sources)
    assert one.cities == ["Kraków", "Warszawa"] and one.mode == "remote" and one.seniority == ["Senior", "Mid"]
    assert (one.b2b_min, one.b2b_max) == (20_000, 28_000) and one.first_seen_at == seen and one.company.name == "Acme"
    # Nothing is left to join
    assert samejob.join_same(db) == 0


def test_tomorrows_lists_find_the_joined_offer_still_one(db):
    first_id = both(db)[0].id
    samejob.join_same(db)
    db.commit()
    for _ in range(2):
        for stats in (nfj_list(db), jjit_list(db)):
            assert (stats["created"], stats["gone"]) == (0, 0)
        db.commit()
    db.expire_all()
    one = db.get(Offer, first_id)
    # Neither portal's figure is a change of pay, and the offer is the one it was
    assert len(db.scalars(select(Offer)).all()) == 2 and len(one.sources) == 2
    assert one.b2b_max == 28_000 and one.pay_history == [] and one.has_detail
    # The advert that leaves its portal leaves the offer on the other
    ingest.upsert_list(db, [item("nfj", 2, title="Backend Developer")], "nfj")
    db.commit()
    db.expire_all()
    assert one.active and [x.source for x in one.sources if x.active] == ["jjit"]


def test_what_people_left_on_either_offer_is_kept(db, make_user):
    ola, jan = make_user(), make_user("jan@example.com")
    first, second = both(db)
    first_id, second_id = first.id, second.id
    opened = datetime(2026, 12, 1, tzinfo=UTC)
    # Ola applied to the later one and rejected the earlier; Jan saved the later one and only opened the earlier
    db.add_all([
        Application(user_id=ola.id, offer_id=second_id, sent_on=date(2026, 12, 10)),
        UserOffer(user_id=ola.id, offer_id=first_id, saved=False, gone=True),
        UserOffer(user_id=jan.id, offer_id=second_id, saved=True, gone=False, seen_at=datetime(2026, 12, 5, tzinfo=UTC)),
        UserOffer(user_id=jan.id, offer_id=first_id, saved=False, gone=False, seen_at=opened),
    ])
    db.commit()
    assert samejob.join_same(db) == 1
    db.commit()
    db.expire_all()
    # The offer somebody applied to is the one that stays, though it was seen later
    assert db.get(Offer, first_id) is None and db.get(Offer, second_id).active
    assert [(a.user_id, a.offer_id) for a in db.scalars(select(Application))] == [(ola.id, second_id)]
    marks = {m.user_id: m for m in db.scalars(select(UserOffer))}
    assert set(marks) == {ola.id, jan.id} and all(m.offer_id == second_id for m in marks.values())
    assert marks[ola.id].gone and not marks[ola.id].saved
    # Marked on both: opened when the first was, saved if either was, rejected only if both were
    assert marks[jan.id].saved and not marks[jan.id].gone and marks[jan.id].seen_at == opened


def test_two_applications_of_one_person_keep_two_offers(db, make_user):
    ola = make_user()
    db.add_all([Application(user_id=ola.id, offer_id=o.id, sent_on=date(2026, 12, 10)) for o in both(db)])
    db.commit()
    assert samejob.join_same(db) == 0 and len(db.scalars(select(Offer)).all()) == 3


def test_only_offers_listed_now_whose_page_was_read_are_joined(db):
    nfj_list(db)
    jjit_list(db)
    page(db, "nfj-1")
    # The other portal's page is not read yet: there is no text to go by
    assert samejob.join_same(db) == 0
    # An advert no portal lists any more is nobody's twin
    ingest.upsert_list(db, [item("solid", 1, pay=pay(26_000, 33_000))], "solid")
    gone = page(db, "solid-1")
    gone.sources[0].active, gone.active = False, False
    db.commit()
    assert samejob.join_same(db) == 0 and len(db.scalars(select(Offer)).all()) == 4
    page(db, "jjit-1")
    assert samejob.join_same(db) == 1


def test_a_fetch_joins_them_once_its_pages_are_read(db, monkeypatch):
    # JustJoin's advert is in, its page read; the company is "Firma 1 Polska" there and "Firma 1" on NFJ
    twin = item("jjit", 1, company="Firma 1 Polska", title="Backend Developer 1", pay=pay(20_000, 25_000))
    ingest.upsert_list(db, [twin], "jjit")
    page(db, "jjit-1")
    db.commit()
    bullets = "<ul>" + "".join(f"<li>{x}</li>" for x in LINES) + "</ul>"
    said = detail(requirements={"musts": [{"value": "Python"}], "nices": [], "description": bullets}, specs={"dailyTasks": TASKS})
    monkeypatch.setattr(nfj, "fetch_detail", lambda external_id, client: said)
    monkeypatch.setattr(nfj, "pause", lambda: None)
    # The list alone makes a second offer of it
    assert ingest.run_source(db, "nfj", skip_details=True, postings=[posting(1)]).stats["created"] == 1
    run = ingest.run_source(db, "nfj", postings=[posting(1)])
    assert run.status == "ok" and run.stats["details"] == 1 and run.stats["same"] == 1
    db.expire_all()
    one = db.scalar(select(Offer))
    assert sorted(x.source for x in one.sources) == ["jjit", "nfj"] and one.company.name == "Firma 1 Polska"
    # The next day's fetch has nothing to read anew and nothing to join
    again = ingest.run_source(db, "nfj", postings=[posting(1)])
    assert (again.stats["created"], again.stats["details"], again.stats["same"]) == (0, 0, 0)
