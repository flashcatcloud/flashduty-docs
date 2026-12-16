#!/usr/bin/env python3
"""Site search index for the docs search box (fd-search.js).

One record per page section (the text under each ## / ### heading), plus one
record per OpenAPI operation, built from zh/ and en/ and the OpenAPI specs
that docs.json references. Index settings live in site-search-settings.json.
The embedder used for hybrid search is configured on the hosted index once and
is never touched here, so the same records and settings serve the hosted site
(hybrid search) and the offline docs image (keyword search only).

    site_search.py sync                  sync the index named by MEILI_INDEX at
                                         MEILI_ENDPOINT (key: MEILI_API_KEY)
    site_search.py check-site <export>   fail unless every record's page and
                                         anchor exist in a `mint export` site

Python 3 standard library only.
"""
import hashlib
import html as htmllib
import json
import os
import re
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SETTINGS = Path(__file__).resolve().with_name("site-search-settings.json")
LOCALES = ("zh", "en")
MAX_CONTENT = 6000
BATCH = 1000

# Rank among results that match equally well: guides, then reference pages (API
# reference, OpenAPI guides, CLI and SDK docs), then the changelog.
RANK = {"guide": 0, "reference": 1, "changelog": 2}
REFERENCE = re.compile(r"^/(zh|en)/(api-reference|openapi|developer)/")

FRONT_MATTER = re.compile(r"\A---\n(.*?)\n---\n", re.S)
FENCE = re.compile(r"^\s*(```|~~~)")
HEADING = re.compile(r"^(#{2,3})\s+(.+?)\s*#*\s*$")
ATTR_TEXT = re.compile(r'\b(?:title|label|description)=(?:"([^"]*)"|\'([^\']*)\')')
TAG = re.compile(r"</?[A-Za-z][^<>]*?/?>")
IMPORT = re.compile(r"^(?:import|export)\s.*$", re.M)
IMAGE = re.compile(r"!\[[^\]]*\]\([^)]*\)")
LINK = re.compile(r"\[([^\]]*)\]\([^)]*\)")
COMMENT = re.compile(r"\{\s*/\*.*?\*/\s*\}|<!--.*?-->", re.S)


def front_matter(text):
    """Return (fields, body). Only the scalar and inline-list fields used here."""
    m = FRONT_MATTER.match(text)
    if not m:
        return {}, text
    fields = {}
    for line in m.group(1).splitlines():
        key, sep, value = line.partition(":")
        if not sep or line[:1].isspace():
            continue
        value = value.strip()
        if value.startswith("["):
            try:
                fields[key.strip()] = json.loads(value)
                continue
            except ValueError:
                pass
        fields[key.strip()] = value.strip("\"'")
    return fields, text[m.end():]


def plain(markdown):
    """Markdown/MDX to the plain text that gets indexed."""
    text = COMMENT.sub(" ", markdown)
    text = IMPORT.sub(" ", text)
    # A component's title/label/description is visible text; the rest of a tag is markup.
    text = TAG.sub(lambda m: " " + " ".join(a or b for a, b in ATTR_TEXT.findall(m.group(0))) + " ", text)
    text = IMAGE.sub(" ", text)
    text = LINK.sub(r"\1", text)
    text = re.sub(r"^\s*```.*$|^\s*~~~.*$", " ", text, flags=re.M)
    text = re.sub(r"^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)*\|?\s*$", " ", text, flags=re.M)
    text = re.sub(r"[*`|>#]+|(?<!\w)_+|_+(?!\w)", " ", text)
    return re.sub(r"\s+", " ", text).strip()


def heading_text(raw):
    """Heading as rendered: links to their text, tags (outside code) and emphasis/code markers removed."""
    parts = LINK.sub(r"\1", raw).split("`")
    text = "".join(p if i % 2 else TAG.sub("", p) for i, p in enumerate(parts))
    text = re.sub(r"\*\*|__(?=\S)|(?<=\S)__", "", text)
    return re.sub(r"\s+", " ", text).strip()


def slug(text):
    """Heading id as Mintlify renders it: lower case, typographic quotes, ASCII
    brackets and ':;,?~!*' dropped, each run of spaces, dots and dashes turned into
    one '-', other punctuation kept. A repeated heading gets '-2', '-3', ...
    (see page_records). check-site verifies this against an exported site."""
    text = text.strip().lower().replace("'", "\u2019")
    text = re.sub(r'"([^"]*)"', "\u201c\\1\u201d", text)
    text = re.sub(r"[()\[\]{}*:;,?~!]", "", text)
    return re.sub(r"[\s.-]+", "-", text).strip("-")


def sections(body):
    """Split a page body into [(heading, raw markdown)], the first with heading ''."""
    out, heading, lines, fenced = [], "", [], False
    for line in COMMENT.sub("", body).splitlines():
        if FENCE.match(line):
            fenced = not fenced
        m = None if fenced else HEADING.match(line)
        if m:
            out.append((heading, "\n".join(lines)))
            heading, lines = heading_text(m.group(2)), []
        else:
            lines.append(line)
    out.append((heading, "\n".join(lines)))
    return out


def record(locale, page, page_title, heading, anchor, content, kind, keywords="", section=""):
    return {
        "id": hashlib.md5(f"{page}#{anchor}#{heading}".encode()).hexdigest(),
        "locale": locale,
        "page": page,
        "anchor": anchor,
        "page_title": page_title,
        "heading": heading,
        "keywords": keywords,
        "content": content[:MAX_CONTENT],
        "kind": kind,
        "rank": RANK[kind],
        "section": section,
    }


def nav_trails(root):
    """Map each page in docs.json navigation to its group › subgroup trail, the
    breadcrumb Mintlify shows (tabs are left out).

    Also returns (locale, spec path, trail) for every OpenAPI spec the navigation
    references, so API operations get the trail of the group that lists them.
    """
    doc = json.loads((root / "docs.json").read_text(encoding="utf-8"))
    pages, specs = {}, set()

    def walk(node, locale, trail):
        if isinstance(node, list):
            for value in node:
                walk(value, locale, trail)
        elif isinstance(node, str):
            pages.setdefault("/" + node.strip("/"), " › ".join(trail))
        elif isinstance(node, dict):
            locale = node.get("language", locale)
            label = node.get("group")
            trail = trail + [label] if label else trail
            if isinstance(node.get("openapi"), str):
                specs.add((locale, root / node["openapi"], " › ".join(trail)))
            for key in ("languages", "tabs", "groups", "pages"):
                walk(node.get(key), locale, trail)

    walk(doc.get("navigation", {}), None, [])
    return pages, sorted(specs)


def page_records(root, path, locale, trails=None):
    fields, body = front_matter(path.read_text(encoding="utf-8"))
    if fields.get("url"):
        # The page only links to another site; it has no content of its own.
        return []
    page = "/" + path.relative_to(root).with_suffix("").as_posix()
    if page.endswith("/index"):
        page = page[: -len("/index")]
    title = fields.get("title") or path.stem
    kind = ("changelog" if "/changelog/" in page + "/"
            else "reference" if REFERENCE.match(page) else "guide")
    keywords = fields.get("keywords") or []
    keywords = " ".join(keywords) if isinstance(keywords, list) else str(keywords)
    out, seen = [], {}
    for heading, raw in sections(body):
        content = plain(raw)
        if heading:
            base = slug(heading)
            count = seen.get(base, 0)
            seen[base] = count + 1
            anchor = base if count == 0 else f"{base}-{count + 1}"
        else:
            anchor = ""
            content = " ".join(filter(None, [fields.get("description", ""), content]))
        if not heading and not content:
            continue
        out.append(record(locale, page, title, heading, anchor, content, kind,
                          keywords if not heading else "", (trails or {}).get(page, "")))
    return out


def api_records(root, specs):
    out = []
    for locale, path, trail in specs:
        if locale not in LOCALES:
            continue
        spec = json.loads(path.read_text(encoding="utf-8"))
        for api_path, item in spec.get("paths", {}).items():
            for method, op in item.items():
                href = op.get("x-mint", {}).get("href", "") if isinstance(op, dict) else ""
                if not href.startswith(f"/{locale}/"):
                    continue
                content = " ".join(filter(None, [
                    f"{method.upper()} {api_path}",
                    plain(op.get("description", "")),
                    plain(op.get("x-mint", {}).get("content", "")),
                ]))
                section = " › ".join(filter(None, [trail, (op.get("tags") or [""])[0]]))
                out.append(record(locale, href.rstrip("/"), op.get("summary") or api_path,
                                  "", "", content, "reference", section=section))
    return out


def build(root=ROOT):
    trails, specs = nav_trails(root)
    records = []
    for locale in LOCALES:
        pages = [p for p in sorted((root / locale).rglob("*.md*")) if p.suffix in (".mdx", ".md")]
        found = [r for p in pages for r in page_records(root, p, locale, trails)]
        if not found:
            # Syncing an empty set would delete the whole hosted index.
            raise SystemExit(f"no records under {root / locale}: refusing to build the index")
        records.extend(found)
    records.extend(api_records(root, specs))
    unique = {}
    for r in records:
        unique.setdefault(r["id"], r)
    return list(unique.values())


# --- Meilisearch -----------------------------------------------------------

class Meili:
    def __init__(self, endpoint, key):
        self.endpoint, self.key = endpoint.rstrip("/"), key

    def call(self, method, path, body=None, ok404=False):
        req = urllib.request.Request(
            self.endpoint + path, method=method,
            data=None if body is None else json.dumps(body).encode(),
            headers={"Authorization": f"Bearer {self.key}", "Content-Type": "application/json"})
        try:
            with urllib.request.urlopen(req, timeout=60) as resp:
                return json.load(resp)
        except urllib.error.HTTPError as e:
            if ok404 and e.code == 404:
                return None
            raise SystemExit(f"{method} {path}: HTTP {e.code} {e.read().decode()[:500]}")

    def wait(self, task, timeout=3600):
        deadline = time.time() + timeout
        while time.time() < deadline:
            t = self.call("GET", f"/tasks/{task['taskUid']}")
            if t["status"] == "succeeded":
                return t
            if t["status"] in ("failed", "canceled"):
                raise SystemExit(f"task {t['uid']} {t['status']}: {t.get('error')}")
            time.sleep(1)
        raise SystemExit(f"task {task['taskUid']} still running after {timeout}s")


def sync(meili, index, records, settings):
    if meili.call("GET", f"/indexes/{index}", ok404=True) is None:
        meili.wait(meili.call("POST", "/indexes", {"uid": index, "primaryKey": "id"}))
    meili.wait(meili.call("PATCH", f"/indexes/{index}/settings", settings))
    for i in range(0, len(records), BATCH):
        meili.wait(meili.call("POST", f"/indexes/{index}/documents", records[i:i + BATCH]))
    existing, offset = set(), 0
    while True:
        page = meili.call("GET", f"/indexes/{index}/documents?fields=id&limit={BATCH}&offset={offset}")
        existing.update(d["id"] for d in page["results"])
        offset += BATCH
        if offset >= page["total"]:
            break
    stale = sorted(existing - {r["id"] for r in records})
    for i in range(0, len(stale), BATCH):
        meili.wait(meili.call("POST", f"/indexes/{index}/documents/delete-batch", stale[i:i + BATCH]))
    # Reclaim the space that replaced and deleted records leave in the index files.
    meili.wait(meili.call("POST", f"/indexes/{index}/compact"))
    print(f"{index}: {len(records)} records upserted, {len(stale)} stale records deleted")


def check_site(site, records):
    """Every record must open an exported page, and its anchor must exist on that page."""
    missing_pages, missing_anchors, html = [], [], {}
    for r in records:
        path = Path(site) / r["page"].lstrip("/") / "index.html"
        if not path.is_file():
            missing_pages.append(r["page"])
            continue
        if r["anchor"]:
            if path not in html:
                html[path] = {htmllib.unescape(i) for i in
                              re.findall(r'\sid="([^"]+)"', path.read_text(encoding="utf-8"))}
            if r["anchor"] not in html[path]:
                missing_anchors.append(f'{r["page"]}#{r["anchor"]}')
    for p in sorted(set(missing_pages)):
        print("missing page:", p)
    for a in missing_anchors:
        print("missing anchor:", a)
    print(f"checked {len(records)} records: {len(set(missing_pages))} missing pages, "
          f"{len(missing_anchors)} missing anchors")
    return not missing_pages and not missing_anchors


def main(argv):
    if argv[:1] == ["sync"] and len(argv) == 1:
        env = {k: os.environ.get(k, "") for k in ("MEILI_ENDPOINT", "MEILI_API_KEY", "MEILI_INDEX")}
        if not all(env.values()):
            raise SystemExit("MEILI_ENDPOINT, MEILI_API_KEY and MEILI_INDEX must be set")
        settings = json.loads(SETTINGS.read_text(encoding="utf-8"))
        sync(Meili(env["MEILI_ENDPOINT"], env["MEILI_API_KEY"]), env["MEILI_INDEX"], build(), settings)
        return 0
    if argv[:1] == ["check-site"] and len(argv) == 2:
        return 0 if check_site(argv[1], build()) else 1
    print(__doc__, file=sys.stderr)
    return 2


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
