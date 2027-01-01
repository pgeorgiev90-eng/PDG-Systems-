"""Publish only the shared customer-chat assets and page references; no API changes."""
import ftplib
import io
import json
import os
import re
import ssl
from pathlib import Path
from urllib.error import HTTPError
from urllib.request import Request, urlopen

BASE = 'https://pdgsystems.bg/'
PAGES = tuple(json.loads(Path('scripts/pdg_ai_pages.json').read_text()))
PROTECTED = {'electrical-cad.php', 'roof-cad.php', 'my-projects.php'}
UI_FILES = {
    'assets/pdg-ai-launcher.webp': 'assets/pdg-ai-launcher.webp',
    'ai-chat.html': 'ai-chat/index.html',
    'pdg-ai-widget.css': 'pdg-ai-widget.css',
    'pdg-ai-widget.js': 'pdg-ai-widget.js',
}
WIDGET = (b'<!-- pdg-ai-chat-widget:start -->\n'
          b'<link rel="stylesheet" href="/pdg-ai-widget.css?v=global-20270101">\n'
          b'<script src="/pdg-ai-widget.js?v=global-20270101" defer></script>\n'
          b'<!-- pdg-ai-chat-widget:end -->')
WIDGET_PATTERN = rb'<!-- pdg-ai-chat-widget:start -->[\s\S]*?<!-- pdg-ai-chat-widget:end -->'
ANCHOR_PATTERN = rb'<a\b[^>]*\bid=["\']pdg-ai-chat-link["\'][^>]*>[\s\S]*?</a>'

def render(page, original):
    widget = WIDGET.replace(b'\n', b'\r\n') if b'\r\n' in original else WIDGET
    found = re.findall(WIDGET_PATTERN, original)
    if len(found)>1:
        raise RuntimeError('Duplicate chat widget in '+page)
    if found:
        return re.sub(WIDGET_PATTERN, lambda _:widget, original)
    old = re.findall(ANCHOR_PATTERN, original, re.I)
    if len(old)>1:
        raise RuntimeError('Duplicate legacy chat link in '+page)
    if old:
        original = re.sub(ANCHOR_PATTERN, b'', original, flags=re.I)
    # Some legacy service landing pages omit an explicit </body>, but have </html>.
    closing = list(re.finditer(rb'</body\s*>', original, re.I))
    if not closing:
        closing = list(re.finditer(rb'</html\s*>', original, re.I))
    if len(closing)!=1:
        raise RuntimeError('Unexpected document closing tag in '+page)
    index=closing[0].start()
    return original[:index]+widget+b'\n'+original[index:]

def public(path, sha):
    separator='&' if '?' in path else '?'
    req=Request(BASE+path+separator+'chat_link='+sha,headers={'Cache-Control':'no-cache','User-Agent':'PDG-UI-Release-Check'})
    with urlopen(req, timeout=25) as response:
        return response.read()

def read(ftp, path):
    buffer = io.BytesIO()
    ftp.retrbinary('RETR '+path, buffer.write)
    return buffer.getvalue()

def read_optional(ftp, path):
    try:
        return read(ftp,path)
    except ftplib.error_perm as exc:
        if not str(exc).startswith('550'):
            raise
        return None

def upload(ftp, path, content, suffix):
    stage=path+suffix
    ftp.storbinary('STOR '+stage, io.BytesIO(content))
    if read(ftp,stage)!=content:
        raise RuntimeError('Upload verification failed: '+path)
    ftp.rename(stage,path)

def verify_marker(page, html):
    widgets=re.findall(WIDGET_PATTERN,html)
    if len(widgets)!=1 or b'/pdg-ai-widget.js?v=global-20270101' not in widgets[0]:
        raise RuntimeError('Missing or duplicate shared launcher on '+page)

def main():
    sha=os.environ['GITHUB_SHA']
    suffix='.pdg-ai-'+sha[:12]
    for page in PAGES:
        source=Path(page).read_bytes()
        verify_marker(page,source)
        if render(page,source)!=source:
            raise RuntimeError('Source marker is not idempotent: '+page)
    with ftplib.FTP_TLS(context=ssl.create_default_context(), timeout=45) as ftp:
        ftp.connect('185.80.2.82',21)
        ftp.host='host-185-80-2-82.superhosting.bg'
        ftp.login(os.environ['FTP_USER'],os.environ['FTP_PASSWORD'])
        ftp.prot_p()
        ftp.cwd('/')
        old={path:read_optional(ftp,path) for path in UI_FILES}
        patched={path:Path(source).read_bytes() for path,source in UI_FILES.items()}
        missing=[]
        for page in PAGES:
            current=read_optional(ftp,page)
            if current is None:
                missing.append(page)
                continue
            old[page]=current
            patched[page]=render(page,current)
            verify_marker(page,patched[page])
        replaced=[]
        try:
            for path,content in patched.items():
                if content!=old[path]:
                    upload(ftp,path,content,suffix)
                    replaced.append(path)
            for path in UI_FILES:
                if public(path,sha)!=patched[path]:
                    raise RuntimeError('Public chat asset verification failed: '+path)
            count=0
            ftp_only=[]
            unavailable=[]
            for page in PAGES:
                if page in PROTECTED:
                    if page in missing:
                        raise RuntimeError('Protected customer template absent: '+page)
                    verify_marker(page,read(ftp,page))
                    ftp_only.append(page)
                    continue
                route=page
                if page=='index.html': route=''
                if page=='product.html': route='product.html?id=1'
                if page.endswith('/index.html'): route=page[:-len('index.html')]
                try:
                    html=public(route,sha)
                    verify_marker(page,html)
                    count+=1
                except HTTPError as exc:
                    if exc.code not in (401,403,404,410): raise
                    if page not in missing:
                        verify_marker(page,read(ftp,page))
                        ftp_only.append(page)
                    else:
                        unavailable.append(page)
            print('PDG_AI_GLOBAL_VERIFIED: '+str(count)+' public routes, '+str(len(ftp_only))+' templates verified over FTPS, '+str(len(unavailable))+' unavailable legacy routes')
            for page in ftp_only: print('FTP_TEMPLATE_VERIFIED '+page)
            for page in unavailable: print('NOT_PUBLIC '+page)
        except Exception:
            for path in reversed(replaced):
                if old[path] is None: ftp.delete(path)
                else: upload(ftp,path,old[path],suffix)
            raise

if __name__=='__main__':
    main()
