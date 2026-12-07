"""Assembles the static site in ``dist/`` from the content, rulings and templates."""

import shutil
from html import escape
from pathlib import Path
from string import Template
from typing import NamedTuple

from .pages import load_pages
from .rules import load_items, load_taxonomy, payload_json, to_payload

ROOT = Path(__file__).resolve().parent.parent


class BuildResult(NamedTuple):
    out: Path
    pages: int
    items: int


def _nav(pages, current):
    current_attr = ' aria-current="page"'
    return "\n".join(
        f'<a href="{page.slug}.html"{current_attr if page is current else ""}>{escape(page.title)}</a>'
        for page in pages
    )


def build(root=ROOT):
    """Builds the site into ``<root>/dist``, replacing any previous build."""
    taxonomy = load_taxonomy(root / "data" / "taxonomy.toml")
    items = load_items(root / "data", taxonomy)
    pages = load_pages(root / "content")

    templates = root / "templates"
    page_template = Template((templates / "page.html").read_text(encoding="utf-8"))
    explorer_template = Template((templates / "explorer.html").read_text(encoding="utf-8"))
    explorer = explorer_template.substitute(data=payload_json(to_payload(items, taxonomy)))

    site = taxonomy["site"]
    out = root / "dist"
    shutil.rmtree(out, ignore_errors=True)
    shutil.copytree(root / "static", out / "assets")
    for page in pages:
        title = site["title"] if page.slug == "index" else f"{page.title} – {site['title']}"
        (out / f"{page.slug}.html").write_text(
            page_template.substitute(
                title=escape(title),
                site_title=escape(site["title"]),
                organisation=escape(site["organisation"]),
                nav=_nav(pages, page),
                content=page.html,
                explorer=explorer if page.explorer else "",
            ),
            encoding="utf-8",
        )
    return BuildResult(out, len(pages), len(items))
