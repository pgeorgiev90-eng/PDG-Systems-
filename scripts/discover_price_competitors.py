"""Find candidate product pages. Search results are leads, never confirmed prices."""

import argparse
import json
import os
from pathlib import Path
from urllib.parse import urlencode, urlsplit, urlunsplit
from urllib.request import Request, urlopen


SERPER_ENDPOINT = "https://google.serper.dev/search"
SEARCH_ENDPOINT = "https://api.search.brave.com/res/v1/web/search"
FIRST_PARTY_HOST = "pdgsystems.bg"


def candidates(payload):
    seen = set()
    results = payload.get("results", payload.get("web", {}).get("results", []))
    for result in results:
        try:
            address = urlsplit(result.get("url", ""))
            host = address.hostname
            if not host or address.scheme != "https" or address.username or address.password:
                continue
            if address.port not in (None, 443):
                continue
        except (TypeError, ValueError):
            continue
        host = host.lower().rstrip(".")
        if host in {"google.com", "google.bg"} or host.endswith((".google.com", ".google.bg")):
            continue
        if host == FIRST_PARTY_HOST or host.endswith("." + FIRST_PARTY_HOST):
            continue
        url = urlunsplit(("https", host, address.path or "/", address.query, ""))
        if url not in seen:
            seen.add(url)
            yield {
                "domain": host.removeprefix("www."),
                "source_url": url,
                "title": result.get("title", ""),
                "status": "candidate",
            }


def discover(code, name, token="", searx_url="", brand=""):
    identity = code.strip() or name.strip()
    if not identity:
        raise ValueError("Product code or name is required")
    # Catalog identifiers should be treated as text in the search query.
    identity = " ".join(identity.replace('"', "").split())[:280]
    maker = " ".join(brand.replace('"', "").split())[:60]
    if code.strip():
        term = f'{maker} "{identity}" цена -site:{FIRST_PARTY_HOST}'.strip()
    else:
        term = f'{identity} цена -site:{FIRST_PARTY_HOST}'
    google_key = serper_key()
    if not searx_url and not token and not google_key:
        raise ValueError("Configure Serper, PDG_SEARXNG_URL or BRAVE_SEARCH_API_KEY")
    results = {}
    providers = []
    errors = []
    if google_key:
        try:
            for item in serper_candidates(term, google_key):
                results.setdefault(item["source_url"], item)
            providers.append("Google via Serper")
        except (OSError, ValueError) as error:
            errors.append(error)
    if searx_url:
        endpoint = searx_url.rstrip("/") + "/search"
        # Query Google and other indexes in the same request. A failing engine
        # must not hide valid links returned by the others.
        queries = [term]
        if code.strip():
            relaxed = " ".join(identity.replace("/", " ").replace("+", " ").split())
            alternative = f"{maker} {relaxed} цена -site:{FIRST_PARTY_HOST}".strip()
            if alternative != term:
                queries.append(alternative)
        for query in queries:
            try:
                payload = search_json(endpoint, {"q": ("!bing !duckduckgo " if google_key else "!google !bing !duckduckgo ") + query,
                    "language": "bg", "format": "json"})
                if not payload.get("results") and payload.get("unresponsive_engines"):
                    raise OSError("SearXNG returned no results from available engines")
                providers.append("SearXNG")
                for item in candidates(payload):
                    results.setdefault(item["source_url"], item)
                if len({item["domain"] for item in results.values()}) >= 8:
                    break
            except (OSError, ValueError) as error:
                errors.append(error)
                break
    if token:
        try:
            for item in brave_candidates(term, token):
                results.setdefault(item["source_url"], item)
            providers.append("Brave")
        except (OSError, ValueError) as error:
            errors.append(error)
    if not providers:
        raise OSError("Configured search providers are unavailable") from errors[-1]
    # Give each distinct merchant a chance before returning additional links
    # from merchants already present in the shortlist.
    domains = set()
    first, extra = [], []
    for item in results.values():
        domain = item["domain"]
        (extra if domain in domains else first).append(item)
        domains.add(domain)
    return (first + extra)[:18]


def serper_key():
    key = os.environ.get("SERPER_API_KEY", "").strip()
    if key:
        return key
    try:
        return (Path.home() / ".config/pdg-market/serper.key").read_text().strip()
    except OSError:
        return ""


def serper_candidates(term, key):
    params = json.dumps({"q": term, "gl": "bg", "hl": "bg", "num": 10}).encode()
    request = Request(SERPER_ENDPOINT, data=params, method="POST", headers={
        "Accept": "application/json", "Content-Type": "application/json", "X-API-KEY": key,
    })
    with urlopen(request, timeout=15) as response:
        payload = json.loads(response.read(2_000_000))
    if not isinstance(payload, dict) or not isinstance(payload.get("organic"), list):
        raise ValueError("Invalid Google search response from Serper")
    links = [{"url": item.get("link", ""), "title": item.get("title", "")}
             for item in payload["organic"] if isinstance(item, dict)]
    return list(candidates({"results": links}))


def search_json(endpoint, parameters, token=""):
    headers = {"Accept": "application/json"}
    if token:
        headers["X-Subscription-Token"] = token
    request = Request(endpoint + "?" + urlencode(parameters), headers=headers)
    with urlopen(request, timeout=20) as response:
        payload = json.load(response)
    if not isinstance(payload, dict):
        raise ValueError("Invalid search response")
    return payload


def brave_candidates(term, token):
    payload = search_json(SEARCH_ENDPOINT,
                          {"q": term, "country": "BG", "search_lang": "bg", "count": 15},
                          token)
    return list(candidates(payload))[:15]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--code", default="")
    parser.add_argument("--name", default="")
    args = parser.parse_args()
    token = os.environ.get("BRAVE_SEARCH_API_KEY", "").strip()
    searx_url = os.environ.get("PDG_SEARXNG_URL", "").strip()
    if not token and not searx_url and not serper_key():
        parser.error("Configure Serper, PDG_SEARXNG_URL or BRAVE_SEARCH_API_KEY")
    try:
        results = discover(args.code, args.name, token, searx_url)
    except (OSError, ValueError) as error:
        parser.exit(1, f"Search failed: {error}\n")
    print(json.dumps(results, ensure_ascii=False))


if __name__ == "__main__":
    main()
