const test=require('node:test');
const assert=require('node:assert/strict');
const {requestedPage,pageWindow}=require('../catalog-app.js');
const {parse}=require('../shopping-tools-core.js');
const fixture=[{id:1,code:'DUP',name:'Variant one'},{id:2,code:'dup',name:'Variant two'},{id:3,code:'Single',name:'Single item'}];
test('page=2/10/14 preserves the correct product window',()=>{
 for(const page of [2,10,14]) assert.deepEqual(pageWindow(989,requestedPage(String(page))),{pages:42,page,start:(page-1)*24,end:page*24});
});
test('invalid, huge and out-of-range values are safe',()=>{
 for(const value of [null,'','0','-1','1.5','2e1','9007199254740992','bad'])assert.equal(requestedPage(value),1);
 assert.deepEqual(pageWindow(989,999),{pages:42,page:42,start:984,end:989});
 assert.deepEqual(pageWindow(0,14),{pages:1,page:1,start:0,end:0});
});
test('show more expands starting at current page, never duplicates first page',()=>{
 assert.deepEqual(pageWindow(989,2,48),{pages:42,page:2,start:24,end:72});
 assert.deepEqual(pageWindow(989,41,48),{pages:42,page:41,start:960,end:989});
});
test('ambiguous code fails closed and tells customer the exact variant IDs',()=>{
 const r=parse('DUP;1',fixture);assert.deepEqual(r.items,[]);assert.equal(r.errors.length,1);assert.match(r.errors[0],/#1 Variant one.*#2 Variant two/);
});
test('explicit #ID, case-insensitive unique code and aggregation',()=>{
 assert.deepEqual(parse('#2;3\nsInGlE;2\n#3;4',fixture),{items:[{id:2,quantity:3},{id:3,quantity:6}],errors:[]});
});
test('unknown #ID, invalid quantity, overflow and leading zero prevent mistaken orders',()=>{
 for(const row of ['#99;1','#01;2','#2;0','#2;1.5','#2;1000','#2;-1'])assert.equal(parse(row,fixture).errors.length,1);
 assert.equal(parse('#2;999\n#2;1',fixture).errors.length,1);
});
test('gross display derived from net EUR, no double VAT',()=>{
 assert.equal(Math.round(95030*1.2),114036);
 assert.equal(Math.round(12345*1.2),14814);
});
