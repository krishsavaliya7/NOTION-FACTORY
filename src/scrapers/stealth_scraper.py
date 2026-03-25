"""
FACTORY Stealth Scraper — multi-layer bot detection bypass
Uses: curl_cffi (TLS impersonation) + cloudscraper (Cloudflare bypass) + fallbacks

Usage:
    python src/scrapers/stealth_scraper.py reddit "notion template"
    python src/scrapers/stealth_scraper.py twitter "productivity tools"
    python src/scrapers/stealth_scraper.py google "best notion templates 2026"
"""

import json
import re
import sys
import time
import random
from urllib.parse import quote_plus

from curl_cffi import requests as cffi_requests
from fake_useragent import UserAgent
import cloudscraper

ua = UserAgent()

# ── Helpers ──────────────────────────────────────────────────────────────

def jitter(low: float = 0.5, high: float = 2.0):
    time.sleep(random.uniform(low, high))


def _make_headers(accept: str = "text/html") -> dict:
    return {
        "User-Agent": ua.random,
        "Accept": accept,
        "Accept-Language": "en-US,en;q=0.9",
        "Accept-Encoding": "gzip, deflate, br",
        "DNT": "1",
        "Connection": "keep-alive",
    }


def stealth_get(url: str, params: dict | None = None, retries: int = 3,
                accept: str = "text/html") -> dict | str:
    """Layer 1: curl_cffi with Chrome TLS fingerprint impersonation."""
    headers = _make_headers(accept)

    for attempt in range(retries):
        try:
            resp = cffi_requests.get(
                url, params=params, headers=headers,
                impersonate="chrome131", timeout=30, allow_redirects=True,
            )
            if resp.status_code == 429:
                wait = (attempt + 1) * 5 + random.uniform(1, 3)
                print(f"[stealth] 429, waiting {wait:.1f}s...", file=sys.stderr)
                time.sleep(wait)
                continue
            if resp.status_code == 403:
                raise Exception(f"403 Forbidden")

            resp.raise_for_status()
            ct = resp.headers.get("content-type", "")
            return resp.json() if "json" in ct else resp.text

        except Exception as e:
            if attempt == retries - 1:
                raise
            print(f"[stealth] curl_cffi retry {attempt+1}: {e}", file=sys.stderr)
            jitter(1, 3)
    return ""


def cloudscraper_get(url: str, params: dict | None = None, retries: int = 2) -> dict | str:
    """Layer 2: cloudscraper for Cloudflare-protected sites."""
    scraper = cloudscraper.create_scraper(
        browser={"browser": "chrome", "platform": "windows", "mobile": False}
    )
    for attempt in range(retries):
        try:
            resp = scraper.get(url, params=params, timeout=30)
            if resp.status_code == 429:
                time.sleep((attempt + 1) * 5)
                continue
            resp.raise_for_status()
            ct = resp.headers.get("content-type", "")
            return resp.json() if "json" in ct else resp.text
        except Exception as e:
            if attempt == retries - 1:
                raise
            print(f"[stealth] cloudscraper retry {attempt+1}: {e}", file=sys.stderr)
            jitter(1, 3)
    return ""


def multi_layer_get(url: str, params: dict | None = None,
                    accept: str = "text/html") -> dict | str:
    """Try curl_cffi first, fall back to cloudscraper."""
    try:
        return stealth_get(url, params=params, accept=accept)
    except Exception as e:
        print(f"[stealth] curl_cffi failed ({e}), trying cloudscraper...", file=sys.stderr)
    try:
        return cloudscraper_get(url, params=params)
    except Exception as e2:
        print(f"[stealth] cloudscraper also failed: {e2}", file=sys.stderr)
        raise


# ── Reddit Scraper ───────────────────────────────────────────────────────

def scrape_reddit(query: str, limit: int = 15) -> list[dict]:
    """Scrape Reddit with multi-layer bypass. JSON API → old.reddit → cloudscraper."""
    endpoints = [
        "https://old.reddit.com/search.json",
        "https://www.reddit.com/search.json",
    ]
    params = {"q": query, "sort": "top", "t": "month", "limit": str(limit)}

    for endpoint in endpoints:
        jitter(0.5, 1.5)
        try:
            data = multi_layer_get(endpoint, params=params,
                                   accept="application/json, text/html")
            if isinstance(data, dict):
                posts = _parse_reddit_json(data)
                if posts:
                    return posts[:limit]
        except Exception as e:
            print(f"[stealth] reddit endpoint {endpoint} failed: {e}", file=sys.stderr)

    # Final fallback: scrape HTML
    try:
        jitter(0.5, 1.0)
        html = multi_layer_get(
            f"https://old.reddit.com/search?q={quote_plus(query)}&sort=top&t=month"
        )
        if isinstance(html, str):
            return _parse_reddit_html(html, limit)
    except Exception as e:
        print(f"[stealth] reddit HTML fallback failed: {e}", file=sys.stderr)

    return []


def _parse_reddit_json(data: dict) -> list[dict]:
    posts = []
    for child in data.get("data", {}).get("children", []):
        d = child.get("data", {})
        title = (d.get("title") or "").strip()
        if not title:
            continue
        posts.append({
            "title": title,
            "body": (d.get("selftext") or "")[:500].strip(),
            "url": f"https://www.reddit.com{d.get('permalink', '')}",
            "subreddit": d.get("subreddit", ""),
            "score": d.get("score", 0),
            "num_comments": d.get("num_comments", 0),
            "author": d.get("author", ""),
        })
    return posts


def _parse_reddit_html(html: str, limit: int) -> list[dict]:
    posts = []
    parts = html.split('class="search-result"')
    for part in parts[1:limit+1]:
        title_match = re.search(r'class="search-title[^"]*"[^>]*><a[^>]*>([^<]+)', part)
        href_match = re.search(r'class="search-title[^"]*"[^>]*><a\s+href="([^"]+)"', part)
        body_match = re.search(r'class="search-expando[^"]*"[^>]*>.*?<p>([^<]+)', part, re.DOTALL)

        title = title_match.group(1).strip() if title_match else ""
        if not title:
            continue
        posts.append({
            "title": title,
            "body": (body_match.group(1).strip() if body_match else "")[:500],
            "url": href_match.group(1) if href_match else "",
            "platform": "reddit",
        })
    return posts


# ── Twitter/X Scraper (Nitter) ───────────────────────────────────────────

NITTER_INSTANCES = [
    "https://nitter.privacydev.net",
    "https://nitter.poast.org",
    "https://nitter.woodland.cafe",
]

def scrape_twitter(query: str, limit: int = 15) -> list[dict]:
    for instance in NITTER_INSTANCES:
        try:
            jitter(0.5, 1.5)
            html = multi_layer_get(f"{instance}/search", params={"f": "tweets", "q": query})
            if isinstance(html, str):
                posts = _parse_nitter_html(html, instance, limit)
                if posts:
                    return posts
        except Exception as e:
            print(f"[stealth] nitter {instance} failed: {e}", file=sys.stderr)
    return []


def _parse_nitter_html(html: str, instance: str, limit: int) -> list[dict]:
    posts = []
    parts = html.split('class="timeline-item"')
    for part in parts[1:limit+1]:
        username = ""
        um = re.search(r'class="username"[^>]*>@([^<]+)', part)
        if um:
            username = um.group(1).strip()

        text = ""
        cm = re.search(r'class="tweet-content[^"]*"[^>]*>(.*?)</div>', part, re.DOTALL)
        if cm:
            text = re.sub(r'<[^>]+>', ' ', cm.group(1)).strip()
            text = re.sub(r'\s+', ' ', text)

        link = ""
        lm = re.search(r'class="tweet-link"[^>]*href="([^"]+)"', part)
        if lm:
            link = instance + lm.group(1)

        if text:
            posts.append({
                "title": text[:120],
                "body": text,
                "url": link,
                "author": username,
                "platform": "twitter",
            })
    return posts


# ── Google Scraper ───────────────────────────────────────────────────────

def scrape_google(query: str, limit: int = 10) -> list[dict]:
    jitter(1.0, 2.5)
    html = multi_layer_get(f"https://www.google.com/search?q={quote_plus(query)}&num={limit}")
    if isinstance(html, dict):
        return []

    results = []
    parts = html.split('class="g"')
    for part in parts[1:limit+1]:
        title = ""
        tm = re.search(r'<h3[^>]*>(.*?)</h3>', part, re.DOTALL)
        if tm:
            title = re.sub(r'<[^>]+>', '', tm.group(1)).strip()

        link = ""
        hm = re.search(r'href="(https?://[^"]+)"', part)
        if hm:
            link = hm.group(1)

        snippet = ""
        sm = re.search(r'class="VwiC3b[^"]*"[^>]*>(.*?)</span>', part, re.DOTALL)
        if sm:
            snippet = re.sub(r'<[^>]+>', '', sm.group(1)).strip()

        if title:
            results.append({"title": title, "body": snippet, "url": link, "platform": "google"})

    return results


# ── Main ─────────────────────────────────────────────────────────────────

SCRAPERS = {"reddit": scrape_reddit, "twitter": scrape_twitter, "google": scrape_google}

def scrape(platform: str, query: str, limit: int = 15) -> list[dict]:
    fn = SCRAPERS.get(platform)
    if not fn:
        raise ValueError(f"Unknown platform: {platform}. Use: {list(SCRAPERS.keys())}")
    return fn(query, limit)


if __name__ == "__main__":
    platform = sys.argv[1] if len(sys.argv) > 1 else "reddit"
    query = sys.argv[2] if len(sys.argv) > 2 else "notion template"
    limit = int(sys.argv[3]) if len(sys.argv) > 3 else 15

    print(f"[stealth] Scraping {platform}: \"{query}\" (limit={limit})", file=sys.stderr)
    results = scrape(platform, query, limit)
    print(json.dumps(results, indent=2))
    print(f"[stealth] Found {len(results)} results", file=sys.stderr)
