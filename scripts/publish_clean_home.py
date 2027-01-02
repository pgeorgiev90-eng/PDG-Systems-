"""Homepage-only follow-up: remove manual animation controls without altering other HTML."""
import os,re,ssl,ftplib,time
from pathlib import Path
import publish_home_energy as p
BASE='c3a05d5513cd003ed9586cf3d2100299df21f50f'

def expected_html(original):
    figure=re.search(rb'<figure[^>]*pdg-energy-figure[\s\S]*?</figure>',original).group()
    img=re.search(rb'<img\b[^>]+>',figure).group()
    motion=re.search(rb'data-motion-src="([^"]+)"',img).group(1)
    img=re.sub(rb' data-(?:motion|still)-src="[^"]+"',b'',img)
    new=figure[:figure.index(b'<img')]+b'<picture><source media="(prefers-reduced-motion: no-preference)" srcset="'+motion+b'">'+img+b'</picture></figure>'
    script=b'<script defer src="/pdg-energy-motion.js"></script>'
    assert original.count(figure)==1 and original.count(script)==1
    return original.replace(figure,new).replace(script,b'')

def verify_home(get):
    required=(b'<picture><source media="(prefers-reduced-motion: no-preference)"',b'/assets/pdg-energy-flow.svg',b'/assets/pdg-energy-flow-still.svg',b'id="site-navigation"',b'id="contact"')
    forbidden=(b'class="pdg-energy-motion"',b'/pdg-energy-motion.js',b'pdg-energy-mobile-caption')
    for path in ('','index.html'):
        for attempt in range(4):
            code,body,_=get(path)
            if code==200 and all(m in body for m in required) and not any(m in body for m in forbidden): break
            if attempt<3: time.sleep(2)
        else: raise RuntimeError('Clean homepage not verified: '+(path or '/'))
        print('PDG_CLEAN_HOME_LIVE',path or '/',flush=True)

def validate():
    assert p.git_source('HEAD','index.html')==expected_html(p.git_source(BASE,'index.html')), 'Unexpected homepage edit'
    for asset in p.ASSETS:
        assert p.git_source('HEAD',asset)==p.git_source(BASE,asset),asset
    print('PDG_EXACT_HOMEPAGE_ONLY_CONTRACT_PASS',flush=True)

if __name__=='__main__':
    validate()
    p.BASE=BASE;p.TARGET=os.environ['GITHUB_SHA'];p.verify_home=verify_home
    with ftplib.FTP_TLS(context=ssl.create_default_context(),timeout=60) as ftp:
        ftp.connect(os.environ['FTP_HOST'],21);ftp.login(os.environ['FTP_USER'],os.environ['FTP_PASSWORD']);ftp.prot_p();ftp.cwd('/')
        p.release(p.FTP(ftp),p.http_get,p.git_source,Path('production-backup/energy-home-clean'))
