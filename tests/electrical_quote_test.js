const assert=require('node:assert/strict'),Q=require('../electrical-quote-core.js');
const a=Q.calculate([{quantity:3,unitPrice:12.50},{quantity:0.45,unitPrice:40}],20,100);assert.equal(a.subtotal,155.5);assert.equal(a.tax,31.1);assert.equal(a.total,186.6);assert.equal(a.complete,true);
const b=Q.calculate([{quantity:2,unitPrice:null},{quantity:1,unitPrice:0},{quantity:1,unitPrice:null,included:false}]);assert.equal(b.missing,1);assert.equal(b.complete,false);assert.equal(b.total,0);assert.equal(b.rows.length,2);
assert.equal(Q.calculate([{quantity:3,unitPrice:.1}],20).total,.36);assert.throws(()=>Q.calculate([{quantity:-1,unitPrice:1}]));assert.throws(()=>Q.calculate([],101));assert.throws(()=>Q.calculate([],20,-1));console.log('PASS: quantities, bar length prices, labour, VAT, rounding, missing prices, zero prices and excluded positions');
for(const [lines,vat,labour] of [
 [[{quantity:Number.MAX_VALUE,unitPrice:2}],20,0],
 [[{quantity:1,unitPrice:Number.MAX_SAFE_INTEGER}],20,0],
 [[],20,Number.MAX_VALUE],
 [[{quantity:1,unitPrice:5e13},{quantity:1,unitPrice:5e13}],20,0]
])assert.throws(()=>Q.calculate(lines,vat,labour),/диапазон/);
console.log('PASS: 4 overflow / unsafe cents scenarios');


// 1. Decimal cents — basic quantity × unitPrice
{
  const r = Q.calculate([{quantity:3,unitPrice:4.99}]);
  assert.strictEqual(r.rows[0].amount, 14.97);
  assert.strictEqual(r.subtotal, 14.97);
}

// 2. included:false — excluded from rows & subtotal
{
  const r = Q.calculate([
    {quantity:1,unitPrice:50},
    {quantity:1,unitPrice:30,included:false}
  ]);
  assert.strictEqual(r.rows.length, 1);
  assert.strictEqual(r.subtotal, 50);
  assert.strictEqual(r.complete, true);
}

// 3. Invalid quantities — throws Error
{
  assert.throws(() => Q.calculate([{quantity:-1,unitPrice:10}]));
  assert.throws(() => Q.calculate([{quantity:'abc',unitPrice:10}]));
  assert.throws(() => Q.calculate([{quantity:Infinity,unitPrice:10}]));
}

// 4. Non-finite / missing prices — counted as missing, amount null
{
  const r = Q.calculate([
    {quantity:2,unitPrice:5},
    {quantity:1,unitPrice:NaN},
    {quantity:3}                          // no unitPrice
  ]);
  assert.strictEqual(r.missing, 2);
  assert.strictEqual(r.complete, false);
  assert.strictEqual(r.rows[0].amount, 10);
  assert.strictEqual(r.rows[1].amount, null);
  assert.strictEqual(r.subtotal, 10);      // only known prices summed
}

// 5. VAT boundary — 0 % and labour added before tax
{
  const r = Q.calculate(
    [{quantity:2,unitPrice:10}],          // base 20
    0,                                     // vat 0 %
    5                                      // labour 5
  );
  assert.strictEqual(r.subtotal, 25);      // 20 + 5
  assert.strictEqual(r.tax, 0);
  assert.strictEqual(r.total, 25);
}


// Independent decimal half-up expectations (the model's IEEE-754 prediction was wrong).
assert.equal(Q.calculate([{quantity:1,unitPrice:10.075}],0).rows[0].amount,10.08);
assert.equal(Q.calculate([{quantity:1,unitPrice:1.005}],0).rows[0].amount,1.01);
assert.equal(Q.calculate([{quantity:0.1,unitPrice:0.15}],0).rows[0].amount,0.02);
assert.equal(Q.calculate([{quantity:1,unitPrice:0.05}],10).tax,0.01);
assert.equal(Q.calculate([],0,10.075).total,10.08);
assert.equal(Q.calculate([{quantity:1,unitPrice:10}],100).total,20);
console.log('PASS: reviewed Qwen fixtures and decimal rounding boundary cases');

