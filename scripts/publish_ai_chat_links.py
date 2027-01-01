import ftplib
import io
import os
import re
import ssl
from pathlib import Path
from urllib.request import urlopen

base = 'https://pdgsystems.bg/'
pages = ('index.html', 'shop.html')
ui_files = {
    'assets/pdg-ai-launcher.webp': 'assets/pdg-ai-launcher.webp',
    'ai-chat.html': 'ai-chat/index.html',
}
suffix = '.pdg-ai-' + os.environ['GITHUB_SHA'][:12]
anchor_pattern = rb'<a id="pdg-ai-chat-link" href="/ai-chat\.html"[^>]*>[^<]+</a>'

widget_pattern = rb'<!-- pdg-ai-chat-widget:start -->[\s\S]*?<!-- pdg-ai-chat-widget:end -->'

def public(path):
    with urlopen(base+path+'?chat_link='+os.environ['GITHUB_SHA'], timeout=20) as r:
        return r.read()

def read(ftp, path):
    buffer = io.BytesIO()
    ftp.retrbinary('RETR '+path, buffer.write)
    return buffer.getvalue()

def read_optional(ftp, path):
    try:
        return read(ftp, path)
    except ftplib.error_perm as exc:
        if not str(exc).startswith('550'):
            raise
        return None

def upload(ftp, path, content):
    stage = path+suffix
    ftp.storbinary('STOR '+stage, io.BytesIO(content))
    if read(ftp, stage)!=content:
        raise RuntimeError('Upload verification failed: '+path)
    ftp.rename(stage,path)

def render(page, original):
    source = Path(page).read_bytes()
    widgets = re.findall(widget_pattern, source)
    if len(widgets)!=1:
        raise RuntimeError('Missing or duplicate chat widget in '+page)
    widget, = widgets
    for pattern in (widget_pattern, anchor_pattern):
        existing = re.findall(pattern, original)
        if existing:
            if len(existing)!=1:
                raise RuntimeError('Duplicate live chat markup in '+page)
            return re.sub(pattern, lambda _:widget, original)
    closing = list(re.finditer(rb'</body\s*>', original, re.I))
    if len(closing)!=1:
        raise RuntimeError('Unexpected live document body in '+page)
    index = closing[0].start()
    return original[:index]+widget+b'\n'+original[index:]

with ftplib.FTP_TLS(context=ssl.create_default_context(),timeout=45) as ftp:
    ftp.connect('185.80.2.82',21)
    ftp.host = 'host-185-80-2-82.superhosting.bg'
    ftp.login(os.environ['FTP_USER'],os.environ['FTP_PASSWORD'])
    ftp.prot_p()
    ftp.cwd('/')
    old = {page:read(ftp,page) for page in pages}
    old.update({path:read_optional(ftp,path) for path in ui_files})
    patched = {path:Path(source).read_bytes() for path,source in ui_files.items()}
    patched.update({page:render(page,old[page]) for page in pages})
    replaced = []
    try:
        # Publish the icon and the chat document before exposing the new launcher.
        for path,content in patched.items():
            if content!=old[path]:
                upload(ftp,path,content)
                replaced.append(path)
        for path in ui_files:
            if public(path)!=patched[path]:
                raise RuntimeError('Public chat UI verification failed: '+path)
        for route in ('','shop.html'):
            html = public(route)
            widgets = re.findall(widget_pattern, html)
            if len(widgets)!=1 or b'pdg-ai-launcher.webp' not in widgets[0] or b'pdg-unified-chat' not in widgets[0]:
                raise RuntimeError('Unified chat widget not visible on '+(route or '/'))
        print('PDG_AI_UI_VERIFIED: icon, chat document, single launcher on both production pages')
    except Exception:
        for path in reversed(replaced):
            if old[path] is None:
                ftp.delete(path)
            else:
                upload(ftp,path,old[path])
        raise
