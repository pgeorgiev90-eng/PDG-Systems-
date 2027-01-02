import sys
import tempfile
from pathlib import Path
from unittest import TestCase,mock
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'scripts'))
import publish_home_energy as p

class Remote:
    def __init__(self): self.data={'index.html':b'old'};self.writes=[]
    def read(self,x): return self.data.get(x)
    def stage(self,x,b): self.data[x]=b;self.writes.append(('stage',x))
    def replace(self,x,y): self.data[y]=self.data.pop(x);self.writes.append(('replace',y))
    def delete(self,x): self.data.pop(x);self.writes.append(('delete',x))

def source(ref,path): return b'old' if ref==p.BASE else ('approved '+path).encode()

class ReleaseTest(TestCase):
    def test_apply_and_rollback(self):
        for fail in (False,True):
            r=Remote()
            with tempfile.TemporaryDirectory() as d, mock.patch.object(p,'health',return_value={'safe':200}), mock.patch.object(p,'verify_asset'),mock.patch.object(p,'verify_home',side_effect=RuntimeError('test rollback') if fail else None):
                if fail:
                    with self.assertRaises(RuntimeError): p.release(r,None,source,Path(d))
                    self.assertEqual(r.data,{'index.html':b'old'})
                else:
                    p.release(r,None,source,Path(d))
                    self.assertEqual(r.data,{x:source(p.TARGET,x) for x in p.PATHS})
                    self.assertEqual([x for k,x in r.writes if k=='replace'],list(p.PATHS))
    def test_drift_no_writes(self):
        r=Remote();r.data['index.html']=b'unreviewed'
        with tempfile.TemporaryDirectory() as d, self.assertRaises(RuntimeError): p.release(r,None,source,Path(d))
        self.assertEqual(r.writes,[])
