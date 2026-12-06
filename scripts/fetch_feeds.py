#!/usr/bin/env python3
"""Holt alle RSS/Atom-Feeds aus data/sources.json und schreibt data/news.json.

Nur Standardbibliothek, damit der GitHub-Action-Lauf ohne Installation auskommt.
Aufruf: python scripts/fetch_feeds.py  (aus dem Repo-Wurzelverzeichnis)
"""
from __future__ import annotations

import html
import json
import re
import sys
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from email.utils import parsedate_to_datetime
from pathlib import Path
from urllib.parse import urlsplit, urlunsplit
import xml.etree.ElementTree as ET

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data"
KEEP_DAYS = 4          # Standard-Haltedauer im Feed (Tage)
KEEP_BY_CAT = {"news": 4, "extremwetter": 4, "wissenschaft": 7, "analyse": 14, "video": 14}
MAX_PER_SOURCE = 15    # pro Quelle und Lauf
MAX_ITEMS = 450
UA = ("Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) "
      "Chrome/131.0 Safari/537.36 klima-radar/1.0")

NS = {
    "atom": "http://www.w3.org/2005/Atom",
    "media": "http://search.yahoo.com/mrss/",
    "content": "http://purl.org/rss/1.0/modules/content/",
    "dc": "http://purl.org/dc/elements/1.1/",
    "rss1": "http://purl.org/rss/1.0/",
    "yt": "http://www.youtube.com/xml/schemas/2015",
}

NOW = datetime.now(timezone.utc)


def fetch(url: str, timeout: int = 25) -> bytes:
    req = urllib.request.Request(url, headers={
        "User-Agent": UA,
        "Accept": "application/rss+xml, application/atom+xml, application/xml, text/xml, text/html;q=0.8, */*;q=0.5",
        "Accept-Language": "de,en;q=0.8",
        "Cookie": "CONSENT=YES+1; SOCS=CAI",  # YouTube-Einwilligungsseite umgehen
    })
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.read()


def clean_text(s: str | None, limit: int = 320) -> str:
    if not s:
        return ""
    s = re.sub(r"<[^>]+>", " ", s)
    s = html.unescape(s)
    s = re.sub(r"\s+", " ", s).strip()
    if len(s) > limit:
        s = s[:limit].rsplit(" ", 1)[0] + " …"
    return s


def parse_date(s: str | None) -> datetime | None:
    if not s:
        return None
    s = s.strip()
    try:
        d = parsedate_to_datetime(s)
        if d is not None:
            return d if d.tzinfo else d.replace(tzinfo=timezone.utc)
    except (TypeError, ValueError, IndexError):
        pass
    try:
        d = datetime.fromisoformat(s.replace("Z", "+00:00"))
        return d if d.tzinfo else d.replace(tzinfo=timezone.utc)
    except ValueError:
        pass
    m = re.match(r"(\d{4}-\d{2}-\d{2})", s)
    if m:
        return datetime.fromisoformat(m.group(1)).replace(tzinfo=timezone.utc)
    return None


def norm_link(u: str) -> str:
    try:
        p = urlsplit(u.strip())
        q = "&".join(x for x in p.query.split("&") if x and not x.startswith(("utm_", "CMP=", "at_medium", "at_campaign", "ref=")))
        return urlunsplit((p.scheme or "https", p.netloc.lower(), p.path.rstrip("/"), q, ""))
    except ValueError:
        return u.strip()


def txt(el, path: str) -> str | None:
    if el is None:
        return None
    x = el.find(path, NS)
    if x is None:
        return None
    return "".join(x.itertext()) if len(x) else (x.text or "")


def image_of(el) -> str | None:
    for path in ("media:thumbnail", "media:group/media:thumbnail", "media:content"):
        x = el.find(path, NS)
        if x is not None and x.get("url"):
            if path == "media:content" and x.get("medium") not in (None, "image") and not re.search(r"\.(jpe?g|png|webp)", x.get("url", ""), re.I):
                continue
            return x.get("url")
    enc = el.find("enclosure")
    if enc is not None and (enc.get("type") or "").startswith("image"):
        return enc.get("url")
    return None


def parse_xml(raw: bytes):
    raw = raw.lstrip()
    try:
        return ET.fromstring(raw)
    except ET.ParseError:
        # häufiger Fehler in Feeds: unmaskierte & oder Steuerzeichen
        fixed = re.sub(rb"&(?!#?\w+;)", b"&amp;", raw)
        fixed = re.sub(rb"[\x00-\x08\x0b\x0c\x0e-\x1f]", b"", fixed)
        return ET.fromstring(fixed)


def parse_feed(raw: bytes) -> list[dict]:
    root = parse_xml(raw)
    tag = root.tag.lower()
    out = []
    if tag.endswith("feed"):  # Atom
        for e in root.findall("atom:entry", NS):
            link = None
            for l in e.findall("atom:link", NS):
                if l.get("rel", "alternate") == "alternate":
                    link = l.get("href")
                    break
            summary = txt(e, "atom:summary") or txt(e, "media:group/media:description") or txt(e, "atom:content")
            out.append({
                "title": txt(e, "atom:title"),
                "link": link,
                "date": txt(e, "atom:published") or txt(e, "atom:updated"),
                "summary": summary,
                "image": image_of(e),
                "author": txt(e, "atom:author/atom:name"),
            })
    else:  # RSS 2.0 oder RSS 1.0 (RDF)
        items = root.findall("./channel/item") or root.findall("rss1:item", NS) or root.findall(".//item")
        for it in items:
            title = it.findtext("title") or txt(it, "rss1:title")
            link = it.findtext("link") or txt(it, "rss1:link") or it.findtext("guid")
            date = it.findtext("pubDate") or txt(it, "dc:date")
            summary = it.findtext("description") or txt(it, "rss1:description") or txt(it, "content:encoded")
            out.append({
                "title": title, "link": link, "date": date, "summary": summary,
                "image": image_of(it), "author": txt(it, "dc:creator"),
            })
    return out


def matches(text: str, words: list[str]) -> bool:
    t = text.lower()
    for w in words:
        if len(w) <= 4 and w.isalpha():
            if re.search(r"\b" + re.escape(w), t):
                return True
        elif w in t:
            return True
    return False


def resolve_youtube(handle: str, cache: dict) -> str | None:
    if handle in cache:
        return cache[handle]
    try:
        page = fetch(f"https://www.youtube.com/@{handle}", timeout=20).decode("utf-8", "ignore")
    except Exception as exc:  # noqa: BLE001
        print(f"  ! YouTube @{handle}: {exc}", file=sys.stderr)
        return None
    m = (re.search(r'<link rel="canonical" href="https://www\.youtube\.com/channel/(UC[\w-]{22})"', page)
         or re.search(r'"externalId":"(UC[\w-]{22})"', page)
         or re.search(r'"channelId":"(UC[\w-]{22})"', page))
    if m:
        cache[handle] = m.group(1)
        return m.group(1)
    return None


def process_source(src: dict, cfg: dict) -> tuple[dict, list[dict]]:
    status = {"name": src["name"], "url": src["url"], "ok": False, "items": 0, "kept": 0}
    try:
        entries = parse_feed(fetch(src["url"]))
    except Exception as exc:  # noqa: BLE001
        status["error"] = f"{type(exc).__name__}: {str(exc)[:160]}"
        return status, []
    status["ok"] = True
    status["items"] = len(entries)
    kept = []
    cutoff = NOW - timedelta(days=KEEP_BY_CAT.get(src["category"], KEEP_DAYS))
    for e in entries:
        title = clean_text(e.get("title"), 240)
        link = (e.get("link") or "").strip()
        if not title or not link.startswith("http"):
            continue
        summary = clean_text(e.get("summary"))
        d = parse_date(e.get("date"))
        if d and d < cutoff:
            continue
        if d and d > NOW + timedelta(days=1):
            d = NOW
        blob = f"{title} {summary}"
        if src.get("filter") and not matches(blob, cfg["keywords"]):
            continue
        tags = [src["category"]]
        if src["category"] != "extremwetter" and matches(blob, cfg["extreme_keywords"]):
            tags.append("extremwetter")
        kept.append({
            "id": norm_link(link),
            "title": title,
            "url": link,
            "source": src["name"],
            "lang": src["lang"],
            "category": src["category"],
            "tags": tags,
            "summary": summary,
            "image": e.get("image"),
            "published": d.isoformat() if d else None,
        })
        if len(kept) >= MAX_PER_SOURCE:
            break
    status["kept"] = len(kept)
    return status, kept


def main() -> int:
    cfg = json.loads((DATA / "sources.json").read_text(encoding="utf-8"))
    yt_cache_path = DATA / "youtube_ids.json"
    yt_cache = json.loads(yt_cache_path.read_text(encoding="utf-8")) if yt_cache_path.exists() else {}

    sources = [dict(s) for s in cfg["feeds"]]
    for ch in cfg.get("youtube", []):
        cid = resolve_youtube(ch["handle"], yt_cache)
        if not cid:
            sources.append({"name": f"YouTube – {ch['name']}", "url": f"https://www.youtube.com/@{ch['handle']}",
                            "lang": ch["lang"], "category": "video", "filter": ch.get("filter", False), "_unresolved": True})
            continue
        sources.append({"name": f"YouTube – {ch['name']}",
                        "url": f"https://www.youtube.com/feeds/videos.xml?channel_id={cid}",
                        "lang": ch["lang"], "category": "video", "filter": ch.get("filter", False)})
    yt_cache_path.write_text(json.dumps(yt_cache, indent=2, sort_keys=True), encoding="utf-8")

    statuses, fresh = [], []
    resolvable = [s for s in sources if not s.get("_unresolved")]
    with ThreadPoolExecutor(max_workers=12) as pool:
        for st, items in pool.map(lambda s: process_source(s, cfg), resolvable):
            statuses.append(st)
            fresh.extend(items)
    for s in sources:
        if s.get("_unresolved"):
            statuses.append({"name": s["name"], "url": s["url"], "ok": False, "items": 0, "kept": 0,
                             "error": "YouTube-Kanal-ID nicht gefunden"})

    # Mit dem bisherigen Bestand zusammenführen (first_seen behalten, Duplikate entfernen)
    news_path = DATA / "news.json"
    old = json.loads(news_path.read_text(encoding="utf-8")).get("items", []) if news_path.exists() else []
    by_id: dict[str, dict] = {}
    seen_titles: set[str] = set()
    now_iso = NOW.isoformat()
    for it in old:
        by_id[it["id"]] = it
    new_today = []
    for it in fresh:
        prev = by_id.get(it["id"])
        it["first_seen"] = prev["first_seen"] if prev else now_iso
        if not prev:
            new_today.append(it)
        by_id[it["id"]] = it

    items = []
    for it in by_id.values():
        ref = parse_date(it.get("published")) or parse_date(it["first_seen"])
        if ref < NOW - timedelta(days=KEEP_BY_CAT.get(it["category"], KEEP_DAYS)):
            continue
        key = re.sub(r"\W+", "", it["title"].lower())[:80]
        if key in seen_titles:
            continue
        seen_titles.add(key)
        items.append(it)
    items.sort(key=lambda x: x.get("published") or x["first_seen"], reverse=True)
    items = items[:MAX_ITEMS]

    news_path.write_text(json.dumps({"updated": now_iso, "count": len(items), "items": items},
                                    ensure_ascii=False, indent=1), encoding="utf-8")
    statuses.sort(key=lambda s: (s["ok"], s["name"]))
    (DATA / "status.json").write_text(json.dumps({"updated": now_iso, "sources": statuses},
                                                 ensure_ascii=False, indent=1), encoding="utf-8")

    # Tagesarchiv: alles, was heute neu aufgetaucht ist
    day = NOW.strftime("%Y-%m-%d")
    arch = DATA / "archive" / f"{day}.json"
    prev_arch = json.loads(arch.read_text(encoding="utf-8")).get("items", []) if arch.exists() else []
    ids = {x["id"] for x in prev_arch}
    prev_arch.extend(x for x in new_today if x["id"] not in ids)
    arch.write_text(json.dumps({"date": day, "items": prev_arch}, ensure_ascii=False, indent=1), encoding="utf-8")

    ok = sum(1 for s in statuses if s["ok"])
    print(f"{ok}/{len(statuses)} Quellen erreichbar, {len(new_today)} neue Einträge, {len(items)} im Feed.")
    for s in statuses:
        if not s["ok"]:
            print(f"  ✗ {s['name']}: {s.get('error')}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
