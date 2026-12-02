import ftplib,io,os,ssl,urllib.request,json,urllib.error
from pathlib import Path
files=['pdg-ops/page.css','pdg-ops/index.html','contact-enquiries.js','index.html']
backup=Path('production-backup');backup.mkdir(exist_ok=True)
old={};published=[]
with ftplib.FTP_TLS(context=ssl.create_default_context(),timeout=60) as ftp:
    ftp.connect(os.environ['FTP_HOST'],21);ftp.login(os.environ['FTP_USER'],os.environ['FTP_PASSWORD']);ftp.prot_p();ftp.cwd('/')
    try:
        ftp.cwd('/pdg-ops')
    except ftplib.error_perm as error:
        if not str(error).startswith('550'):
            raise
        ftp.mkd('/pdg-ops')
    finally:
        ftp.cwd('/')
    for name in files:
        data=io.BytesIO()
        try:ftp.retrbinary('RETR '+name,data.write);old[name]=data.getvalue()
        except ftplib.error_perm as e:
            if not str(e).startswith('550'):raise
            old[name]=None
        path=backup/name;path.parent.mkdir(parents=True,exist_ok=True)
        path.write_bytes(old[name] or b'')
    try:
        for name in files:
            body=Path(name).read_bytes();temp=name+'.about-upload'
            ftp.storbinary('STOR '+temp,io.BytesIO(body));check=io.BytesIO();ftp.retrbinary('RETR '+temp,check.write);assert check.getvalue()==body
            ftp.rename(temp,name);published.append(name)
        base='https://pdgsystems.bg/'
        with urllib.request.urlopen(base+'contact-enquiries.js?release='+os.environ['GITHUB_SHA'],timeout=45) as r:assert r.read()==Path('contact-enquiries.js').read_bytes()
        with urllib.request.urlopen(base+'?release='+os.environ['GITHUB_SHA'],timeout=45) as r:
            html=r.read().decode()
            for text in ['Фотоволтаични системи и техническо обслужване в цяла България','Диагностика, ремонт и разширяване на съществуващи системи','София, Пловдив, Варна, Бургас','data-about-enquiry="solar"','data-about-enquiry="diagnostics"','contact-enquiries.js?v=20261201-ops','<a href="/pdg-ems/">PDG EMS</a><a href="/pdg-ops/">PDG OPS</a>']:
                assert text in html,text
        for route, name in [('pdg-ops/', 'pdg-ops/index.html'), ('pdg-ops/page.css', 'pdg-ops/page.css')]:
            with urllib.request.urlopen(base+route+'?release='+os.environ['GITHUB_SHA'],timeout=45) as response:
                body = response.read()
                assert body == Path(name).read_bytes(), route
                if route == 'pdg-ops/':
                    page = body.decode('utf-8')
                    assert all(marker in page for marker in (
                        'От самостоятелен изпълнител до фирма с няколко екипа',
                        'Цени на PDG OPS', '13 €', '20 €',
                        'Един безплатен тестов месец', 'режим само за преглед',
                        'Шаблони за работни поръчки', 'Чеклисти в задачите', 'Периодичен сервиз',
                        'Протокол за клиента', 'Възлагане между фирми', 'Обща история на партньорската задача',
                    )), route
        print('PASS: homepage, PDG OPS and enquiry form assets published')
    except Exception:
        for name in reversed(published):
            if old[name] is None:ftp.delete(name)
            else:ftp.storbinary('STOR '+name,io.BytesIO(old[name]))
        raise
