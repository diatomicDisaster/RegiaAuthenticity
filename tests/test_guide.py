from pathlib import Path

import pytest

from guide.pages import load_pages
from guide.rules import RulesError, load_items, load_section, load_taxonomy, parse_items, to_payload

ROOT = Path(__file__).resolve().parent.parent


@pytest.fixture(scope="module")
def taxonomy():
    return load_taxonomy(ROOT / "data" / "taxonomy.toml")


def test_blank_scope_expands(taxonomy):
    text = "- name: Palla\n  category: head\n  rulings:\n    - {rating: encouraged, genders: women, periods: all}\n"
    (item,) = parse_items(text, taxonomy, "clothing")
    (ruling,) = item.rulings
    assert ruling.periods == tuple(taxonomy["periods"])
    assert ruling.cultures == tuple(taxonomy["cultures"])
    assert ruling.ranks == tuple(taxonomy["ranks"])


def test_culture_scoped_rulings(taxonomy):
    text = (
        "- name: Nålebound socks\n"
        "  category: shoes\n"
        "  rulings:\n"
        "    - {rating: optional, info: Knitted, genders: [women], periods: [very early], cultures: [V]}\n"
        "    - {rating: allowable, genders: [women], periods: [very early], cultures: [english]}\n"
    )
    payload = to_payload(parse_items(text, taxonomy, "clothing"), taxonomy)
    (item,) = payload["tabs"][0]["items"]
    optional, allowable = item["rulings"]
    assert (optional["f"]["rating"], optional["f"]["culture"]) == (["optional"], ["viking"])
    assert (allowable["f"]["rating"], allowable["f"]["culture"]) == (["allowable"], ["english"])
    assert optional["info"] == "Knitted"
    assert "info" not in allowable


NESTED = (
    "- name: Wimple\n"
    "  category: head\n"
    "  rulings:\n"
    "    - info: Over a cap\n"
    "      genders: [women]\n"
    "      rulings:\n"
    "        - {rating: allowable, periods: [very-early], cultures: [english]}\n"
    "        - {rating: encouraged, periods: [mid, late]}\n"
    "    - {rating: unacceptable, info: Enclosed, genders: [women], periods: [angevin]}\n"
)


def test_nested_inherits(taxonomy):
    (item,) = parse_items(NESTED, taxonomy, "clothing")
    allowable, encouraged, enclosed = item.rulings
    assert (allowable.info, allowable.genders, allowable.cultures) == ("Over a cap", ("women",), ("english",))
    assert (encouraged.info, encouraged.periods, encouraged.cultures) == ("Over a cap", ("mid", "late"), tuple(taxonomy["cultures"]))
    assert enclosed.info == "Enclosed"


@pytest.mark.parametrize(
    "old, new, fragment",
    [
        ("      genders: [women]\n", "      genders: [women]\n      rating: optional\n", "not on the variant"),
        ("{rating: allowable,", "{rating: allowable, info: X,", "info belongs on the variant"),
        ("      rulings:\n", "      rulings: []\n      xrulings:\n", "non-empty list"),
    ],
)
def test_nested_errors(taxonomy, old, new, fragment):
    with pytest.raises(RulesError, match=fragment):
        parse_items(NESTED.replace(old, new, 1), taxonomy, "clothing")


LINKED = (
    "- name: Wimple\n"
    "  category: head\n"
    "  rulings:\n"
    "    - {rating: optional, info: 'Over a [cap] or [wide headband](Headband)', genders: [women], periods: all}\n"
    "- {name: Cap, category: head, rulings: [{rating: optional, genders: all, periods: all}]}\n"
    "- {name: Headband, category: head, rulings: [{rating: optional, genders: all, periods: all}]}\n"
)


def test_links_resolve(taxonomy):
    payload = to_payload(parse_items(LINKED, taxonomy, "clothing"), taxonomy)
    (ruling,) = payload["tabs"][0]["items"][0]["rulings"]
    assert ruling["info"] == "Over a cap or wide headband"
    assert ruling["parts"] == ["Over a ", ["cap", "cap"], " or ", ["wide headband", "headband"]]


def test_link_ids_qualified(taxonomy):
    text = LINKED + "- {name: Cap, category: legs, rulings: [{rating: optional, genders: all, periods: all}]}\n"
    with pytest.raises(RulesError, match="head: Cap; legs: Cap"):
        parse_items(text, taxonomy, "clothing")
    qualified = text.replace("[cap]", "[cap](legs: Cap)")
    ids = [item["id"] for item in to_payload(parse_items(qualified, taxonomy, "clothing"), taxonomy)["tabs"][0]["items"]]
    assert ids == ["wimple", "head-cap", "headband", "legs-cap"]


def test_link_unknown_target(taxonomy):
    with pytest.raises(RulesError, match="item 1 .*'Wimple'.*matches no item"):
        parse_items(LINKED.replace("(Headband)", "(Nowhere)"), taxonomy, "clothing")


def test_dates_narrow_periods(taxonomy):
    text = "- name: Veil\n  category: head\n  rulings:\n    - {rating: optional, genders: women, periods: [very late, angevin], dates: 1150-1215}\n"
    (item,) = parse_items(text, taxonomy, "clothing")
    (ruling,) = item.rulings
    assert ruling.periods == ("very-late", "angevin")
    assert ruling.ranges == ((1150, 1179), (1180, 1215))


def test_dates_outside_span(taxonomy):
    text = "- name: Veil\n  category: head\n  rulings:\n    - {rating: optional, genders: women, dates: 700-900}\n"
    with pytest.raises(RulesError, match=r"dates 700-900 must run forwards and stay within 793-1215"):
        parse_items(text, taxonomy, "clothing")


def test_bad_value_names_item(taxonomy):
    text = "- name: Hat\n  category: head\n  rulings:\n    - {rating: encouraged, genders: women, periods: medieval}\n"
    with pytest.raises(RulesError, match=r"item 1 \('Hat'\), ruling 1: periods 'medieval'"):
        parse_items(text, taxonomy, "clothing")


def test_bad_yaml_reports_line(taxonomy):
    with pytest.raises(RulesError, match=r"YAML syntax error at line \d+"):
        parse_items("- name: Hat\n  category: [head\n", taxonomy, "clothing")


def test_bad_encoding(taxonomy, tmp_path):
    path = tmp_path / "clothing.yaml"
    path.write_bytes("- name: Nålebound socks\n".encode("cp1252"))
    with pytest.raises(RulesError, match="not UTF-8"):
        load_section(path, taxonomy, "clothing")


def test_shipped_data_loads(taxonomy):
    items = load_items(ROOT / "data", taxonomy)
    assert {item.section for item in items} <= set(taxonomy["sections"])
    assert items


def test_md_links(tmp_path):
    (tmp_path / "a.md").write_text(
        "---\ntitle: A\norder: 2\n---\n[b](b.md?x=1#y) [ext](https://example.org/x.md)\n", encoding="utf-8"
    )
    (tmp_path / "b.md").write_text("# B\n", encoding="utf-8")
    page_a, page_b = load_pages(tmp_path)
    assert 'href="b.html?x=1#y"' in page_a.html
    assert 'href="https://example.org/x.md"' in page_a.html
    assert page_b.title == "B"
