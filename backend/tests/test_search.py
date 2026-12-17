"""The eight requirements, checked in the sheet's order, and the score that orders what they leave."""

from types import SimpleNamespace

from rpjob.services.matching import score, years_asked
from rpjob.services.reading import Have
from rpjob.services.search import Criteria, Facts, funnel, matches


def advert(id: int = 1, **over) -> Facts:
    """A remote senior fullstack job with React required, paying 25 000 on B2B, asking for English B2."""
    base = {
        "id": id, "company_id": id, "role": "Fullstack", "levels": frozenset({"Senior"}), "mode": "remote",
        "cities": frozenset({"Kraków"}), "b2b_top": 25_000, "uop_top": 0,
        "skills": frozenset({"react", "typescript", "docker"}), "must": frozenset({"react"}), "languages": (("en", 4),),
    }
    return Facts(**{**base, **over})


def search(**over) -> Criteria:
    return Criteria.of({"languages": {"pl": 7, "en": 5}, **over})


def test_nothing_chosen_lets_every_advert_through():
    adverts = [advert(1, languages=()), advert(2, role="Backend", mode="office", languages=())]
    counts, left = funnel(Criteria(), adverts)
    assert counts == [2] * 9
    assert left == adverts


def test_the_funnel_counts_what_each_requirement_leaves_in_the_sheets_order():
    adverts = [
        advert(1),
        advert(2, skills=frozenset({"java"}), must=frozenset({"java"})),   # falls at the technologies
        advert(3, role="Backend"),                                          # at the role
        advert(4, levels=frozenset({"Junior"})),                            # at the level
        advert(5, mode="office", cities=frozenset({"Gdańsk"})),             # at the place
        advert(6, b2b_top=12_000),                                          # at the pay
        advert(7, b2b_top=0, uop_top=25_000),                               # at the contract (its B2B pay is not given)
        advert(8, languages=(("de", 4),)),                                  # at the language
        advert(9, must=frozenset({"react", "php"})),                        # at what is not wanted
    ]
    c = search(techs=["React"], roles=["Fullstack"], levels=["Senior"], cities=["Kraków"], min_pay=20_000, no_pay=True, contracts=["b2b"],
               excluded=["PHP"])
    counts, left = funnel(c, adverts)
    assert counts == [9, 8, 7, 6, 5, 4, 3, 2, 1]
    assert [f.id for f in left] == [1]


def test_any_of_the_technologies_or_all_of_them():
    both, one = advert(1), advert(2, skills=frozenset({"react"}))
    assert matches(search(techs=["React", "TypeScript"]), [both, one]) == [both, one]
    assert matches(search(techs=["React", "TypeScript"], techs_all=True), [both, one]) == [both]


def test_an_advert_that_names_no_level_fits_every_level():
    assert matches(search(levels=["Junior"]), [advert(levels=frozenset())]) != []


def test_remote_hybrid_and_office_are_asked_for_separately():
    remote, hybrid, office = advert(1), advert(2, mode="hybrid"), advert(3, mode="office")
    elsewhere = advert(4, mode="hybrid", cities=frozenset({"Gdańsk"}))
    every = [remote, hybrid, office, elsewhere]
    assert matches(search(cities=["Kraków"]), every) == [remote, hybrid, office]
    assert matches(search(cities=["Kraków"], remote=False), every) == [hybrid, office]
    assert matches(search(cities=["Kraków"], hybrid=False, office=False), every) == [remote]
    # No city named: any city
    assert matches(search(remote=False, office=False), every) == [hybrid, elsewhere]


def test_an_advert_without_pay_stays_only_when_asked_to():
    silent = advert(b2b_top=0)
    assert matches(search(min_pay=20_000), [silent]) == []
    assert matches(search(min_pay=20_000, no_pay=True), [silent]) == [silent]
    # No minimum: the pay is not looked at
    assert matches(search(), [silent]) == [silent]


def test_the_pay_counts_on_the_contract_asked_for():
    either = advert(b2b_top=30_000, uop_top=18_000)
    assert matches(search(min_pay=25_000), [either]) == [either]
    assert matches(search(min_pay=25_000, contracts=["uop"]), [either]) == []


def test_every_required_language_must_be_known_well_enough():
    c = search()  # Polish native, English C1
    assert matches(c, [advert(languages=(("en", 5),))]) != []
    assert matches(c, [advert(languages=(("en", 6),))]) == []          # asks for C2
    assert matches(c, [advert(languages=(("en", 4), ("de", 0)))]) == []  # German too, at any level
    assert matches(c, [advert(languages=(("pl", 0),))]) != []           # names no level
    # Someone who gave no language at all only gets adverts that require none
    assert matches(Criteria(), [advert()]) == []
    assert matches(Criteria(), [advert(languages=())]) != []


def test_not_wanted_looks_at_what_is_required_only():
    nice_to_have = advert(skills=frozenset({"react", "php"}))
    required = advert(skills=frozenset({"react", "php"}), must=frozenset({"react", "php"}))
    c = search(excluded=["PHP"])
    assert matches(c, [nice_to_have, required]) == [nice_to_have]


def test_criteria_keep_only_what_the_app_knows():
    asked = {"roles": ["Fullstack", "Wizard"], "levels": ["Senior", "Guru"], "contracts": ["b2b", "cash"], "languages": {"en": 5, "xx": 0}}
    c = Criteria.of(asked)
    assert (c.roles, c.levels, c.contracts, c.languages) == (("Fullstack",), ("Senior",), ("b2b",), (("en", 5),))


def offer(**over) -> SimpleNamespace:
    base = {"must_skills": ["React", "Node.js"], "nice_skills": ["Docker"], "seniority": ["Senior"], "b2b_min": 20_000, "b2b_max": 28_000,
            "uop_min": None, "uop_max": None, "mode": "remote", "cities": ["Kraków"]}
    return SimpleNamespace(**{**base, **over})


def test_the_score_is_the_sum_of_its_five_parts():
    have = {"react", "docker"}
    m = score(have, search(levels=["Senior"], cities=["Kraków"]), offer())
    assert m.parts == [2.5, 1.0, 1.5, 1.5, 1.0]
    assert m.score == 7.5


def test_the_score_falls_with_the_level_the_pay_and_the_place():
    have = {"react", "node.js"}
    c = search(levels=["Senior"], cities=["Kraków"], min_pay=40_000)
    m = score(have, c, offer(nice_skills=[], seniority=["Mid"], mode="office", cities=["Gdańsk"]))
    # every required skill; no nice-to-have listed: half; a neighbouring level; 28 of 40 thousand; another city
    assert m.parts == [5.0, 0.5, 0.9, 0.8, 0.6]
    assert score(have, c, offer(b2b_min=None, b2b_max=None)).parts[3] == 0.8  # no pay given: half of the part, rounded


FRONT = ["React", "Node.js", "TypeScript", "CSS"]


def required(have: set[str], **over) -> float:
    return score(have, search(), offer(**over)).parts[0]


def test_a_skill_the_advert_names_only_in_its_text_counts_half_a_tag():
    have = {"react", "node.js", "typescript", "css", "postgresql"}
    # Four tags, all had; of the two the text adds, one: 4 + 0.5 of 4 + 2 * 0.5
    assert required(have, must_skills=FRONT, text_skills=["Kafka", "PostgreSQL"]) == 4.5
    assert required(have, must_skills=FRONT, text_skills=["Kafka", "Java"]) == 4.0
    assert required(have | {"kafka"}, must_skills=FRONT, text_skills=["Kafka", "PostgreSQL"]) == 5.0
    # An advert whose text names nothing more is scored as before
    assert required(have, must_skills=FRONT, text_skills=[]) == required(have, must_skills=FRONT) == 5.0


def test_a_long_text_does_not_outvote_the_tags():
    text = ["Kafka", "Java", "Spring", "Kubernetes", "Terraform", "AWS", "Azure", "GCP", "Oracle", "Jenkins"]
    # Ten names in the text weigh a quarter of the one tag, not five times it: the tag keeps four fifths of the part,
    # so the text moves the part by one point of its five at most
    assert required({"react"}, must_skills=["React"], text_skills=text) == 4.0
    assert required({x.lower() for x in text}, must_skills=["React"], text_skills=text) == 1.0
    # Two names beside two tags are over the cap too: 1 of 2 + a quarter of 2
    assert required({"react"}, must_skills=["React", "CSS"], text_skills=text[:2]) == 2.0


def test_an_advert_that_tags_nothing_is_scored_by_its_text_with_less_certainty():
    text = ["React", "Kafka", "PostgreSQL"]
    assert required({"react", "kafka", "postgresql"}, must_skills=[], text_skills=text) == 3.8  # three quarters of the part
    assert required({"python"}, must_skills=[], text_skills=text) == 1.3                        # a quarter
    assert required({"react", "kafka"}, must_skills=[], text_skills=text) == 2.9
    # Nothing tagged, nothing named: nothing is known, half as before
    assert required({"react"}, must_skills=[], text_skills=[]) == required({"react"}, must_skills=[]) == 2.5


def test_the_text_moves_the_required_part_alone_and_no_name_counts_twice():
    have = {"react", "docker"}
    c = search(levels=["Senior"], cities=["Kraków"])
    plain, with_text = score(have, c, offer()), score(have, c, offer(text_skills=["Kafka", "PostgreSQL"]))
    assert plain.parts == [2.5, 1.0, 1.5, 1.5, 1.0] and with_text.parts == [2.0, 1.0, 1.5, 1.5, 1.0]
    assert with_text.score == 7.0
    # A name the tags already hold (required or nice to have) is not asked for once more by the text
    assert score(have, c, offer(text_skills=["React", "docker"])).parts == plain.parts


def level(years: int | None, c: Criteria | None = None, **over) -> float:
    """The level part for a person with that many years in the trade."""
    return score(Have({"react"}, years=years), c or search(), offer(**over)).parts[2]


def test_an_advert_that_names_no_years_asks_what_its_level_usually_asks():
    assert years_asked(offer(experience_years=None)) == 5 and years_asked(offer(seniority=["Mid"])) == 3
    assert years_asked(offer(seniority=["Lead"])) == years_asked(offer(seniority=["Expert"])) == years_asked(offer(seniority=["Head"])) == 5
    # A senior advert is taken to ask for five years whether it says so or not: three of five keep 0.6 of the part
    assert level(3, experience_years=None) == level(3, experience_years=5) == 0.9
    assert level(4) == 1.2 and level(5) == level(9) == 1.5
    # Never below 0.4 of the part, as with years the advert names
    assert level(1) == level(0) == 0.6
    # A mid advert: three years
    assert level(2, seniority=["Mid"]) == 1.0 and level(3, seniority=["Mid"]) == 1.5
    # On a level beside the one the search asks for, the years take their share of what is left: 0.9 * 3 / 5
    assert level(3, search(levels=["Mid"])) == 0.5


def test_the_adverts_own_years_stand_and_beginners_adverts_are_not_guessed_at():
    # What the advert says is believed over its level: a senior one asking for three years, a mid one asking for five
    assert years_asked(offer(experience_years=3)) == 3 and level(3, experience_years=3) == 1.5
    assert level(3, seniority=["Mid"], experience_years=5) == 0.9
    # A junior or trainee advert that names no years takes whoever starts
    assert years_asked(offer(seniority=["Junior"])) is None and years_asked(offer(seniority=["Trainee"])) is None
    assert level(0, seniority=["Junior"]) == 1.5
    # Of several levels the lowest counts: the advert takes such a person too
    assert years_asked(offer(seniority=["Mid", "Senior"])) == 3 and years_asked(offer(seniority=["Junior", "Mid"])) is None
    assert level(3, seniority=["Mid", "Senior"]) == 1.5
    # No level, or one we do not know: nothing to go by
    assert years_asked(offer(seniority=[])) is None and years_asked(offer(seniority=["Wizard"])) is None
    # A CV with no dated positions has no years to compare: the part is left alone
    assert level(None) == 1.5 and score({"react"}, search(), offer()).parts[2] == 1.5
