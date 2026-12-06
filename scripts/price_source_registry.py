"""Persistent shop-scoped index for competitor domains and product pages."""

import os
import sqlite3
import time
import unicodedata
from pathlib import Path
from urllib.parse import urlsplit, urlunsplit

WEEK = 7 * 86400
RETRY = 15 * 60


def product_key(code, name):
    return " ".join(unicodedata.normalize("NFKC", code or name).casefold().split())


class SourceRegistry:
    def __init__(self, market, excluded=()):
        if market not in {"pdg-klimat", "pdg-systems"}:
            raise ValueError("Unknown shop")
        self.excluded = set(excluded) | {"pdgsystems.bg", "intermetal.bg", "google.com", "google.bg"}
        directory = Path(os.environ.get("PDG_PRICE_REGISTRY_DIR",
                                        str(Path.home() / ".local/share/pdg-price-sources")))
        directory.mkdir(mode=0o700,parents=True,exist_ok=True)
        self.db = sqlite3.connect(directory / (market + ".sqlite"), timeout=8)
        self.db.row_factory = sqlite3.Row
        self.db.execute("PRAGMA journal_mode=WAL")
        self.db.executescript("""
            CREATE TABLE IF NOT EXISTS merchants (
                domain TEXT PRIMARY KEY, first_seen INTEGER NOT NULL,last_seen INTEGER NOT NULL
            );
            CREATE TABLE IF NOT EXISTS pages (
                product TEXT NOT NULL,url TEXT NOT NULL,domain TEXT NOT NULL,title TEXT NOT NULL,
                first_seen INTEGER NOT NULL,last_seen INTEGER NOT NULL,checked_at INTEGER NOT NULL DEFAULT 0,
                priced INTEGER NOT NULL DEFAULT 0,confirmed INTEGER NOT NULL DEFAULT 0,
                status TEXT NOT NULL DEFAULT 'candidate', failures INTEGER NOT NULL DEFAULT 0,
                PRIMARY KEY(product,url)
            );
            CREATE INDEX IF NOT EXISTS source_pages_merchant ON pages(domain,last_seen);
            CREATE TABLE IF NOT EXISTS discovery (
                product TEXT PRIMARY KEY,last_attempt INTEGER NOT NULL,last_success INTEGER NOT NULL DEFAULT 0
            );
        """)

    def start_discovery(self, product, now=None):
        timestamp = int(time.time()) if now is None else now
        with self.db:
            changed = self.db.execute("""
                INSERT INTO discovery(product,last_attempt,last_success) VALUES (?,?,0)
                ON CONFLICT(product) DO UPDATE SET last_attempt=excluded.last_attempt
                WHERE discovery.last_attempt <= ? AND discovery.last_success <= ?
                """,(product,timestamp,timestamp-RETRY,timestamp-WEEK)).rowcount
        return bool(changed)

    def discovery_succeeded(self, product, now=None):
        timestamp = int(time.time()) if now is None else now
        with self.db:
            self.db.execute("UPDATE discovery SET last_success=? WHERE product=?", (timestamp,product))

    def remember(self, product, candidate):
        try:
            address = urlsplit(candidate["source_url"])
            host = (address.hostname or "").rstrip(".")
            if address.scheme != "https" or not host or address.port not in (443,None) or address.username or address.password:
                return
        except (ValueError,KeyError,TypeError):
            return
        domain = host.removeprefix("www.")
        if any(domain == item or domain.endswith("." + item) for item in self.excluded):
            return
        url = urlunsplit(("https",host,address.path,address.query,""))
        now = int(time.time())
        title = str(candidate.get("title",""))[:350]
        with self.db:
            self.db.execute("""
                INSERT INTO merchants VALUES (?,?,?) ON CONFLICT(domain) DO UPDATE SET last_seen=excluded.last_seen
                """,(domain,now,now))
            self.db.execute("""
                INSERT INTO pages(product,url,domain,title,first_seen,last_seen) VALUES (?,?,?,?,?,?)
                ON CONFLICT(product,url) DO UPDATE SET title=excluded.title,last_seen=excluded.last_seen
                """,(product,url,domain,title,now,now))

        return url

    def summary(self):
        merchants = self.db.execute("SELECT COUNT(*) FROM merchants").fetchone()[0]
        pages = self.db.execute("SELECT COUNT(*) FROM pages").fetchone()[0]
        checked = self.db.execute("SELECT COUNT(*) FROM pages WHERE checked_at>0").fetchone()[0]
        return {"domains":merchants,"product_pages":pages,"checked_pages":checked}

    def checked(self, product, candidate):
        url = self.remember(product,candidate)
        if url is None:
            return
        priced = bool(candidate.get("price"))
        confirmed = candidate.get("confirmed") is True
        status = "confirmed" if confirmed else "observed" if priced else "candidate"
        with self.db:
            self.db.execute("""
                UPDATE pages SET checked_at=?,priced=?,confirmed=?,status=?,failures=CASE WHEN ? THEN 0 ELSE failures+1 END
                WHERE product=? AND url=?
                """,(int(time.time()),priced,confirmed,status,priced,product,url))

    def known_pages(self, product, limit=12):
        return [dict(row) for row in self.db.execute("""
            SELECT domain,url AS source_url,title,'candidate' AS status
            FROM pages WHERE product=?
              AND domain NOT IN ('google.com', 'google.bg')
              AND domain NOT LIKE '%.google.com' AND domain NOT LIKE '%.google.bg'
            ORDER BY (failures>=3), confirmed DESC,priced DESC, checked_at ASC,last_seen DESC LIMIT ?
            """,(product,limit))]

    def known_merchants(self, product, limit=2):
        return [row["domain"] for row in self.db.execute("""
            SELECT m.domain FROM merchants m LEFT JOIN pages p ON p.domain=m.domain
            WHERE m.domain NOT IN ('google.com', 'google.bg')
              AND m.domain NOT LIKE '%.google.com' AND m.domain NOT LIKE '%.google.bg'
            GROUP BY m.domain ORDER BY max(CASE WHEN p.product=? THEN 1 ELSE 0 END) DESC,
                sum(p.confirmed) DESC,sum(p.priced) DESC,m.last_seen DESC LIMIT ?
            """,(product,limit))]
