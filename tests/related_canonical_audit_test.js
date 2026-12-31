const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const helper=src=>{const c=vm.createContext({});vm.runInContext(src.split('\n').find(l=>l.includes('const pdgCanonicalProduct='))+'\nglobalThis.link=pdgCanonicalProduct;',c);return c.link};
const catalog=helper(fs.readFileSync(__dirname+'/../catalog-card.js','utf8')),related=helper(fs.readFileSync(__dirname+'/../related-products.js','utf8'));
for(const p of [{id:1,name:'Релса Mini Рейл R26mm L385mm'},{id:5,name:'SolaX X3 Ultra'},{id:6,name:'!!!'},{id:7,name:'А'.repeat(120)}])assert.equal(related(p),catalog(p));
assert.equal(related({id:1,name:'Релса Mini Рейл R26mm L385mm'}),'product.html?id=1&slug=relsa-mini-reyl-r26mm-l385mm');
assert.match(fs.readFileSync(__dirname+'/../related-products.js','utf8'),/link\.href=pdgCanonicalProduct\(p\)/);
console.log('PASS: 4 canonical links including audited product and fallback');
