"""Scoped FTPS release. Fail closed on production drift; no database/credential/host config changes."""
import ftplib
import hashlib
import io
import json
import os
import re
import ssl
import subprocess
from pathlib import Path
from urllib.request import Request, urlopen

BASE = "https://pdgsystems.bg/"
BASE_COMMIT = "fb18d37266b99595d5a7de216ea58feed72e18b4"
# Exact hashes from production's backed-up files, reviewed against BASE_COMMIT.
# Differences were only UTF-8 meta tag placement and trailing line endings.
REVIEWED_LIVE_SHA256 = {
    "solar-cad.html": "2932393296b3316b24eace3561618a46c7075c1ba71b39deca8a5219ecf5bc3f",
    "electric-cad.html": "e34d7925af78a4b449586d25f9382cc33d151ebd451612934a2239493d0f1d03",
    "pdg-ems/index.html": "66f9d4ef04f93acd221b000c72c364d77c375ff8b0875c59f5897fba7647ba93",
}
FILES = (
    "site-navigation.css", "site-navigation.js", "catalog-app.js", "catalog-card.js",
    "catalog-filters.css", "shop-search.js", "product.js", "shopping-tools-core.js",
    "cad-demo.js", "api/seo-render.php", "social-page.php", "index.html", "shop.html", "catalog.html",
    "product.html", "shopping-tools.html", "solar-cad.html", "electric-cad.html",
    "cad-demo.html", "help-center.html", "photovoltaic-systems.html", "ai-asistent.html",
    "pdg-ems/index.html", "pdg-ops/index.html", "about.html", "contact.html",
    "contacts.html", "services.html", "projects.html", "shop-tools.html",
)

def old_source(path):
    result = subprocess.run(["git", "show", f"{BASE_COMMIT}:{path}"], capture_output=True)
    return result.stdout if result.returncode == 0 else None

def read(ftp, path):
    f = io.BytesIO()
    try:
        ftp.retrbinary("RETR " + path, f.write)
    except ftplib.error_perm as error:
        if str(error).startswith("550"):
            return None
        raise
    return f.getvalue()

def upload(ftp, path, body):
    ftp.storbinary("STOR " + path, io.BytesIO(body))
    if read(ftp, path) != body:
        raise RuntimeError("FTPS upload validation failed: " + path)

def verify_public(sha, new):
    def get(path):
        url = BASE + path + ("&" if "?" in path else "?") + "audit_release=" + sha
        with urlopen(Request(url, headers={"Cache-Control": "no-cache", "User-Agent": "PDG-Audit-Release-Check"}), timeout=45) as response:
            if response.status != 200: raise RuntimeError("Public HTTP error: " + path)
            return response.read()
    for path in FILES:
        if path.endswith((".js", ".css")) and get(path) != new[path]:
            raise RuntimeError("Public asset differs: " + path)
    checks = {
        "": [b"site-navigation.js?v=audit-20270101", b"pdg-ai-widget.js"],
        "catalog.html?page=2": [b"catalog-app.js?v=audit-20270101", b"catalog-card.js?v=audit-20270101"],
        "catalog.html?page=10": [b"catalog-app.js?v=audit-20270101"],
        "catalog.html?page=14": [b"catalog-app.js?v=audit-20270101"],
        "shop.html": [b"shop-search.js?v=audit-20270101", b"id=\"shop-featured\""],
        "shopping-tools.html": [b"shopping-tools-core.js?v=audit-20270101"],
        "solar-cad.html": [b"cad-demo.html?mode=solar", b"site-navigation.js?v=audit-20270101"],
        "electric-cad.html": [b"cad-demo.html?mode=electric", b"site-navigation.js?v=audit-20270101"],
        "cad-demo.html": [b"cad-demo.js?v=1", b"connect-src 'none'"],
        "help-center.html": [b"site-navigation.js?v=audit-20270101"],
        "photovoltaic-systems.html": [b"site-navigation.js?v=audit-20270101", b'hidden aria-hidden="true"'],
        "ai-asistent.html": [b"site-navigation.js?v=audit-20270101"],
        "pdg-ems/": [b"site-navigation.js?v=audit-20270101"],
        "pdg-ops/": [b"site-navigation.js?v=audit-20270101"],
    }
    for path, markers in checks.items():
        html = get(path)
        if not all(marker in html for marker in markers):
            raise RuntimeError("Public marker missing: " + path)
        if path == "" and "Празниците предстоят".encode() in html:
            raise RuntimeError("Outdated homepage banner")
    for path in ("about.html", "contact.html", "contacts.html", "services.html", "projects.html", "shop-tools.html"):
        if b'http-equiv="refresh"' not in get(path):raise RuntimeError("Missing compatibility page: "+path)
    data = json.loads(get("api/products.php"))
    if not isinstance(data.get("products"), list) or not data["products"] or data.get("prices_visible") is not True:
        raise RuntimeError("Guest catalog unavailable or unexpected price visibility")
    item = next((p for p in data["products"] if float(p.get("price") or 0) > 0), None)
    if not item: raise RuntimeError("No priced product in public catalog")
    html = get("product.html?id=" + str(int(item["id"])))
    if b"product.js?v=audit-20270101" not in html or "с ДДС".encode() not in html or "без ДДС".encode() not in html:
        raise RuntimeError("Product price rendering verification failed")
    print("AUDIT_PUBLIC_CHECKS_PASSED: catalog products", len(data["products"]), "; public pages and assets verified", flush=True)

def main():
    sha = os.environ["GITHUB_SHA"]
    if not re.fullmatch(r"[a-f0-9]{40}", sha): raise RuntimeError("Invalid source revision")
    suffix = ".audit-" + sha[:12]
    new = {path: Path(path).read_bytes() for path in FILES}
    backup=Path("production-backup");backup.mkdir(exist_ok=True)
    old={};staged=[];published=[]
    with ftplib.FTP_TLS(context=ssl.create_default_context(), timeout=60) as ftp:
        ftp.connect(os.environ["FTP_HOST"],21);ftp.login(os.environ["FTP_USER"],os.environ["FTP_PASSWORD"]);ftp.prot_p();ftp.cwd("/")
        # Complete read-only preflight before any write. Do not overwrite server-side fixes.
        drift=[]
        for path in FILES:
            old[path]=read(ftp,path)
            if old[path] not in (old_source(path),new[path]):
                known = old[path] is not None and hashlib.sha256(old[path]).hexdigest() == REVIEWED_LIVE_SHA256.get(path)
                if not known:drift.append(path)
                else:print("AUDIT_REVIEWED_HEAD_FORMAT",path,flush=True)
            if old[path] is not None:
                saved=backup/path;saved.parent.mkdir(parents=True,exist_ok=True);saved.write_bytes(old[path])
        if drift:
            raise RuntimeError("AUDIT_PRODUCTION_DRIFT: no upload performed; reconcile " + ", ".join(drift))
        print("AUDIT_PREFLIGHT_PASSED: all files match reviewed base or target",flush=True)
        try:
            for path in FILES:
                if old[path]==new[path]:continue
                stage=path+suffix;staged.append(stage);upload(ftp,stage,new[path])
            for path in FILES:
                if old[path]==new[path]:continue
                ftp.rename(path+suffix,path);published.append(path)
            for path in FILES:
                if read(ftp,path)!=new[path]:raise RuntimeError("FTPS final mismatch: "+path)
            verify_public(sha,new)
            print("AUDIT_RELEASE_COMPLETE",sha,len(published),flush=True)
        except Exception:
            for path in reversed(published):
                if old[path] is None:ftp.delete(path)
                else:
                    restore=path+suffix+".restore";upload(ftp,restore,old[path]);ftp.rename(restore,path)
            print("AUDIT_RELEASE_ROLLBACK",len(published),flush=True)
            raise
        finally:
            for stage in staged:
                try:ftp.delete(stage)
                except ftplib.error_perm:pass
if __name__=="__main__":
    main()
