import os, re, sys, json, subprocess
from pathlib import Path
from html.parser import HTMLParser
from urllib.parse import urlsplit
from PIL import Image
root=Path(sys.argv[1] if len(sys.argv)>1 else '.')
class Images(HTMLParser):
    def __init__(self):super().__init__();self.refs=[]
    def handle_starttag(self,tag,attributes):
        a=dict(attributes)
        if tag in ('img','source'):
            for key in ('src','srcset'):
                for val in a.get(key,'').split(',') if not a.get(key,'').startswith('data:') else []:
                    if val.strip():self.refs.append(val.strip().split()[0])
records=[];bad=[]
for p in root.rglob('*'):
    if p.suffix.lower() not in ('.jpg','.jpeg','.png','.webp','.avif','.svg') or not p.is_file():continue
    try:
        if p.suffix.lower()=='.svg':
            import xml.etree.ElementTree as ET
            el=ET.parse(p).getroot()
            assert el.tag.endswith('svg')
            continue
        with Image.open(p) as im:
            w,h=im.size;im.verify()
        records.append({'file':str(p.relative_to(root)),'width':w,'height':h,'bytes':p.stat().st_size})
    except Exception as exc:bad.append([str(p),str(exc)])
# Report low-resolution source originals, not artificially increase them.
print('IMAGE_INVENTORY',len(records),'low resolution',sum(min(r['width'],r['height'])<300 for r in records),'large',sum(r['bytes']>500000 for r in records),'decode errors',len(bad))
Path('/tmp/pdg-image-inventory.json').write_text(json.dumps({'images':records,'decode_errors':bad},indent=2))
# hard checks for approved imagery in edited home/gallery and referenced full originals; legacy images reported.
for name in ('index.html','photovoltaic-systems.html','zavarsheni-obekti.html'):
    p=root/name
    if not p.exists():continue
    parser=Images();parser.feed(p.read_text())
    for ref in parser.refs:
        u=urlsplit(ref)
        if u.netloc or u.scheme or not (('/projects/' in u.path) or 'pdg-energy-flow' in u.path or 'pdg-thumb-' in u.path):continue
        f=root/u.path.lstrip('/')
        assert f.is_file(),(name,ref)
        assert not any(str(f)==x[0] for x in bad),(name,ref)
print('PDG_APPROVED_IMAGE_REFERENCES_PASS')
