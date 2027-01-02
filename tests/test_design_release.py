import importlib.util
from pathlib import Path
import tempfile
import unittest

spec=importlib.util.spec_from_file_location('release',Path(__file__).resolve().parents[1]/'scripts/publish_design_scoped.py')
m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)

class Remote:
    def __init__(self,records):
        self.records=records.copy(); self.events=[]
    def read(self,path): return self.records.get(path)
    def stage(self,path,body): self.events.append(('stage',path)); self.records[path]=body
    def replace(self,stage,path): self.events.append(('publish',path)); self.records[path]=self.records.pop(stage)
    def delete(self,path): self.events.append(('delete',path)); self.records.pop(path)

class ReleaseTests(unittest.TestCase):
    def setUp(self):
        self.original=(m.CSS,m.PAGES,m.IMAGES,m.AUDIT_ASSETS)
        value=b'css-content'; import hashlib
        self.css='pdg-design-admin-'+hashlib.sha256(value).hexdigest()[:12]+'.css'
        m.CSS=(self.css,self.css.replace('-admin-','-public-'))
        m.PAGES=('index.html','admin-dashboard.html')
        m.IMAGES=('asset.webp',)
        m.AUDIT_ASSETS=('site-navigation.css','site-navigation.js','cad-demo.js','cad-demo.html','catalog-filters.css','catalog-app.js')
        self.old={p:b'<html>old</html>' for p in m.PAGES}
        self.old['asset.webp']=b'img'
        self.old.update({p:b'current-audit' for p in m.AUDIT_ASSETS})
        self.new={**{p:(b'<link href="/'+m.CSS[1].encode()+b'">') for p in m.PAGES},**{p:value for p in m.CSS},'asset.webp':b'img',**{p:b'current-audit' for p in m.AUDIT_ASSETS}}
        self.old_health,self.old_verify,self.old_deps=m.public_health,m.verify_pages,m.verify_audit_dependencies
        m.public_health=lambda get:7
        m.verify_pages=lambda *a:None
        m.verify_audit_dependencies=lambda *a:None
        self.remote=Remote(self.old)
        self.temp=tempfile.TemporaryDirectory()
    def tearDown(self):
        m.CSS,m.PAGES,m.IMAGES,m.AUDIT_ASSETS=self.original
        m.public_health,m.verify_pages,m.verify_audit_dependencies=self.old_health,self.old_verify,self.old_deps
        self.temp.cleanup()
    def source(self,ref,path):
        return self.new[path] if ref==m.TARGET else self.old[path]
    def get(self,path):
        body=self.remote.read(path or 'index.html')
        return (200 if body is not None else 401,b'' if body is None else body,'text/css' if path.endswith('.css') else 'text/html')
    def run_release(self,op): m.release(self.remote,self.get,self.source,op,Path(self.temp.name))
    def test_preflight_has_zero_remote_writes(self):
        self.run_release('preflight'); self.assertEqual(self.remote.events,[])
    def test_exact_assets_before_any_html(self):
        self.run_release('apply')
        published=[p for action,p in self.remote.events if action=='publish']
        self.assertEqual(published,list(m.CSS)+list(m.PAGES))
        for p in self.new: self.assertEqual(self.remote.read(p),self.new[p])
    def test_any_unreviewed_drift_blocks_all_writes(self):
        self.remote.records['index.html']=b'unreviewed'
        with self.assertRaises(RuntimeError): self.run_release('apply')
        self.assertEqual(self.remote.events,[])
    def test_reviewed_exact_drift_only(self):
        old=m.REVIEWED_LIVE_SHA256.copy()
        try:
            self.remote.records['index.html']=b'reviewed old HTML'
            m.REVIEWED_LIVE_SHA256['index.html']=m.digest(b'reviewed old HTML')
            self.run_release('preflight')
            self.assertEqual(self.remote.events,[])
            self.remote.records['index.html']=b'reviewed old HTML changed'
            with self.assertRaises(RuntimeError): self.run_release('preflight')
            self.assertEqual(self.remote.events,[])
        finally:
            m.REVIEWED_LIVE_SHA256=old
    def test_old_audit_assets_first_and_rollback(self):
        old=m.REVIEWED_OLD_AUDIT_SHA256.copy()
        try:
            self.remote.records['site-navigation.css']=b'reviewed old nav'
            del self.remote.records['cad-demo.html']
            baseline=self.remote.records.copy()
            m.REVIEWED_OLD_AUDIT_SHA256['site-navigation.css']=m.digest(b'reviewed old nav')
            def fail(*args): raise RuntimeError('postflight failed')
            m.verify_pages=fail
            with self.assertRaises(RuntimeError): self.run_release('apply')
            published=[p for action,p in self.remote.events if action=='publish']
            self.assertLess(published.index('site-navigation.css'),published.index('index.html'))
            self.assertLess(published.index('cad-demo.html'),published.index('index.html'))
            self.assertEqual(self.remote.records,baseline)
        finally:
            m.REVIEWED_OLD_AUDIT_SHA256=old
    def test_http_failure_rolls_back_every_published_file(self):
        def fail(*args): raise RuntimeError('postflight failed')
        m.verify_pages=fail
        with self.assertRaises(RuntimeError): self.run_release('apply')
        self.assertEqual(self.remote.records,self.old)

class CacheRefreshTests(unittest.TestCase):
    def setUp(self):
        self.html=('<link href="catalog-filters.css?v=audit-20270101"><script src="catalog-app.js?v=audit-20270101"></script><link href="'+m.CSS[1]+'">').encode()
        self.original={"catalog.html":self.html,"catalog-filters.css":b"approved-css","catalog-app.js":b"approved-js"}
        self.current=self.original.copy()
        for name in ("catalog-filters.css","catalog-app.js"):
            stem,ext=name.rsplit(".",1)
            hashed=stem+"-"+m.digest(self.original[name])[:12]+"."+ext
            self.current[hashed]=self.original[name]
            self.current["catalog.html"]=self.current["catalog.html"].replace((name+"?v=audit-20270101").encode(),hashed.encode())
        self.remote=Remote({"catalog.html":self.html})
        self.old_health=m.public_health;m.public_health=lambda get:7
        self.temp=tempfile.TemporaryDirectory()
    def tearDown(self):
        m.public_health=self.old_health;self.temp.cleanup()
    def source(self,ref,path):
        return (self.current if ref=="HEAD" else self.original)[path]
    def get(self,path):
        data=self.remote.read(path.split("?")[0])
        return (200 if data is not None else 404,data or b"","text/css" if path.endswith(".css") else "text/html")
    def test_only_cache_urls_and_assets_first(self):
        m.cache_refresh(self.remote,self.get,self.source,Path(self.temp.name))
        published=[p for action,p in self.remote.events if action=="publish"]
        self.assertEqual(published[-1],"catalog.html")
        self.assertEqual(self.remote.read("catalog.html"),self.current["catalog.html"])
    def test_cache_postflight_rollback(self):
        def fail(path):
            if path=="catalog.html?page=2": return 500,b"","text/html"
            return self.get(path)
        with self.assertRaises(RuntimeError):m.cache_refresh(self.remote,fail,self.source,Path(self.temp.name))
        self.assertEqual(self.remote.records,{"catalog.html":self.html})
    def test_cache_rejects_non_url_edits(self):
        self.current["catalog.html"]+=b"unexpected edit"
        with self.assertRaises(RuntimeError):m.cache_refresh(self.remote,self.get,self.source,Path(self.temp.name))
        self.assertEqual(self.remote.events,[])

if __name__=='__main__': unittest.main()
