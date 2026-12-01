"""The eight requirements, checked in the sheet's order, and the score that orders what they leave."""

from types import SimpleNamespace

from rpjob.services.matching import score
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
