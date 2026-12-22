"""Publish only the reviewed catalog renderer, retaining and restoring its predecessor."""
import ftplib, io, os, ssl, urllib.request
from pathlib import Path
paths=('social-page.php','catalog-card.js','favicon.ico')
backup=Path('production-backup'); backup.mkdir(exist_ok=True)
def verify():
    with urllib.request.urlopen('https://pdgsystems.bg/catalog.html?category=%D0%98%D0%BD%D0%B2%D0%B5%D1%80%D1%82%D0%BE%D1%80%D0%B8&release='+os.environ['GITHUB_SHA'],timeout=45) as r:
        html=r.read().decode()
    assert 'Каталожен указател' not in html
    import re
    assert re.search(r'href="product\.html\?id=\d+&amp;slug=',html), 'No canonical product links in raw HTML'
    with urllib.request.urlopen('https://pdgsystems.bg/favicon.ico?release='+os.environ['GITHUB_SHA'],timeout=30) as icon:
        assert icon.status==200 and len(icon.read())>100
    assert 'id="catalog-sections"' in html
    assert '<link rel="canonical"' in html
    with urllib.request.urlopen('https://pdgsystems.bg/product.html?id=1',timeout=45) as r:
        html=r.read().decode()
        canonical = r.url
        assert '&slug=' in canonical, canonical
    assert 'Ръководство за употреба' in html or 'Изтегли ръководство' in html
    assert 'data-server-rendered="true"' in html
    from html import escape
    assert '<link rel="canonical" href="' + escape(canonical) + '">' in html
    print('PASS: current product renderer, live catalog navigation and existing product rendering')
with ftplib.FTP_TLS(context=ssl.create_default_context(),timeout=60) as ftp:
    ftp.connect(os.environ['FTP_HOST'],21)
    ftp.login(os.environ['FTP_USER'],os.environ['FTP_PASSWORD']);ftp.prot_p();ftp.cwd('/')
    originals={}; staged={}; replaced=[]
    try:
        for path in paths:
            old=io.BytesIO()
            try: ftp.retrbinary('RETR '+path,old.write); originals[path]=old.getvalue()
            except ftplib.error_perm as e:
                if path!='favicon.ico' or not str(e).startswith('550'): raise
                originals[path]=None
            if originals[path] is not None: (backup/path).write_bytes(originals[path])
            body=Path(path).read_bytes(); temp=path+'.catalog-'+os.environ['GITHUB_SHA'][:12]
            ftp.storbinary('STOR '+temp,io.BytesIO(body))
            check=io.BytesIO();ftp.retrbinary('RETR '+temp,check.write);assert check.getvalue()==body
            staged[path]=temp
        for path in paths:
            ftp.rename(staged[path],path);replaced.append(path)
        verify()
    except Exception:
        for path in reversed(replaced):
            if originals[path] is None: ftp.delete(path)
            else:
                ftp.storbinary('STOR '+staged[path],io.BytesIO(originals[path]));ftp.rename(staged[path],path)
        raise
