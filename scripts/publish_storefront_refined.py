"""Scoped presentation release: exact live preflight, asset-first, verified rollback."""
from pathlib import Path
import ftplib, json, os, ssl, time
from publish_design_scoped import FTP, digest, git_source, normalized, public_health
from publish_home_energy import http_get, health
BASE='6f3c6a047ff52c22c597464657b219a4fd87f666'
PAGES=('catalog.html','product.html','shop.html')
CSS='pdg-store-refined-v2.css'
PATHS=(CSS,)+PAGES
def release(remote,get,backup):
    old={p:remote.read(p) for p in PATHS}
    new={p:git_source('HEAD',p) for p in PATHS}
    backup.mkdir(parents=True,exist_ok=True)
    for p,b in old.items():
        if b is not None:(backup/p).write_bytes(b)
    (backup/'manifest.json').write_text(json.dumps({p:{'live':digest(old[p]),'target':digest(new[p])} for p in PATHS},indent=2))
    for p in PAGES:
        if normalized(old[p]) not in (normalized(git_source(BASE,p)),normalized(new[p])):raise RuntimeError('Unreviewed production drift: '+p)
    if old[CSS] not in (None,new[CSS]):raise RuntimeError('New asset collision')
    baseline=health(get);pid=public_health(get)
    changes=[p for p in PATHS if old[p]!=new[p]]
    staged=[];published=[];suffix='.pdg-store-refined-'+os.environ['GITHUB_SHA'][:12]
    def verify(path,marker,exact=None):
        for i in range(5):
            status,body,mime=get(path)
            if status==200 and marker in body and (exact is None or body==exact):return
            time.sleep(2)
        raise RuntimeError('Public verification failed: '+path)
    try:
        for p in changes:
            tmp=p+suffix
            if remote.read(tmp) is not None:raise RuntimeError('Stage collision '+p)
            staged.append(tmp);remote.stage(tmp,new[p])
        if any(remote.read(p)!=old[p] for p in PATHS):raise RuntimeError('Concurrent release')
        for p in changes:
            remote.replace(p+suffix,p);published.append(p)
            if p==CSS:verify(CSS,b'PDG approved storefront',new[CSS])
        for p in PATHS:
            if remote.read(p)!=new[p]:raise RuntimeError('FTPS readback '+p)
        for p in PAGES:
            route='product.html?id='+str(pid) if p=='product.html' else p
            verify(route,b'/pdg-store-refined-v2.css')
        for route in ('catalog.html?page=2','catalog.html?page=10','catalog.html?page=14'):
            verify(route,b'/pdg-store-refined-v2.css')
        verify('shop.html',b'pdg-shop-layout')
        verify('catalog.html',b'pdg-catalog-body')
        assert health(get)==baseline,'read-only route status changed'
        print('PDG_STOREFRONT_LIVE_PASS',os.environ['GITHUB_SHA'],len(changes),flush=True)
    except Exception:
        for p in reversed(published):
            if remote.read(p)!=new[p]:raise RuntimeError('Concurrent write prevents rollback: '+p)
            if old[p] is None:remote.delete(p)
            else:
                tmp=p+suffix+'.restore';staged.append(tmp);remote.stage(tmp,old[p]);remote.replace(tmp,p)
            assert remote.read(p)==old[p]
        print('PDG_STOREFRONT_ROLLBACK_PASS',flush=True)
        raise
    finally:
        for p in staged:
            if remote.read(p) is not None:remote.delete(p)
if __name__=='__main__':
    with ftplib.FTP_TLS(context=ssl.create_default_context(),timeout=60) as ftp:
        ftp.connect(os.environ['FTP_HOST'],21);ftp.login(os.environ['FTP_USER'],os.environ['FTP_PASSWORD']);ftp.prot_p();ftp.cwd('/')
        release(FTP(ftp),http_get,Path('production-backup/storefront-refined'))
