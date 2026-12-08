# Authenticity Guide, web edition

A static site built from Markdown prose (`content/`) and one YAML file of kit items per tab (`data/clothing.yaml`, `wargear.yaml`, `food.yaml`, `wic.yaml`). Editors should read `EDITING.md`.

## Build and publish

Requires Python 3.11 or later.

```sh
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt
.venv/bin/python -m guide               # writes dist/
.venv/bin/python -m http.server -d dist # optional local preview
```

Upload the contents of `dist/` to the website. All links are relative and every page sits in one folder, so it works from any sub-path (and from `file://`). The build deletes and recreates `dist/` each time.

Tests: `.venv/bin/python -m pytest`.

## Layout

| Path | Purpose |
| --- | --- |
| `content/*.md` | Prose pages; front matter sets `title`, `order` and `explorer: true` (appends the kit explorer to that page) |
| `data/<section>.yaml` | One file per tab; one entry per item, each with its rulings; edited by non-technical editors |
| `data/taxonomy.toml` | Sections (each with its `facets` and categories), periods, cultures, ranks, ratings; maintainer-only |
| `guide/rules.py` | YAML loading, validation, expansion to explicit value sets, JSON payload |
| `guide/pages.py` | Markdown rendering and `.md` to `.html` link rewriting |
| `guide/site.py` | Assembles `dist/` |
| `templates/`, `static/` | Page shell, explorer markup, `explorer.js`, `style.css` |

## Design notes

- **One entry per thing, one ruling per scope and variant.** Variants of a thing (material, style, size) are not separate entries: each ruling's `info` names the variant, so every belt ruling is edited in the one `Belt` entry. The build flattens each ruling into one explorer record.
- **Normalised once, at build time.** An omitted `cultures` or `ranks`, or `all` in `periods`/`genders`, expands to the full value set in `guide/rules.py`. The client then filters by plain set intersection (OR within a facet, AND across facets) with no special cases.
- **Tabs and facets are data-driven.** Each section is a tab with its own filters, rendered from definitions embedded in the page, so taxonomy changes need no JavaScript change. A section's `facets` also decide whether its rulings may have `genders` and `periods`.
- **Item cards.** The explorer shows one card per item with all matching rulings beneath it, each drawn on a proportional timeline. Rulings with the same variant (`info`), note and restriction share one row, whatever their rating; each row has one strip per scope (e.g. Norman on one line, English and Viking on the next), coloured by rating where the rating changes over time. A ruling counts as overridden when, for every scope point it covers inside the current filters, a narrower ruling of the same variant gives a different rating.
- **Exact dates.** A ruling may carry `dates` (inclusive year ranges) that narrow its `periods`. The build keeps the trimmed ranges for the timeline and the periods they overlap for the filter, so period filtering uses overlap.
- **Filter state lives in the query string**, so prose pages can link to pre-filtered views.
- **Data is inlined** in the explorer page as JSON, avoiding a fetch that would break on `file://` or under a sub-path.

## Known limitations

- The explorer needs JavaScript; there is no static fallback table.
- Images from the PDF are not included.
- The data was transcribed from pp. 65-101 and 102-106 of the 2015 PDF and cross-checked against the page images (the original row-per-ruling CSVs are in `archive/csv-transcription/`), then standardised into items. `review.md` lists the judgement calls still to settle.
- YAML is indentation-sensitive; the build reports syntax errors with a line number.
