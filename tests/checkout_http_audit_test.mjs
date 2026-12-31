import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
const base='http://127.0.0.1:18765';
let session='',n=0;
const state=()=>JSON.parse(execFileSync('php',['fixture.php','state'],{encoding:'utf8'}));
async function api(path, {body,csrf,guest=true}={}){
 const response=await fetch(base+path+(guest?'?guest=1':''),{
   method:body===undefined?'GET':'POST',
   headers:{...(session?{Cookie:session}:{}),...(csrf?{'X-CSRF-Token':csrf}:{}),...(body===undefined?{}:{'Content-Type':'application/json'})},
   ...(body===undefined?{}:{body:JSON.stringify(body)}),redirect:'manual',signal:AbortSignal.timeout(10000)
 });
 const set=response.headers.get('set-cookie');
 if(set?.startsWith('PDGCART=')){assert.match(set,/secure/i);assert.match(set,/httponly/i);session=set.split(';')[0]}
 return {status:response.status,data:await response.json()};
}
function expect(r,status){assert.equal(r.status,status,JSON.stringify(r.data));n++;return r.data}
let q=expect(await api('/api/cart.php'),200);
assert.equal(q.can_checkout,false);
expect(await api('/api/cart.php',{guest:false}),401);
expect(await api('/api/cart.php',{body:{action:'add',id:1,quantity:2}}),403);
q=expect(await api('/api/cart.php',{body:{action:'add',id:1,quantity:2},csrf:q.csrf}),200);
assert.equal(q.total_cents,24000);
const order=(quote,payment_method)=>({checkout_key:quote.checkout_key,revision:quote.revision,name:'Synthetic customer',email:'fixture@example.invalid',phone:'00000000',city:'Fixture',address:'Fixture only',notes:'',acknowledge:true,delivery_method:'quote',payment_method});
expect(await api('/api/checkout.php',{body:order(q,'cash_on_delivery')}),403);
expect(await api('/api/checkout.php',{body:{...order(q,'cash_on_delivery'),financingMonths:12},csrf:q.csrf}),422);
expect(await api('/api/checkout.php',{body:{...order(q,'unicredit'),financingMonths:12},csrf:q.csrf}),422);
execFileSync('php',['fixture.php','price']);
expect(await api('/api/checkout.php',{body:order(q,'cash_on_delivery'),csrf:q.csrf}),409);
assert.equal(state().orders,0);assert.equal(state().stock,10);
q=expect(await api('/api/cart.php'),200);
assert.equal(q.total_cents,26400);
const first=order(q,'cash_on_delivery');
const receipt=expect(await api('/api/checkout.php',{body:first,csrf:q.csrf}),200);
assert.equal(receipt.total_cents,26400);
assert.deepEqual(expect(await api('/api/checkout.php',{body:first,csrf:q.csrf}),200),receipt);
assert.equal(state().orders,1);assert.equal(state().stock,8);
q=expect(await api('/api/cart.php'),200);assert.equal(q.can_checkout,false);
q=expect(await api('/api/cart.php',{body:{action:'add',id:1,quantity:1},csrf:q.csrf}),200);
expect(await api('/api/checkout.php',{body:order(q,'bank_transfer'),csrf:q.csrf}),200);
const after=state();assert.equal(after.orders,2);assert.equal(after.stock,7);assert.equal(after.bank,0);
assert.deepEqual(after.payments,['cash_on_delivery','bank_transfer']);
assert.deepEqual(after.items.map(x=>[Number(x.quantity),Number(x.unit_cents),Number(x.line_cents)]),[[2,11000,22000],[1,11000,11000]]);
console.log('PASS:',n,'real PHP/MySQL guest checkout requests, stale price rollback, authorization/CSRF, idempotent retry, exact stock and snapshots; no bank or mail');
