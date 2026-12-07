"""Renders the Markdown prose in ``content/`` into pages ordered by their front matter."""

from dataclasses import dataclass
from pathlib import Path
from urllib.parse import urlsplit, urlunsplit

import markdown
from markdown.extensions import Extension
from markdown.treeprocessors import Treeprocessor


@dataclass(frozen=True)
class Page:
    slug: str
    title: str
    order: int
    explorer: bool
    html: str


class _MarkdownLinks(Treeprocessor):
    """Rewrites relative ``.md`` links to ``.html``.

    Editors link to ``other-page.md``, which also resolves in GitHub and editor previews.
    """

    def run(self, root):
        for link in root.iter("a"):
            parts = urlsplit(link.get("href", ""))
            if not parts.scheme and not parts.netloc and parts.path.endswith(".md"):
                link.set("href", urlunsplit(parts._replace(path=parts.path[:-3] + ".html")))


class _MarkdownLinksExtension(Extension):
    def extendMarkdown(self, md):
        # priority below the inline processor (20) so that links already exist in the tree
        md.treeprocessors.register(_MarkdownLinks(md), "markdown_links", 5)


def _render(path):
    md = markdown.Markdown(
        extensions=["meta", "admonition", "toc", "tables", "sane_lists", _MarkdownLinksExtension()]
    )
    html = md.convert(path.read_text(encoding="utf-8-sig"))
    return html, {key: values[0] for key, values in md.Meta.items()}


def load_pages(content_dir):
    """Returns every ``*.md`` page in ``content_dir`` ordered by ``order`` then title."""
    pages = []
    for path in sorted(Path(content_dir).glob("*.md")):
        html, meta = _render(path)
        try:
            order = int(meta.get("order", 1000))
        except ValueError as exc:
            raise ValueError(f"{path.name}: 'order' must be a whole number") from exc
        pages.append(
            Page(
                slug=path.stem,
                title=meta.get("title") or path.stem.replace("-", " ").capitalize(),
                order=order,
                explorer=meta.get("explorer", "").lower() in {"true", "yes"},
                html=html,
            )
        )
    return sorted(pages, key=lambda page: (page.order, page.title))
