"""Fail if an existing functional hook, script, or form changes during redesign."""
import collections, hashlib, os, re, subprocess, sys
from html.parser import HTMLParser
from pathlib import Path
class Hooks(HTMLParser):
    def __init__(self,src):
        super().__init__(convert_charrefs=False)
        self.hooks=collections.Counter();self.scripts=[];self.in_script=False
        self.feed(src)
    def handle_starttag(self,tag,attrs):
        attrs=dict(attrs)
        keys={k:v for k,v in attrs.items() if k in ('id','name','href','action','method','type','role','hidden','disabled','checked','required','for','autocomplete','tabindex','aria-controls','aria-expanded','aria-hidden','aria-labelledby','aria-describedby') or k.startswith(('data-','on'))}
        if tag in ('link','meta','img','source','script'): keys={}  # independently check all scripts and stylesheet references
        if tag in ('input','button','select','textarea','form','a','dialog','details','summary') or keys:
            self.hooks[(tag,tuple(sorted(keys.items())))]+=1
        if tag=='script':self.in_script=True;self.scripts.append(('start',tuple(sorted(attrs.items()))))
    def handle_endtag(self,tag):
        if tag=='script':self.in_script=False;self.scripts.append(('end',))
    def handle_data(self,data):
        if self.in_script:self.scripts.append(('data',data))
    def handle_entityref(self,name):
        if self.in_script:self.scripts.append(('entity',name))
    def handle_charref(self,name):
        if self.in_script:self.scripts.append(('char',name))
root=Path.cwd()
if len(sys.argv)>1 and Path(sys.argv[1]).is_dir():
    base=Path(sys.argv[1]).resolve(); files=[str(p.relative_to(root)) for p in root.rglob('*.html') if (base/p.relative_to(root)).is_file() and p.read_bytes()!=(base/p.relative_to(root)).read_bytes()]
    read=lambda p:(base/p).read_text()
else:
    ref=sys.argv[1] if len(sys.argv)>1 else os.environ.get('PDG_BASE_SHA')
    assert ref,'Need exact base ref'
    files=subprocess.check_output(['git','diff','--name-only',ref,'HEAD'],text=True).splitlines()
    files=[p for p in files if p.endswith('.html')]
    read=lambda p:subprocess.check_output(['git','show',f'{ref}:{p}'],text=True)
assert files,'No changed HTML files'
total=0
for p in sorted(files):
    before=Hooks(read(p));after=Hooks(Path(p).read_text())
    missing=before.hooks-after.hooks
    assert not missing,(p,'Missing or changed hooks',missing)
    assert before.scripts==after.scripts,(p,'Script contract changed')
    total+=sum(before.hooks.values())
    print('PASS',p,sum(before.hooks.values()),'functional hooks')
for p in root.rglob('pdg-design-*.css'):
    expected=p.stem.rsplit('-',1)[-1]
    assert hashlib.sha256(p.read_bytes()).hexdigest().startswith(expected),f'CSS content hash mismatch: {p}'
print('PDG_DESIGN_CONTRACT_PASS',len(files),'pages',total,'hooks; original JS preserved')
