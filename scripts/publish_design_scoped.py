"""Approved presentation-only FTPS release. Preflight, asset-first, exact backup and rollback."""
import argparse
import ftplib
import hashlib
import io
import json
import os
from pathlib import Path
import re
import ssl
import subprocess
from urllib.error import HTTPError
from urllib.parse import urlparse
from urllib.request import Request, urlopen

BASE = "42d15d26bc1c0730471833e83a370e8d6fca0381"
TARGET = "d501ac49414225859221eab68064ffa6f7070568"
BRANCH = "refs/heads/redesign/pdg-design-system-2027-01-02"
ORIGIN = "https://pdgsystems.bg/"
CSS = (
    "pdg-design-admin-38be1a73fafc.css",
    "pdg-design-public-d14343faacd6.css",
)
PAGES = (
    "admin-dashboard.html", "admin-electric.html", "admin-growth.html",
    "admin-orders.html", "admin-price-history.html", "ai-asistent.html",
    "auth.html", "cart.html", "catalog.html", "deye-support.html",
    "electric-cad.html", "electrical-panels.html", "gotovi-reshenia.html",
    "help-center.html", "index.html", "pdg-ems/index.html",
    "photovoltaic-systems.html", "pokupka-na-izplashtane.html", "product.html",
    "shop.html", "shopping-tools.html", "solar-cad.html", "solax-support.html",
    "zavarsheni-obekti.html",
)
IMAGES = (
    "assets/projects/flat-roof-overview.webp",
    "assets/electrical-panel-approved.webp",
    "assets/pdg-shop-house-hero.jpg",
    "assets/solar-cad-homepage.webp",
    "assets/electric-cad-homepage.webp",
    "assets/unicredit-financing.svg",
)
# Previously reviewed audit dependencies already on main; old navigation hashes
# are from the Jan 1 production backup. No business/API changes are included.
AUDIT_ASSETS = ("site-navigation.css","site-navigation.js","cad-demo.js","cad-demo.html","catalog-filters.css","catalog-app.js")
REVIEWED_OLD_AUDIT_SHA256 = {
    "site-navigation.css":"be277fa89c948a1479cfd8d9ff749ae50cc7c47ea4f8d6e5c71f8b1561b3d4bc",
    "site-navigation.js":"e6189680e17bef578c56c68dff97d64178a38d3afd3025539c5fe08da001118e",
    "catalog-filters.css":"56c84036d899e7677dd1ea7faf6ffd038dbae65be9884f9bdc9d36fa0eb0dcfd",
    "catalog-app.js":"148fdc6ab49b5ed9bd007569d4b6f0aa17e75e34359535ee8916ebc30d8b23e2",
}
REVIEWED_CI_ONLY = (
    ".github/workflows/pdg-design-regression.yml", "tests/admin_crm_ui_test.cjs",
    "tests/design_browser.cjs", "tests/design_contract.py",
)

# Exact live bytes reviewed against BASE: only older audited navigation, footer,
# CAD demo links (+ favicon ordering on four pages). No newer business logic.
REVIEWED_LIVE_SHA256 = {'ai-asistent.html': '377489652b078235e7bc028c0fbdbc111a70ead347e22406a937b59aa792ae2c', 'deye-support.html': '0eb082f2aba5b659439ea26d1f58f39292f103e952b0a3c0145b8d134f4b6b14', 'electric-cad.html': 'e34d7925af78a4b449586d25f9382cc33d151ebd451612934a2239493d0f1d03', 'pdg-ems/index.html': '66f9d4ef04f93acd221b000c72c364d77c375ff8b0875c59f5897fba7647ba93', 'solar-cad.html': '2932393296b3316b24eace3561618a46c7075c1ba71b39deca8a5219ecf5bc3f', 'zavarsheni-obekti.html': '2aabbbe6c8c2e8d2c263c4e35ba1ec94d693289b87e15af0748aa933a6f97533'}

def digest(body):
    return hashlib.sha256(body).hexdigest() if body is not None else None

def git_source(ref, path):
    return subprocess.check_output(["git", "show", f"{ref}:{path}"])

def normalized(body):
    # Only byte encoding / line ending equivalence, never remove real content.
    return body.removeprefix(b"\xef\xbb\xbf").replace(b"\r\n", b"\n").rstrip(b"\n") if body is not None else None

def missing(exc):
    return str(exc).startswith("550")

class FTP:
    def __init__(self, ftp):
        self.ftp = ftp
    def read(self, path):
        out = io.BytesIO()
        try:
            self.ftp.retrbinary("RETR " + path, out.write)
        except ftplib.error_perm as exc:
            if missing(exc):
                return None
            raise
        return out.getvalue()
    def stage(self, path, body):
        self.ftp.storbinary("STOR " + path, io.BytesIO(body))
        if self.read(path) != body:
            raise RuntimeError("Stage hash mismatch: " + path)
    def replace(self, stage, path):
        self.ftp.rename(stage, path)
    def delete(self, path):
        self.ftp.delete(path)

def http_get(path):
    suffix = "&" if "?" in path else "?"
    request = Request(ORIGIN + path + suffix + "pdg_design_verify=" + TARGET[:12],
                      headers={"Cache-Control": "no-cache", "User-Agent": "PDG-Design-Release-Check/1"})
    try:
        with urlopen(request, timeout=40) as r:
            if urlparse(r.geturl()).hostname not in ("pdgsystems.bg", "www.pdgsystems.bg"):
                raise RuntimeError("Unexpected external redirect: " + path)
            body = r.read(30_000_001)
            if len(body) > 30_000_000:
                raise RuntimeError("Response too large: " + path)
            return r.status, body, r.headers.get("Content-Type","")
    except HTTPError as exc:
        return exc.code, b"", exc.headers.get("Content-Type","")

def expect_asset(get, path, expected, css=False):
    code, body, ctype = get(path)
    if code != 200 or body != expected:
        raise RuntimeError(f"Public asset mismatch {path}: HTTP {code}, expected {digest(expected)}, got {digest(body)}")
    if css and "text/css" not in ctype.lower():
        raise RuntimeError("Incorrect CSS MIME type: " + path)
    print("PDG_ASSET_PUBLIC_VERIFIED", path, digest(body), flush=True)

def public_health(get):
    status, data, _ = get("api/products.php")
    if status != 200:
        raise RuntimeError("Catalog API baseline/live HTTP " + str(status))
    payload = json.loads(data)
    if not isinstance(payload.get("products"), list) or not payload["products"]:
        raise RuntimeError("Catalog API returned no products")
    item = next((p for p in payload["products"] if str(p.get("id","")).isdigit() and float(p.get("price") or 0) > 0), None)
    if item is None:
        raise RuntimeError("No priced product in catalog")
    print("PDG_CATALOG_READONLY_VERIFIED", len(payload["products"]), flush=True)
    return int(item["id"])

def verify_audit_dependencies(get, source):
    # Previously approved audit dependencies referenced by the exact published HTML.
    for path in ("site-navigation.css", "site-navigation.js", "cad-demo.js", "catalog-filters.css", "catalog-app.js"):
        code, body, _ = get(path)
        if code != 200 or normalized(body) != normalized(source(BASE,path)):
            raise RuntimeError("Existing audit dependency not at reviewed revision: " + path)
    for mode in ("solar","electric"):
        code, body, _ = get("cad-demo.html?mode="+mode)
        if code != 200 or normalized(body) != normalized(source(BASE,"cad-demo.html")):
            raise RuntimeError("Existing CAD demo dependency not at reviewed revision: " + mode)
    print("PDG_AUDIT_DEPENDENCIES_VERIFIED",flush=True)

def page_path(path, product_id):
    return {"index.html":"", "pdg-ems/index.html":"pdg-ems/",
            "product.html":"product.html?id="+str(product_id)}.get(path,path)

def verify_pages(get, new, product_id, anonymous_baseline):
    for path in PAGES:
        route = page_path(path, product_id)
        code, body, _ = get(route)
        if path.startswith("admin-") and anonymous_baseline.get(path) in (401,403) and code == anonymous_baseline[path]:
            print("PDG_ADMIN_ACCESS_STILL_RESTRICTED", path, code, flush=True)
            continue
        required = [x.encode() for x in CSS if x.encode() in new[path]]
        if code != 200 or not required or not all(p in body for p in required):
            raise RuntimeError(f"Live design marker missing: {path} (HTTP {code})")
        print("PDG_PAGE_PUBLIC_VERIFIED", path, flush=True)
    for route in ("catalog.html?page=2","catalog.html?page=10","catalog.html?page=14"):
        code, body, _ = get(route)
        if code != 200 or CSS[1].encode() not in body:
            raise RuntimeError("Live catalog pagination unavailable: " + route)
    # No login attempt and no POST to production.
    code, _, _ = get("api/admin-overview.php")
    if anonymous_baseline.get("admin-api") in (401,403) and code != anonymous_baseline["admin-api"]:
        raise RuntimeError(f"Anonymous admin API access changed: HTTP {code}")
    print("PDG_READONLY_LIVE_SMOKE_PASS", flush=True)

def release(remote, get, source, operation, backup):
    new = {p: source(TARGET,p) for p in CSS+PAGES+IMAGES+AUDIT_ASSETS}
    old_source = {p: source(BASE,p) for p in PAGES+IMAGES+AUDIT_ASSETS}
    if any(new[p] != old_source[p] for p in AUDIT_ASSETS):
        raise RuntimeError("Unexpected change to existing audit dependencies")
    for path in CSS:
        if not digest(new[path]).startswith(path.rsplit("-",1)[1].split(".")[0]):
            raise RuntimeError("Content-address mismatch: " + path)
    old = {p: remote.read(p) for p in CSS+PAGES+IMAGES+AUDIT_ASSETS}
    backup.mkdir(parents=True,exist_ok=True)
    report = {}
    drift = []
    for path in CSS+PAGES+IMAGES+AUDIT_ASSETS:
        prior = old[path]
        if prior is not None:
            dest = backup / path
            dest.parent.mkdir(parents=True, exist_ok=True)
            dest.write_bytes(prior)
        report[path] = {"live":digest(prior),
                        "base":digest(old_source.get(path)), "target":digest(new[path])}
        if path in PAGES:
            if prior != new[path] and normalized(prior) != normalized(old_source[path]) and digest(prior) != REVIEWED_LIVE_SHA256.get(path, "not-reviewed"):
                drift.append(path)
        elif path in AUDIT_ASSETS:
            if prior is not None and normalized(prior) != normalized(new[path]) and digest(prior) != REVIEWED_OLD_AUDIT_SHA256.get(path, "not-reviewed"):
                drift.append(path)
            if prior is None and path.startswith(("site-navigation","catalog-")):
                drift.append(path)
        elif prior is not None and prior != new[path]:
            drift.append(path)
    (backup/"manifest.json").write_text(json.dumps(report,indent=2),encoding="utf-8")
    print("PDG_BACKUP_VERIFIED", len([x for x in old.values() if x is not None]), "existing static files", flush=True)
    if drift:
        for path in drift:
            print("PDG_DRIFT",path,json.dumps(report[path]),flush=True)
        raise RuntimeError("Production drift: no file writes performed; review exact backed up bytes")
    product_id = public_health(get)
    anonymous_baseline = {}
    for path in PAGES:
        code, _, _ = get(page_path(path,product_id))
        if code != 200 and not(path.startswith("admin-") and code in (401,403)):
            raise RuntimeError(f"Preflight page {path}: HTTP {code}")
        anonymous_baseline[path] = code
    anonymous_baseline["admin-api"] = get("api/admin-overview.php")[0]
    print("PDG_PREFLIGHT_PASS", "24 pages, public catalog, exact FTP sources", flush=True)
    if operation == "preflight":
        print("PDG_PREFLIGHT_READ_ONLY_COMPLETE", flush=True)
        return
    if operation != "apply":
        raise RuntimeError("Unsupported operation")
    staged = []
    published = []
    suffix = ".pdg-design-" + TARGET[:12]
    changes = [p for p in CSS+IMAGES+AUDIT_ASSETS+PAGES if old[p] != new[p]]
    try:
        # Stage all changed bytes first, without touching public filenames.
        for path in changes:
            tmp = path + suffix
            if remote.read(tmp) is not None:
                raise RuntimeError("Unexpected pre-existing staging path: " + path)
            staged.append(tmp)
            remote.stage(tmp,new[path])
        # Confirm no other publisher has changed any target during staging.
        for path in CSS+IMAGES+AUDIT_ASSETS+PAGES:
            if remote.read(path) != old[path]:
                raise RuntimeError("Remote changed after backup: " + path)
        for path in CSS+IMAGES+AUDIT_ASSETS:
            if path in changes:
                remote.replace(path+suffix,path)
                published.append(path)
            expect_asset(get,path,new[path],path.endswith(".css"))
        verify_audit_dependencies(get, source)
        print("PDG_ASSET_FIRST_BARRIER_PASS",flush=True)
        for path in PAGES:
            if path in changes:
                remote.replace(path+suffix,path)
                published.append(path)
        for path in CSS+IMAGES+AUDIT_ASSETS+PAGES:
            if remote.read(path) != new[path]:
                raise RuntimeError("Final FTPS readback differs: " + path)
        verify_pages(get,new,public_health(get),anonymous_baseline)
        print("PDG_DESIGN_PRODUCTION_RELEASE_COMPLETE", TARGET, "changed",len(changes),flush=True)
    except Exception:
        errors = []
        # Restore HTML first; only then remove newly introduced assets.
        for path in reversed(published):
            try:
                if remote.read(path) != new[path]:
                    raise RuntimeError("Destination changed concurrently; manual recovery required")
                if old[path] is None:
                    remote.delete(path)
                else:
                    tmp = path+suffix+".restore"
                    staged.append(tmp)
                    remote.stage(tmp,old[path])
                    remote.replace(tmp,path)
                if remote.read(path) != old[path]:
                    raise RuntimeError("Rollback readback mismatch")
            except Exception as exc:
                errors.append(path+":"+str(exc))
        if errors:
            print("PDG_ROLLBACK_INCOMPLETE",json.dumps(errors),flush=True)
        else:
            print("PDG_ROLLBACK_COMPLETE",len(published),flush=True)
        raise
    finally:
        for tmp in staged:
            try:
                if remote.read(tmp) is not None:
                    remote.delete(tmp)
            except Exception:
                print("PDG_STAGING_CLEANUP_WARNING",tmp,flush=True)

def cache_refresh(remote, get, source, backup):
    """Only fix cache keys of two already-approved audit assets; no logic edits."""
    old_html = source(TARGET,"catalog.html")
    expected = old_html
    new = {}
    for original in ("catalog-filters.css","catalog-app.js"):
        contents = source(BASE,original)
        if contents != source(TARGET,original):
            raise RuntimeError("Unexpected audited dependency change")
        stem,ext = original.rsplit(".",1)
        path=stem+"-"+digest(contents)[:12]+"."+ext
        old_ref=(original+"?v=audit-20270101").encode()
        if expected.count(old_ref) != 1:
            raise RuntimeError("Unexpected cache reference in reviewed HTML")
        expected=expected.replace(old_ref,path.encode())
        if source("HEAD",path) != contents:
            raise RuntimeError("Hashed dependency does not match approved bytes")
        new[path]=contents
    if source("HEAD","catalog.html") != expected:
        raise RuntimeError("More than two cache URL revisions in catalog HTML")
    new["catalog.html"]=expected
    old={p:remote.read(p) for p in new}
    backup.mkdir(parents=True,exist_ok=True)
    for p,body in old.items():
        if body is not None: (backup/p).write_bytes(body)
    (backup/"manifest.json").write_text(json.dumps({p:{"live":digest(old[p]),"target":digest(new[p])} for p in new},indent=2))
    if old["catalog.html"] not in (old_html,expected) or any(old[p] is not None and old[p]!=new[p] for p in new if p!="catalog.html"):
        raise RuntimeError("Unreviewed production drift; no writes")
    product_id=public_health(get)
    changed=[p for p in new if old[p]!=new[p]]
    staged=[]; published=[]
    suffix=".pdg-cache-"+TARGET[:12]
    try:
        for p in changed:
            tmp=p+suffix
            if remote.read(tmp) is not None: raise RuntimeError("Existing staging path")
            staged.append(tmp); remote.stage(tmp,new[p])
        if any(remote.read(p)!=old[p] for p in new): raise RuntimeError("Concurrent writer")
        for p in new:
            if p in changed:
                remote.replace(p+suffix,p);published.append(p)
            if p!="catalog.html": expect_asset(get,p,new[p],p.endswith(".css"))
        for route in ("catalog.html","catalog.html?page=2","catalog.html?page=10","catalog.html?page=14"):
            code,body,_=get(route)
            if code!=200 or not all(p.encode() in body for p in new if p!="catalog.html") or CSS[1].encode() not in body:
                raise RuntimeError("Cache-refresh live check failed: "+route)
        if any(remote.read(p)!=new[p] for p in new): raise RuntimeError("Final readback mismatch")
        if public_health(get)!=product_id: print("PDG_CATALOG_FIRST_PRODUCT_CHANGED_DURING_READONLY_CHECK",flush=True)
        print("PDG_CATALOG_IMMUTABLE_CACHE_REFRESH_COMPLETE", len(changed),flush=True)
    except Exception:
        for p in reversed(published):
            if remote.read(p)!=new[p]: raise RuntimeError("Concurrent edit prevents automatic restoration "+p)
            if old[p] is None: remote.delete(p)
            else:
                tmp=p+suffix+".restore";staged.append(tmp);remote.stage(tmp,old[p]);remote.replace(tmp,p)
            if remote.read(p)!=old[p]: raise RuntimeError("Rollback failed "+p)
        print("PDG_CACHE_ROLLBACK_COMPLETE",flush=True)
        raise
    finally:
        for tmp in staged:
            if remote.read(tmp) is not None: remote.delete(tmp)

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--operation",choices=["preflight","apply","cache-refresh"],required=True)
    args = parser.parse_args()
    changes = set(subprocess.check_output(["git","diff","--name-only",BASE,TARGET],text=True).splitlines())
    if changes != set(CSS+PAGES+REVIEWED_CI_ONLY):
        raise RuntimeError("Exact reviewed design diff changed")
    with ftplib.FTP_TLS(context=ssl.create_default_context(),timeout=60) as ftp:
        ftp.connect(os.environ["FTP_HOST"],21)
        ftp.login(os.environ["FTP_USER"],os.environ["FTP_PASSWORD"])
        ftp.prot_p()
        ftp.cwd("/")
        if args.operation=="cache-refresh":
            cache_refresh(FTP(ftp),http_get,git_source,Path("production-backup/design"))
        else:
            release(FTP(ftp),http_get,git_source,args.operation,Path("production-backup/design"))

if __name__ == "__main__":
    main()
