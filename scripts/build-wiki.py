#!/usr/bin/env python3
"""Build the GitHub wiki pages from docs/ and wiki/.

Usage: scripts/build-wiki.py [output-dir]   (default: .wiki-build)

docs/ stays the single source: this converts the website-only Markdown and
rewrites links. It fails on a link to a missing page, file or heading.
"""

import posixpath
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DOCS = ROOT / "docs"
REPO = "https://github.com/jnanadarshan/homevault"
RAW = "https://raw.githubusercontent.com/jnanadarshan/homevault/main"
SITE = "https://jnanadarshan.github.io/homevault"

# Sidebar sections: (source in docs/, wiki page name).
SECTIONS = {
    "Get started": [
        ("features.md", "Features"),
        ("getting-started/quick-start.md", "Quick-start"),
        ("getting-started/installation.md", "Installation"),
        ("getting-started/https.md", "HTTPS-and-reverse-proxies"),
        ("getting-started/first-setup.md", "First-time-setup"),
        ("configuration.md", "Configuration"),
    ],
    "User guide": [
        ("guide/concepts.md", "Core-concepts"),
        ("guide/items.md", "Items-and-photos"),
        ("guide/scanning.md", "Barcodes-QR-codes-and-labels"),
        ("guide/search.md", "Finding-things"),
        ("guide/audits.md", "Audits-and-missing-things"),
        ("guide/organising.md", "Segments-categories-and-tags"),
        ("guide/stock-and-floor-plans.md", "Stock-expiry-and-floor-plans"),
        ("guide/data.md", "Import-export-and-Master-Data"),
        ("guide/mobile.md", "Phone-app-and-offline-use"),
    ],
    "Operations": [
        ("backups.md", "Backups-and-restore"),
        ("security.md", "Security-model"),
        ("SSD_OPTIMIZATION.md", "SSD-and-SD-card-wear"),
        ("troubleshooting.md", "Troubleshooting"),
        ("faq.md", "FAQ"),
    ],
    "API": [
        ("api-overview.md", "REST-API-overview"),
        ("API.md", "REST-API-reference"),
    ],
    "Project": [
        ("development/architecture.md", "Architecture"),
        ("development/setup.md", "Development"),
        ("development/contributing.md", "Contributing-and-releases"),
        ("changelog.md", "Changelog"),
    ],
}

PAGES = {src: name for pages in SECTIONS.values() for src, name in pages}
PAGES["index.md"] = "Home"

LINK = re.compile(r"(!?)\[((?:[^\[\]]|\[[^\]]*\])*)\]\(([^()\s]+)\)(\{[^}\n]*\})?")


def title(name):
    special = {
        "HTTPS-and-reverse-proxies": "HTTPS and reverse proxies",
        "Barcodes-QR-codes-and-labels": "Barcodes, QR codes and labels",
        "Segments-categories-and-tags": "Segments, categories and tags",
        "Stock-expiry-and-floor-plans": "Stock, expiry and floor plans",
        "Import-export-and-Master-Data": "Import, export and Master Data",
        "SSD-and-SD-card-wear": "SSD and SD card wear",
        "First-time-setup": "First-time setup",
        "Backups-and-restore": "Backups and restore",
    }
    return special.get(name, name.replace("-", " "))


def prose(text):
    """Yield (line, is_code) for each line, tracking fenced blocks."""
    fence = None
    for line in text.split("\n"):
        mark = re.match(r"\s*(`{3,}|~{3,})", line)
        if fence:
            yield line, True
            if mark and mark.group(1).startswith(fence):
                fence = None
        elif mark:
            fence = mark.group(1)
            yield line, True
        else:
            yield line, False


def anchors(text):
    found, seen = set(), {}
    for line, code in prose(text):
        heading = None if code else re.match(r"#{1,6}\s+(.*)", line)
        if not heading:
            continue
        plain = LINK.sub(r"\2", heading.group(1)).strip().lower()
        slug = re.sub(r"[^\w\- ]", "", plain).replace(" ", "-")
        count = seen.get(slug, 0)
        seen[slug] = count + 1
        found.add(f"{slug}-{count}" if count else slug)
    return found


def flatten(text):
    """Replace website-only blocks (tabs, layout divs) with plain Markdown."""
    out, in_tab, phones = [], False, False
    for line, code in prose(text):
        tab = None if code else re.match(r'=== "(.*)"$', line)
        if tab:
            out.append(f"### {tab.group(1)}")
            in_tab = True
            continue
        if in_tab:
            if line.startswith("    ") or not line.strip():
                line = line[4:]
            else:
                in_tab = False
        if not code and re.match(r"\s*</?div\b", line):
            phones = "hv-phones" in line
            continue
        shot = re.match(r"!\[([^\]]*)\]\(([^)]+-mobile\.png)\)$", line)
        if phones and shot:
            line = f'<img src="{RAW}/docs/{shot.group(2)}" alt="{shot.group(1)}" width="260">'
        out.append(line)
    return "\n".join(out)


def rewrite(src, text, sources, errors):
    def link(m):
        bang, label, url, _attrs = m.groups()
        if re.match(r"[a-z]+:", url):
            return f"{bang}[{label}]({url})"
        path, _, frag = url.partition("#")
        target = posixpath.normpath(posixpath.join(posixpath.dirname(src), path)) if path else src
        suffix = f"#{frag}" if frag else ""
        if target in PAGES:
            if frag and target in sources and frag not in anchors(sources[target]):
                errors.append(f"{src}: no heading for {url}")
            new = suffix if not path else PAGES[target] + suffix
        elif target == "api-explorer.md":
            new = f"{SITE}/api-explorer/"
        elif (DOCS / target).is_file():
            base = RAW if bang else f"{REPO}/blob/main"
            new = f"{base}/docs/{target}{suffix}"
        else:
            errors.append(f"{src}: broken link {url}")
            new = url
        return f"{bang}[{label}]({new})"

    # Links may wrap across lines, so rewrite whole runs of prose at once.
    chunks = []
    for line, code in prose(text):
        if chunks and chunks[-1][1] == code:
            chunks[-1][0].append(line)
        else:
            chunks.append(([line], code))
    return "\n".join(
        "\n".join(lines) if code else LINK.sub(link, "\n".join(lines))
        for lines, code in chunks
    )


def main():
    out = Path(sys.argv[1] if len(sys.argv) > 1 else ROOT / ".wiki-build")
    out.mkdir(parents=True, exist_ok=True)

    sources = {}
    for src in PAGES:
        if src == "index.md":
            continue
        if src == "changelog.md":  # the website includes the root file
            sources[src] = (ROOT / "CHANGELOG.md").read_text(encoding="utf-8")
        else:
            sources[src] = flatten((DOCS / src).read_text(encoding="utf-8"))

    errors = []
    unlisted = {p.relative_to(DOCS).as_posix() for p in DOCS.rglob("*.md")}
    for src in sorted(unlisted - set(PAGES) - {"api-explorer.md"}):
        errors.append(f"{src}: not listed in SECTIONS")

    for src, text in sources.items():
        if src != "changelog.md":
            # The wiki shows the page name as the title already.
            text = re.sub(r"\A\s*# [^\n]*\n+", "", text)
            text = rewrite(src, text, sources, errors)
        (out / f"{PAGES[src]}.md").write_text(text.rstrip() + "\n", encoding="utf-8")

    sidebar = ["**[Home](Home)**"]
    for section, pages in SECTIONS.items():
        sidebar.append(f"\n**{section}**\n")
        sidebar += [f"- [{title(name)}]({name})" for _, name in pages]
    (out / "_Sidebar.md").write_text("\n".join(sidebar) + "\n", encoding="utf-8")

    names = set(PAGES.values())
    for page in sorted((ROOT / "wiki").glob("*.md")):
        text = page.read_text(encoding="utf-8")
        for _, _, url, _ in LINK.findall(text):
            if not re.match(r"[a-z]+:|#", url) and url.split("#")[0] not in names:
                errors.append(f"wiki/{page.name}: unknown page {url}")
        (out / page.name).write_text(text, encoding="utf-8")

    if errors:
        sys.exit("\n".join(errors))
    print(f"Built {len(list(out.glob('*.md')))} files in {out}")


if __name__ == "__main__":
    main()
