"""Approved home visual edit: preserve all original functional hooks and application scripts."""
from pathlib import Path
from html.parser import HTMLParser
from collections import Counter
import subprocess, sys
BASE='99efe6d5ff32b605a4223cfc4c22fc78da8dc14e'
ALLOWED={'index.html','pdg-reference-v2.css','pdg-energy-motion.js','assets/pdg-energy-flow.svg','assets/pdg-energy-flow-still.svg','assets/pdg-thumb-solar-cad.svg','assets/pdg-thumb-electric-cad.svg','assets/pdg-thumb-shop.svg','.github/workflows/pdg-reference-preview.yml','reference_preview.cjs','assets/pdg-engineering-hero.webp','.github/workflows/pdg-home-energy-qa.yml','tests/test_home_energy_contract.py'}
class Hooks(HTMLParser):
    def __init__(self,src):
        super().__init__(convert_charrefs=False)
        self.hooks=Counter();self.scripts=[];self.in_script=False;self.feed(src)
    def handle_starttag(self,tag,attrs):
        attrs=dict(attrs)
        keys={k:v for k,v in attrs.items() if k in ('id','name','href','action','method','type','role','hidden','disabled','checked','required','for','autocomplete','tabindex','aria-controls','aria-expanded','aria-hidden','aria-labelledby','aria-describedby') or k.startswith(('data-','on'))}
        if tag in ('link','meta','img','source','script'):keys={}
        if tag in ('input','button','select','textarea','form','a','dialog','details','summary') or keys:self.hooks[(tag,tuple(sorted(keys.items())))]+=1
        if tag=='script':self.in_script=True;self.scripts.append(('start',tuple(sorted(attrs.items()))))
    def handle_endtag(self,tag):
        if tag=='script':self.in_script=False;self.scripts.append(('end',))
    def handle_data(self,data):
        if self.in_script:self.scripts.append(('data',data))
    def handle_entityref(self,name):
        if self.in_script:self.scripts.append(('entity',name))
    def handle_charref(self,name):
        if self.in_script:self.scripts.append(('char',name))
def verify(before,after):
    a,b=Hooks(before),Hooks(after)
    missing=a.hooks-b.hooks
    assert not missing, f'Lost original functional hooks: {missing}'
    assert b.scripts[:-2]==a.scripts and b.scripts[-2:]==[('start',( ('defer', None),('src','/pdg-energy-motion.js') )),('end',)],'Original scripts changed'
    print('PDG_HOME_FUNCTIONAL_CONTRACT_PASS',sum(a.hooks.values()),'functional hooks and original script sequence preserved')
if __name__=='__main__':
    if len(sys.argv)==3:
        before=Path(sys.argv[1]).read_text();after=Path(sys.argv[2]).read_text()
    else:
        changes=set(subprocess.check_output(['git','diff','--name-only',BASE,'HEAD'],text=True).splitlines())
        assert changes<=ALLOWED,changes-ALLOWED
        before=subprocess.check_output(['git','show',BASE+':index.html']).decode('utf-8')
        after=Path('index.html').read_text()
    verify(before,after)
