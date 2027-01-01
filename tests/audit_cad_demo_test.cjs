const test=require('node:test'),assert=require('node:assert/strict');
const {place,remove,toggle}=require('../cad-demo.js');
test('panel toggle, invalid grid position and clean reset',()=>{let x=toggle([],0);assert.deepEqual(x,[0]);assert.deepEqual(toggle(x,0),[]);for(let n of [-1,40,1.3])assert.deepEqual(toggle(x,n),[0]);});
test('DIN placement blocks overlap and rail boundary crossing',()=>{let x=place([],0,4);assert.deepEqual(x,[{start:0,width:4}]);assert.equal(place(x,2,2),null);assert.equal(place(x,5,2),null);assert.equal(place(x,11,2),null);assert.deepEqual(place(x,6,3),[{start:0,width:4},{start:6,width:3}]);});
test('remove occupied continuation and reject invalid width',()=>{let x=place([],6,3);assert.deepEqual(remove(x,7),[]);assert.deepEqual(remove(x,2),x);for(let k of [-1,0,5,2.5])assert.equal(place([],0,k),null);});
test('demo has no API, persistent storage, forms or purchasing controls',()=>{const fs=require('node:fs'),s=fs.readFileSync('cad-demo.js','utf8'),h=fs.readFileSync('cad-demo.html','utf8');assert.doesNotMatch(s,/\b(fetch|XMLHttpRequest|localStorage|sessionStorage|indexedDB)\b/);assert.match(h,/connect-src 'none'/);assert.doesNotMatch(h,/<form\b|\/api\//);});
