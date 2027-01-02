"""Apply exactly the approved home visuals; preserve all other production files."""
import ftplib
import json
import os
from pathlib import Path
import ssl
import subprocess
import time
from urllib.error import HTTPError
from urllib.parse import urlparse
from urllib.request import Request, urlopen
from publish_design_scoped import FTP, digest, git_source, normalized, public_health

BASE='99efe6d5ff32b605a4223cfc4c22fc78da8dc14e'
TARGET='373629b7c25ea8d3bebbe1a36292a3019dc0b2a6'
ASSETS=('pdg-reference-v2.css','pdg-energy-motion.js','assets/pdg-energy-flow.svg','assets/pdg-energy-flow-still.svg','assets/pdg-thumb-solar-cad.svg','assets/pdg-thumb-electric-cad.svg','assets/pdg-thumb-shop.svg')
PATHS=ASSETS+('index.html',)
MIMES={'css':'text/css','js':'javascript','svg':'image/svg+xml'}
ROUTES=('shop.html','catalog.html','catalog.html?page=2','catalog.html?page=10','catalog.html?page=14','cart.html','auth.html','solar-cad.html','electric-cad.html','admin-dashboard.html','admin-orders.html','api/admin-overview.php')

def http_get(path):
    url='https://pdgsystems.bg/'+path+('&' if '?' in path else '?')+'energy_release='+str(time.time_ns())
    try:
        with urlopen(Request(url,headers={'Cache-Control':'no-cache','User-Agent':'PDG-Energy-Release/1'}),timeout=45) as r:
            if urlparse(r.geturl()).hostname not in ('pdgsystems.bg','www.pdgsystems.bg'): raise RuntimeError('External redirect: '+path)
            data=r.read(30_000_001)
            if len(data)>30_000_000: raise RuntimeError('Response too large: '+path)
            return r.status,data,r.headers.get('Content-Type','')
    except HTTPError as e: return e.code,b'',e.headers.get('Content-Type','')

def health(get):
    public_health(get)
    results={}
    for path in ROUTES:
        code,body,_=get(path)
        if code!=200 and not ('admin-' in path and code in (401,403)): raise RuntimeError(f'Read-only health {path}: {code}')
        results[path]=code
        print('PDG_ENERGY_READONLY_ROUTE',path,code,flush=True)
    if results['api/admin-overview.php'] not in (401,403): raise RuntimeError('Anonymous admin API not restricted')
    return results

def verify_asset(get,path,expected):
    for attempt in range(4):
        code,body,mime=get(path)
        if code==200 and body==expected and MIMES[path.rsplit('.',1)[1]] in mime.lower():
            print('PDG_ENERGY_ASSET_VERIFIED',path,digest(body),flush=True); return
        if attempt<3: time.sleep(2)
    raise RuntimeError(f'Asset HTTP verification failed {path} (HTTP {code}, {mime}, SHA {digest(body)})')

def verify_home(get):
    markers=[b'/pdg-reference-v2.css',b'/pdg-energy-motion.js',b'/assets/pdg-energy-flow.svg',b'/assets/pdg-energy-flow-still.svg',b'id="site-navigation"',b'id="contact"']
    for path in ('','index.html'):
        for attempt in range(4):
            code,body,_=get(path)
            if code==200 and all(m in body for m in markers): break
            if attempt<3: time.sleep(2)
        else: raise RuntimeError('Public homepage not verified: '+(path or '/'))
        print('PDG_ENERGY_HOME_VERIFIED',path or '/',flush=True)

def release(remote,get,source,backup):
    new={p:source(TARGET,p) for p in PATHS}
    baseline=source(BASE,'index.html')
    if any(source('HEAD',p)!=new[p] for p in PATHS): raise RuntimeError('HEAD is not the approved preview bytes')
    old={p:remote.read(p) for p in PATHS}
    backup.mkdir(parents=True,exist_ok=True)
    for p,b in old.items():
        if b is not None:
            d=backup/p; d.parent.mkdir(parents=True,exist_ok=True); d.write_bytes(b)
    (backup/'manifest.json').write_text(json.dumps({p:{'live':digest(old[p]),'approved':digest(new[p]),'base':digest(baseline) if p=='index.html' else None} for p in PATHS},indent=2))
    print('PDG_ENERGY_BACKUP_COMPLETE',flush=True)
    if normalized(old['index.html']) not in (normalized(baseline),normalized(new['index.html'])) or any(old[p] is not None and old[p]!=new[p] for p in ASSETS):
        raise RuntimeError('Unreviewed production drift; no writes')
    before=health(get)
    changes=[p for p in PATHS if old[p]!=new[p]]
    suffix='.pdg-energy-'+TARGET[:12]
    staged=[];published=[]
    try:
        for p in changes:
            tmp=p+suffix
            if remote.read(tmp) is not None: raise RuntimeError('Existing staging name: '+p)
            staged.append(tmp); remote.stage(tmp,new[p])
        if any(remote.read(p)!=old[p] for p in PATHS): raise RuntimeError('Concurrent production change; abort')
        for p in ASSETS:
            if p in changes:
                remote.replace(p+suffix,p);published.append(p)
            verify_asset(get,p,new[p])
        print('PDG_ENERGY_ASSET_FIRST_PASS',flush=True)
        if 'index.html' in changes:
            if remote.read('index.html')!=old['index.html']: raise RuntimeError('Concurrent homepage change')
            remote.replace('index.html'+suffix,'index.html');published.append('index.html')
        if any(remote.read(p)!=new[p] for p in PATHS): raise RuntimeError('Final FTPS readback mismatch')
        verify_home(get)
        if health(get)!=before: raise RuntimeError('Read-only route status regression')
        print('PDG_ENERGY_PRODUCTION_COMPLETE',TARGET,len(changes),flush=True)
    except Exception:
        errors=[]
        for p in reversed(published):
            try:
                if remote.read(p)!=new[p]: raise RuntimeError('Concurrent change; do not overwrite')
                if old[p] is None: remote.delete(p)
                else:
                    tmp=p+suffix+'.restore'
                    if remote.read(tmp) is not None: raise RuntimeError('Existing rollback name')
                    staged.append(tmp);remote.stage(tmp,old[p]);remote.replace(tmp,p)
                if remote.read(p)!=old[p]: raise RuntimeError('Rollback readback mismatch')
            except Exception as e: errors.append(p+': '+str(e))
        print('PDG_ENERGY_ROLLBACK_INCOMPLETE' if errors else 'PDG_ENERGY_ROLLBACK_COMPLETE',errors,flush=True)
        raise
    finally:
        for tmp in staged:
            try:
                if remote.read(tmp) is not None: remote.delete(tmp)
            except Exception: print('PDG_ENERGY_STAGING_CLEANUP_WARNING',tmp,flush=True)

def main():
    with ftplib.FTP_TLS(context=ssl.create_default_context(),timeout=60) as ftp:
        ftp.connect(os.environ['FTP_HOST'],21)
        ftp.login(os.environ['FTP_USER'],os.environ['FTP_PASSWORD']);ftp.prot_p();ftp.cwd('/')
        release(FTP(ftp),http_get,git_source,Path('production-backup/energy-home'))

if __name__=='__main__': main()
