# Editing the guide

There are two kinds of content. **Prose** lives in `content/` as Markdown files. **The kit tables** live in four YAML files, one per tab, in `data/`. After any change, whoever publishes the site rebuilds it (see `README.md`) and any mistakes in those files are reported by item.

## Prose pages

Each `.md` file in `content/` is one page. The top of the file sets how it appears:

```
---
title: Explanation of terms
order: 20
---
```

- `title` is the name in the menu and the page heading source.
- `order` sets the menu position (lowest first).
- Add a new page by adding a new `.md` file; no other change is needed.

Useful Markdown:

| You write | You get |
| --- | --- |
| `## Heading` | a section heading (it can then be linked as `terms.md#english`) |
| `[text](other-page.md)` | a link to another page of the guide |
| `[text](https://example.org)` | an external link |
| `**bold**`, `*italic*` | **bold**, *italic* |
| `- item` or `1. item` | bullet or numbered list |

Boxed call-outs (for example an "AO Special Mention") use a title and an indented body:

```
!!! note "AO Special Mention"
    Text of the box, indented by four spaces.
```

### Linking to a filtered view of the kit tables

Name the tab, then add filters, separating several values with commas:

```
[Viking women's kit](kit-tables.md?tab=clothing&culture=viking&gender=women)
[Early-period helms](kit-tables.md?tab=wargear&period=early&category=helm)
```

`tab` is `clothing`, `wargear`, `food` or `wic` (clothing if omitted). The other names are `period`, `gender`, `category`, `rating`, `culture`, `rank`, `restriction`, `item` (the id of an item to pin and scroll to) and `q` (free-text search); each tab accepts only the filters it shows. Values are the ones listed below.

## The kit tables (`data/*.yaml`)

Each tab has its own file: `data/clothing.yaml`, `data/wargear.yaml`, `data/food.yaml` and `data/wic.yaml`. Open one in any text editor (a code editor such as VS Code shows YAML mistakes as you type). **Each entry is one item**, listed once, with one or more *rulings*: a rating plus who and when it applies to. Indentation matters in YAML: use spaces, never tabs, and keep the same spacing as the entries around it.

Each thing has **one entry**, however many variants it has: a single `Belt` holds every belt ruling. A ruling's `info` says which variant it is about.

```yaml
- name: Belt
  category: belt-bags
  rulings:
    - {rating: encouraged, info: Leather; buckled; hidden by tunic, genders: all, periods: all}
    - {rating: allowable, info: Split end, genders: all, periods: [very early, early]}
    - {rating: unacceptable, info: Chunky wool, genders: [women], periods: [very early], cultures: [english]}
```

Before adding an item, search the file for its name (`name: Belt`) and add a ruling to the existing entry instead.

Item keys:

| Key | Meaning |
| --- | --- |
| `name` | the thing itself: short, singular unless naturally plural (shoes, trousers), sentence case |
| `category` | from the list below |
| `group` | optional lead-in for sub-lists, such as `Decorated with` |
| `rulings` | one or more rulings (below) |

Ruling keys (all inside `{ }`, separated by commas):

| Key | Meaning |
| --- | --- |
| `rating` | `encouraged`, `optional`, `allowable` or `unacceptable` |
| `info` | optional: the variant this ruling is about (material, style, size, how it is worn), such as `Leather; buckled` |
| `genders` | clothing only: `all`, or a list such as `[women]` |
| `periods` | clothing, wargear and wic only: `all`, or a list of `very early`, `early`, `mid`, `late`, `very late`, `angevin` |
| `dates` | optional exact years that narrow `periods`: a range such as `1150-1215`, a single year such as `1066`, or a list `[793-850, 950-1000]`. Years are inclusive and must be between 793 and 1215. Without `periods`, the whole span is the starting point |
| `cultures` | `all`, or a list of `english`, `viking`, `norman` (`E`, `V`, `N` also work). Leave out, or write `all`, if open to everyone |
| `ranks` | `all`, or a list of `rich`, `poor` (`average` too). Leave out, or write `all`, if open to everyone |
| `restricted` | `true` for the PDF's [R]; leave out otherwise |
| `note` | extra comment shown beneath the item, such as `after 1/1/2017` |

Use `dates` when a ruling starts or stops part-way through a period, such as "after 1150" (`dates: 1150-1215`). The timeline draws the exact years, and the period filter matches any ruling whose years overlap the period you tick.

When the same item has different ratings in different periods, for different cultures or for different variants, add a ruling for each. Give each distinct rating and variant once and list every period it covers, rather than repeating it.

**Nesting.** When one variant changes rating over time, nest its rulings under it. The variant states `info` (and any scope shared by all its rulings) once, and each nested ruling adds a `rating` and its own scope; a nested key wins over the variant's:

```yaml
- name: Wimple
  category: head
  rulings:
    - info: Over a cap, headscarf or wide headband
      genders: [women]
      rulings:
        - {rating: allowable, periods: [very-early], cultures: [english]}
        - {rating: optional, periods: [early], cultures: [english]}
        - {rating: encouraged, periods: [mid, late, very-late, angevin]}
    - {rating: encouraged, info: Shows the throat, genders: [women], periods: all}
```

`rating` goes only on nested rulings and `info` only on the variant; nesting is one level deep. Plain and nested rulings can be mixed in one item. Nesting only saves repetition: the explorer shows every ruling with the same `info`, `note` and restriction in one row, with one timeline per who-it-applies-to, coloured by rating.

**Links.** Words in an `info` can link to another item in the same file. Write `[cap]` for the item named `Cap`, or `[wide headband](Headband)` to show different words:

```yaml
- {rating: optional, info: 'Over a [cap], [headscarf] or wide [headband]', genders: [women], periods: all}
```

Names match case-insensitively and must match a whole item name (write `[caps](Cap)` for plurals). When several items share a name, qualify it as `category: name` or, for an item with a `group`, `category: group: name`: `[tie](head: Tie)`. A link that matches no item, or several, stops the build with the item and ruling to fix. Links stay within one tab, and `[` `]` are reserved in `info` for this. Clicking a link scrolls to the item; if the current filters hide it, it is pinned above the results until you click *Unpin*.

Categories by file:

- **clothing:** `head`, `under-shirt`, `dress-tunic`, `belt-bags`, `cloak`, `fasteners`, `legs`, `shoes`
- **wargear:** `helm`, `armour`, `shield`, `spear`, `knife`, `sword`, `other`, `missile`
- **food:** `drinks`, `cooking`, `oils-salt`, `sweet`, `preserving`, `bread`, `grains`, `vegetables`, `herbs`, `spices`, `meat`, `fish`, `dairy`, `fruits`, `nuts-seeds`
- **wic:** `structures`, `furniture`, `storage`, `cooking`, `eating`, `other-items`

The "generic kit" items in `clothing.yaml` have `periods: all`.

Quote any value that contains a comma, a colon followed by a space, or starts with a symbol, or is a bare number: `info: "Hem up to 2\" above the knee, rucked"`. If anything is wrong, the build stops and lists every problem with the file, the item's position and name, and the values it would accept. To add a new category, period or culture, or to change which filters a tab offers, ask the maintainer to edit `data/taxonomy.toml`.
