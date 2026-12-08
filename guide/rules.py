"""Loads, validates and normalises the kit rulings in ``data/<section>.yaml``.

A section file is a list of items, one per thing (a single "Belt"). Each item has a ``name``
(plus optional ``group``), a ``category`` and one or more ``rulings``. A ruling gives a rating
together with the scope (genders, periods, cultures, ranks) in which it holds and, optionally,
an ``info`` naming the variant it is about ("Leather; buckled"), so the same item can be Optional
for Vikings and Allowable for the English, and one variant can differ from another. Optional
``dates`` (inclusive year ranges such as ``1150-1215``) narrow the ruling's ``periods`` to an exact
window; ``periods`` that the window does not touch are dropped.

Rulings about one variant can be nested under it: an entry with a ``rulings`` list gives the ``info`` and any
shared scope once, and each nested ruling adds its ``rating`` and its own scope. Nesting is flattened on load, so
the rest of the pipeline sees only plain rulings.

An ``info`` can link to other items of the same section: ``[cap]`` links to the item named "Cap" and
``[wide headband](Headband)`` links to "Headband" under another label. Where a name is shared by
several items, the target is qualified as ``category: name`` or ``category: group: name``. Every link must
resolve to exactly one item, so renaming an item breaks the build instead of leaving a dead link.

Every scope is expanded to an explicit tuple of keys, so consumers match by set intersection
with no special cases. An omitted ``cultures`` or ``ranks`` means "no restriction", and ``all``
stands for every value. A section whose ``facets`` omit ``gender``
or ``period`` has no such key and applies to all values.
"""

import json
import re
import tomllib
from collections import Counter
from dataclasses import dataclass
from pathlib import Path

import yaml

ITEM_KEYS = ("name", "category", "group", "rulings")
RULING_KEYS = ("rating", "info", "genders", "periods", "dates", "cultures", "ranks", "restricted", "note")
# [label] links to the item of that name; [label](target) links to another item (see resolve_link)
LINK_PATTERN = re.compile(r"\[([^\[\]]+)\](?:\(([^()]*)\))?")
RESTRICTED_SPELLINGS = {"r", "restricted", "yes", "y", "true"}

# Derived from the `restricted` key rather than stored, so it has no taxonomy entry.
RESTRICTION_LABELS = {"unrestricted": "Unrestricted", "restricted": "Restricted [R]"}


class RulesError(ValueError):
    """Carries every problem found in the data files so an editor can fix them in one pass."""

    def __init__(self, problems):
        super().__init__("\n".join(problems))
        self.problems = list(problems)


@dataclass(frozen=True)
class Ruling:
    """A rating, the variant it is about, and the scope (gender, period, culture, rank) it holds in."""

    rating: str
    info: str
    genders: tuple[str, ...]
    periods: tuple[str, ...]
    cultures: tuple[str, ...]
    ranks: tuple[str, ...]
    restricted: bool
    note: str
    ranges: tuple[tuple[int, int], ...] = ()
    # ``info`` split into plain text and (label, target) links; empty when ``info`` has no links
    parts: tuple = ()


@dataclass(frozen=True)
class Item:
    section: str
    category: str
    name: str
    group: str
    rulings: tuple[Ruling, ...]


def slugify(text):
    return re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-")


def qualified(item):
    """The unambiguous spelling of an item as a link target."""
    return ": ".join(filter(None, [item.category, item.group, item.name]))


def resolve_link(target, items, categories):
    """Returns ``(item, None)`` for the one item ``target`` names, else ``(None, problem)``.

    A bare name matches by name alone; ``category: name`` matches an item with no group and
    ``category: group: name`` one with that group. ``categories`` maps spellings to category keys.
    """
    *qualifiers, name = (piece.strip().lower() for piece in target.split(":"))
    if len(qualifiers) > 2 or not name:
        return None, f"link target {target!r} must look like 'name', 'category: name' or 'category: group: name'"

    def fits(item):
        if item.name.lower() != name:
            return False
        if not qualifiers:
            return True
        group = qualifiers[1] if len(qualifiers) == 2 else ""
        return categories.get(slugify(qualifiers[0])) == item.category and item.group.lower() == group

    found = [item for item in items if fits(item)]
    if len(found) == 1:
        return found[0], None
    if not found:
        return None, f"link target {target!r} matches no item in this file; check the spelling"
    return None, f"link target {target!r} matches several items; use one of: {'; '.join(map(qualified, found))}"


def item_key(item):
    return (item.category, item.name.lower(), item.group.lower())


def item_ids(items):
    """Maps each item's key to a URL-safe id: its name, qualified by category and group only when names clash."""
    clashes = Counter(slugify(item.name) for item in items)

    def make(item):
        name = slugify(item.name)
        if clashes[name] == 1:
            return name
        return "-".join(filter(None, [slugify(item.category), slugify(item.group), name]))

    return {item_key(item): make(item) for item in items}


def load_taxonomy(path):
    with open(path, "rb") as handle:
        return tomllib.load(handle)


def _aliases(entries):
    """Maps each spelling an editor may type (key, label or code) onto its key."""
    aliases = {}
    for key, entry in entries.items():
        spellings = [key]
        if isinstance(entry, str):
            spellings.append(entry)
        else:
            spellings += [entry["label"], entry.get("code", "")]
        aliases.update({slugify(s): key for s in spellings if s})
    return aliases


class _ItemParser:
    """Resolves value spellings against the taxonomy, collecting errors rather than raising."""

    def __init__(self, taxonomy, section):
        self.taxonomy = taxonomy
        self.section = section
        self.facets = taxonomy["sections"][section]["facets"]
        self.errors = []
        self.vocab = {
            name: _aliases(taxonomy[name]) for name in ("genders", "periods", "cultures", "ranks", "ratings")
        }
        self.categories = _aliases(taxonomy["sections"][section]["categories"])
        self.seen = {}
        self.links = []

    def _error(self, where, message):
        self.errors.append(f"{self.section}.yaml: {where}: {message}")

    def _unknown(self, where, column, value, valid):
        self._error(where, f"{column} {value!r} is not recognised; use one of: {', '.join(valid)}")

    def text(self, where, column, value, *, required=False):
        if value is None:
            if required:
                self._error(where, f"{column} is missing")
            return ""
        if not isinstance(value, str):
            self._error(where, f"{column} must be text; put it in quotes")
            return ""
        value = value.strip()
        if required and not value:
            self._error(where, f"{column} is empty")
        return value

    def single(self, where, column, value, aliases):
        if not isinstance(value, str):
            self._error(where, f"{column} is missing or not text")
            return None
        key = aliases.get(slugify(value))
        if key is None:
            self._unknown(where, column, value, sorted(set(aliases.values())))
        return key

    def many(self, where, column, value, aliases, everything, *, required):
        """Returns the keys named in ``value`` in taxonomy order; ``all`` selects every key."""
        if value in (None, "", []):
            if required:
                self._error(where, f"{column} is missing; use 'all' for every value")
            return tuple(everything)
        found = set()
        for piece in [value] if isinstance(value, str) else value:
            if not isinstance(piece, str):
                self._error(where, f"{column} entries must be text; put {piece!r} in quotes")
                continue
            # a whole piece is tried first so labels containing spaces ("very early") resolve
            for word in [piece] if slugify(piece) in aliases | {"all": ""} else piece.replace(",", " ").split():
                slug = slugify(word)
                if slug == "all":
                    found.update(everything)
                elif slug in aliases:
                    found.add(aliases[slug])
                else:
                    self._unknown(where, column, word, [*everything, "all"])
        return tuple(key for key in everything if key in found)

    def _scope(self, where, ruling, facet, key, vocab, everything):
        if facet in self.facets:
            return self.many(where, key, ruling.get(key), self.vocab[vocab], everything, required=True)
        if key in ruling:
            self._error(where, f"{key} is not used in the {self.section} section; remove it")
        return tuple(everything)

    def _dates(self, where, value):
        """Parses ``dates`` into inclusive (start, end) years inside the guide's span."""
        periods = self.taxonomy["periods"].values()
        span = (min(p["start"] for p in periods), max(p["end"] for p in periods))
        found = []
        for piece in value if isinstance(value, list) else [value]:
            if isinstance(piece, int) and not isinstance(piece, bool):
                low = high = piece
            elif isinstance(piece, str) and (match := re.fullmatch(r"\s*(\d{3,4})\s*(?:[-–]\s*(\d{3,4})\s*)?", piece)):
                low, high = int(match[1]), int(match[2] or match[1])
            else:
                self._error(where, f"dates {piece!r} must look like 1150-1215 or a single year")
                continue
            if low > high or low < span[0] or high > span[1]:
                self._error(where, f"dates {low}-{high} must run forwards and stay within {span[0]}-{span[1]}")
                continue
            found.append((low, high))
        return found

    def _windows(self, where, periods, dates):
        """Returns the periods a ruling touches and the year ranges it covers, one per period piece."""
        if "period" not in self.facets:
            return periods, ()
        touched, ranges = [], []
        for key, period in self.taxonomy["periods"].items():
            if key not in periods:
                continue
            start, end = period["start"], period["end"]
            pieces = (
                [(start, end)]
                if dates is None
                else [(max(start, low), min(end, high)) for low, high in dates if max(start, low) <= min(end, high)]
            )
            if pieces:
                touched.append(key)
                ranges += pieces
        if dates and not ranges:
            self._error(where, "dates do not overlap any of the listed periods")
        return tuple(touched), tuple(ranges)

    def _info(self, where, text):
        """Splits ``info`` into plain text and links, recording each link target for later checking."""
        if not LINK_PATTERN.search(text):
            return text, ()
        parts, position = [], 0
        for match in LINK_PATTERN.finditer(text):
            if match.start() > position:
                parts.append(text[position : match.start()])
            label = match[1].strip()
            target = (match[2] if match[2] is not None else label).strip()
            self.links.append((where, target))
            parts.append((label, target))
            position = match.end()
        if position < len(text):
            parts.append(text[position:])
        plain = "".join(part if isinstance(part, str) else part[0] for part in parts)
        return plain, tuple(parts)

    def check_links(self, items):
        """Reports every link whose target does not name exactly one item."""
        for where, target in self.links:
            _, problem = resolve_link(target, items, self.categories)
            if problem:
                self._error(where, problem)

    def ruling(self, where, entry):
        taxonomy = self.taxonomy
        if not isinstance(entry, dict):
            self._error(where, "must be a mapping such as {rating: optional, periods: all}")
            return None
        for key in entry:
            if key not in RULING_KEYS:
                self._error(where, f"unknown key {key!r}; allowed: {', '.join(RULING_KEYS)}")
        restricted = entry.get("restricted", False)
        if not isinstance(restricted, bool):
            restricted = str(restricted).lower() in RESTRICTED_SPELLINGS
            if not restricted:
                self._error(where, f"restricted {entry['restricted']!r} must be true or false")
        dates = None
        if "dates" in entry:
            if "period" not in self.facets:
                self._error(where, f"dates is not used in the {self.section} section; remove it")
            else:
                dates = self._dates(where, entry["dates"])
        if dates is not None and "periods" not in entry:
            periods = tuple(taxonomy["periods"])
        else:
            periods = self._scope(where, entry, "period", "periods", "periods", taxonomy["periods"])
        periods, ranges = self._windows(where, periods, dates)
        info, parts = self._info(where, self.text(where, "info", entry.get("info")))
        return Ruling(
            rating=self.single(where, "rating", entry.get("rating"), self.vocab["ratings"]),
            info=info,
            genders=self._scope(where, entry, "gender", "genders", "genders", taxonomy["genders"]),
            periods=periods,
            cultures=self.many(where, "cultures", entry.get("cultures"), self.vocab["cultures"], taxonomy["cultures"], required=False),
            ranks=self.many(where, "ranks", entry.get("ranks"), self.vocab["ranks"], taxonomy["ranks"], required=False),
            restricted=restricted,
            note=self.text(where, "note", entry.get("note")),
            ranges=ranges,
            parts=parts,
        )

    def _expand(self, where, rulings):
        """Yields a (location, mapping) pair per ruling, merging a variant's shared keys into each child.

        An entry with a nested ``rulings`` list is a variant: its keys are defaults for the children, which win on
        conflict. ``info`` belongs to the variant alone, so a child cannot move to another variant.
        """
        for index, raw in enumerate(rulings, start=1):
            here = f"{where}, ruling {index}"
            if not (isinstance(raw, dict) and "rulings" in raw):
                yield here, raw
                continue
            shared = {key: value for key, value in raw.items() if key != "rulings"}
            if "rating" in shared:
                self._error(here, "rating belongs on the nested rulings, not on the variant")
            children = raw["rulings"]
            if not isinstance(children, list) or not children:
                self._error(here, "nested rulings must be a non-empty list")
                continue
            for number, child in enumerate(children, start=1):
                place = f"{here}, nested ruling {number}"
                if isinstance(child, dict) and ("rulings" in child or "info" in child):
                    key = "rulings" if "rulings" in child else "info"
                    self._error(place, f"{key} is not allowed here; nesting is one level and info belongs on the variant")
                    continue
                yield place, {**shared, **child} if isinstance(child, dict) else child

    def item(self, number, entry):
        where = f"item {number}"
        if not isinstance(entry, dict):
            self._error(where, "must be a mapping with name, category and rulings")
            return None
        name = self.text(where, "name", entry.get("name"), required=True)
        where = f"item {number} ({name!r})"
        for key in entry:
            if key not in ITEM_KEYS:
                self._error(where, f"unknown key {key!r}; allowed: {', '.join(ITEM_KEYS)}")
        category = self.single(where, "category", entry.get("category"), self.categories)
        group = self.text(where, "group", entry.get("group"))
        rulings = entry.get("rulings")
        if not isinstance(rulings, list) or not rulings:
            self._error(where, "rulings must be a non-empty list")
            rulings = []
        parsed = tuple(
            ruling for location, raw in self._expand(where, rulings) if (ruling := self.ruling(location, raw)) is not None
        )
        identity = (category, name.lower(), group.lower())
        if identity in self.seen:
            self._error(where, f"duplicates item {self.seen[identity]}; merge their rulings")
        self.seen.setdefault(identity, number)
        return Item(self.section, category, name, group, parsed)


def parse_items(text, taxonomy, section):
    """Parses one section's YAML text into items ordered by category (file order within)."""
    try:
        entries = yaml.safe_load(text)
    except yaml.YAMLError as exc:
        mark = getattr(exc, "problem_mark", None)
        place = f" at line {mark.line + 1}, column {mark.column + 1}" if mark else ""
        problem = getattr(exc, "problem", None) or str(exc)
        raise RulesError([f"{section}.yaml: YAML syntax error{place}: {problem}"]) from exc
    if entries is None:
        entries = []
    if not isinstance(entries, list):
        raise RulesError([f"{section}.yaml: the file must be a list of items, each starting with '- name:'"])
    parser = _ItemParser(taxonomy, section)
    items = [item for number, entry in enumerate(entries, start=1) if (item := parser.item(number, entry))]
    parser.check_links(items)
    if parser.errors:
        raise RulesError(parser.errors)
    categories = list(taxonomy["sections"][section]["categories"])
    return sorted(items, key=lambda item: categories.index(item.category))


def load_section(path, taxonomy, section):
    path = Path(path)
    try:
        text = path.read_bytes().decode("utf-8-sig")
    except UnicodeDecodeError as exc:
        raise RulesError(
            [f"{path.name} is not UTF-8 (bad byte at position {exc.start}); re-save it as UTF-8"]
        ) from exc
    except FileNotFoundError as exc:
        raise RulesError([f"{path.name} not found in {path.parent}"]) from exc
    return parse_items(text, taxonomy, section)


def load_items(data_dir, taxonomy):
    """Loads ``<section>.yaml`` for every section that has a file, reporting all problems together.

    A section without a file has no tab.
    """
    items, problems = [], []
    for section in taxonomy["sections"]:
        path = Path(data_dir) / f"{section}.yaml"
        if not path.exists():
            continue
        try:
            items += load_section(path, taxonomy, section)
        except RulesError as exc:
            problems += exc.problems
    if problems:
        raise RulesError(problems)
    return items


def _options(entries, *, hint=None, extra=None):
    options = []
    for key, entry in entries.items():
        label = entry if isinstance(entry, str) else entry["label"]
        option = {"value": key, "label": label}
        if hint and not isinstance(entry, str):
            option["hint"] = hint(entry)
        if extra and not isinstance(entry, str):
            option.update(extra(entry))
        options.append(option)
    return options


def build_facets(taxonomy, section):
    """Describes one section's filters; the client renders them without domain knowledge."""
    definitions = {
        "period": (
            "Period",
            _options(
                taxonomy["periods"],
                hint=lambda p: f"{p['start']}–{p['end']}",
                extra=lambda p: {"start": p["start"], "end": p["end"]},
            ),
        ),
        "gender": ("Gender", _options(taxonomy["genders"])),
        "category": ("Category", _options(taxonomy["sections"][section]["categories"])),
        "rating": ("Allowability", _options(taxonomy["ratings"], hint=lambda r: r["hint"])),
        "culture": ("Culture", _options(taxonomy["cultures"])),
        "rank": ("Social status", _options(taxonomy["ranks"], hint=lambda r: r["hint"])),
        "restriction": (
            "Restriction",
            [{"value": k, "label": v} for k, v in RESTRICTION_LABELS.items()],
        ),
    }
    return [
        {"key": key, "label": definitions[key][0], "options": definitions[key][1]}
        for key in taxonomy["sections"][section]["facets"]
    ]


def _ruling_json(ruling, keys, link_id=None):
    values = {
        "period": list(ruling.periods),
        "gender": list(ruling.genders),
        "rating": [ruling.rating],
        "culture": list(ruling.cultures),
        "rank": list(ruling.ranks),
        "restriction": ["restricted" if ruling.restricted else "unrestricted"],
    }
    out = {"f": {key: values[key] for key in keys if key in values}}
    if "period" in keys:
        out["r"] = [list(span) for span in ruling.ranges]
    for key, value in (("info", ruling.info), ("note", ruling.note)):
        if value:
            out[key] = value
    if ruling.parts:
        out["parts"] = [part if isinstance(part, str) else [part[0], link_id(part[1])] for part in ruling.parts]
    return out


def to_payload(items, taxonomy):
    """Builds the JSON document consumed by the explorer: one tab per section.

    Items stay whole, each with its rulings, so the client can show every ruling of an item
    together. Items are ordered by category, so the client can group consecutive items.
    """
    default_hints = {key: rating["hint"] for key, rating in taxonomy["ratings"].items()}
    tabs = []
    for key, section in taxonomy["sections"].items():
        if not any(item.section == key for item in items):
            continue
        facets = build_facets(taxonomy, key)
        keys = [facet["key"] for facet in facets]
        members = [item for item in items if item.section == key]
        ids = item_ids(members)
        categories = _aliases(section["categories"])

        def link_id(target, members=members, ids=ids, categories=categories):
            found, _ = resolve_link(target, members, categories)
            return ids[item_key(found)]

        tabs.append(
            {
                "key": key,
                "label": section["label"],
                "note": section.get("note", ""),
                "hints": {**default_hints, **section.get("rating_hints", {})},
                "facets": facets,
                "items": [
                    {
                        "id": ids[item_key(item)],
                        "name": item.name,
                        "category": item.category,
                        **({"group": item.group} if item.group else {}),
                        "rulings": [_ruling_json(ruling, keys, link_id) for ruling in item.rulings],
                    }
                    for item in members
                ],
            }
        )
    return {"tabs": tabs}


def payload_json(payload):
    """Serialises for inlining in a ``<script>`` element, where ``</`` would end the block."""
    return json.dumps(payload, ensure_ascii=False, separators=(",", ":")).replace("</", "<\\/")
