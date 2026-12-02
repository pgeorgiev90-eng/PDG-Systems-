"""Publish the homepage, service pages and project galleries over FTPS and retain existing sitemap URLs."""

from ftplib import FTP_TLS, error_perm
from io import BytesIO
from pathlib import Path
import os
import ssl
from urllib.request import urlopen
import xml.etree.ElementTree as ET

BASE = "https://pdgsystems.bg/"
GALLERY = "zavarsheni-obekti.html"
SERVICE_PAGES = ("photovoltaic-systems.html", "electrical-panels.html")
PANEL_GALLERY = "panel-projects.html"
SITEMAP = "sitemap.xml"
ASSET_DIR = Path("assets/projects")
BACKUP = Path("production-backup")
RELEASE = os.environ["GITHUB_SHA"]
SUFFIX = f".{RELEASE[:12]}.upload"
SITEMAP_NS = "http://www.sitemaps.org/schemas/sitemap/0.9"
ET.register_namespace("", SITEMAP_NS)


def read_remote(ftp, path):
    output = BytesIO()
    ftp.retrbinary(f"RETR {path}", output.write)
    return output.getvalue()


def stage_remote(ftp, path, body):
    temporary = path + SUFFIX
    ftp.storbinary(f"STOR {temporary}", BytesIO(body))
    if read_remote(ftp, temporary) != body:
        raise ValueError(f"FTPS verification failed for {path}")


def add_gallery_to_sitemap(body):
    tree = ET.fromstring(body)
    if tree.tag != f"{{{SITEMAP_NS}}}urlset":
        raise ValueError("Expected the production sitemap to contain a URL set")
    if any(loc.text == BASE + GALLERY for loc in tree.findall("{*}url/{*}loc")):
        return body
    entry = ET.SubElement(tree, f"{{{SITEMAP_NS}}}url")
    ET.SubElement(entry, f"{{{SITEMAP_NS}}}loc").text = BASE + GALLERY
    ET.indent(tree, space="  ")
    return ET.tostring(tree, encoding="utf-8", xml_declaration=True)


def publish(ftp):
    paths = sorted(str(path) for path in ASSET_DIR.glob("*.webp"))
    paths += ["completed-projects.css", GALLERY, PANEL_GALLERY, *SERVICE_PAGES, "index.html"]
    original = {}
    for path in [*paths, SITEMAP]:
        try:
            original[path] = read_remote(ftp, path)
        except error_perm as error:
            if path in ("index.html", *SERVICE_PAGES, SITEMAP) or not str(error).startswith("550"):
                raise
            original[path] = None
        if original[path] is not None:
            backup_path = BACKUP / path
            backup_path.parent.mkdir(parents=True, exist_ok=True)
            backup_path.write_bytes(original[path])

    bodies = {path: Path(path).read_bytes() for path in paths}
    bodies[SITEMAP] = add_gallery_to_sitemap(original[SITEMAP])
    changed = [path for path, body in bodies.items() if original[path] != body]
    published = []
    try:
        for path in changed:
            stage_remote(ftp, path, bodies[path])
        for path in changed:
            ftp.rename(path + SUFFIX, path)
            published.append(path)
        for path, body in bodies.items():
            public_path = "" if path == "index.html" else path
            with urlopen(f"{BASE}{public_path}?release={RELEASE}", timeout=40) as response:
                if response.status != 200 or response.read() != body:
                    raise ValueError(f"HTTPS verification failed for {path}")
            print(f"Verified {path} on pdgsystems.bg", flush=True)
    except Exception:
        for path in reversed(published):
            if original[path] is None:
                ftp.delete(path)
            else:
                stage_remote(ftp, path, original[path])
                ftp.rename(path + SUFFIX, path)
        raise


with FTP_TLS(context=ssl.create_default_context(), timeout=45) as ftp:
    ftp.connect(os.environ["FTP_HOST"], 21)
    ftp.login(os.environ["FTP_USER"], os.environ["FTP_PASSWORD"])
    ftp.prot_p()
    ftp.cwd("/")
    try:
        ftp.mkd(str(ASSET_DIR))
    except error_perm:
        ftp.cwd(str(ASSET_DIR))
        ftp.cwd("/")
    publish(ftp)
