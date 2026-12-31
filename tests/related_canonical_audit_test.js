const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const helper=src=>{const c=vm.createContext({});vm.runInContext(src.split('\n').find(l=>l.includes('const pdgCanonicalProduct='))+'\nglobalThis.link=pdgCanonicalProduct;',c);return c.link};
const catalog=helper(fs.readFileSync(__dirname+'/../catalog-card.js','utf8')),related=helper(fs.readFileSync(__dirname+'/../related-products.js','utf8'));
for(const p of [{id:1,name:'Релса Mini Рейл R26mm L385mm'},{id:5,name:'SolaX X3 Ultra'},{id:6,name:'!!!'},{id:7,name:'А'.repeat(120)}])assert.equal(related(p),catalog(p));
assert.equal(related({id:1,name:'Релса Mini Рейл R26mm L385mm'}),'product.html?id=1&slug=relsa-mini-reyl-r26mm-l385mm');
assert.match(fs.readFileSync(__dirname+'/../related-products.js','utf8'),/link\.href=pdgCanonicalProduct\(p\)/);
console.log('PASS: 4 canonical links including audited product and fallback');

// Qwen4 task 90227de4-f57f-45c2-9d6b-32d7b0a76489; independent expected URLs,
// not truthiness assertions or comparisons to the implementation under test.
for(const [p,expected] of [
 [{id:1,name:'щъьюя'},'product.html?id=1&slug=shtayyuya'],
 [{id:2,name:'Тест! Продукт, (номер) 42.'},'product.html?id=2&slug=test-produkt-nomer-42'],
 [{id:3,name:'А   Б     В'},'product.html?id=3&slug=a-b-v'],
 [{id:4,name:'a'.repeat(99)+' b'},'product.html?id=4&slug='+'a'.repeat(99)],
 [{id:'a&b=c d',name:'Тест'},'product.html?id=a%26b%3Dc%20d&slug=test'],
 [{id:6,name:''},'product.html?id=6&slug=artikul']
]){
 assert.equal(catalog(p),expected);assert.equal(related(p),expected);
}
console.log('PASS: 6 exact reviewed canonical URL pairs');
