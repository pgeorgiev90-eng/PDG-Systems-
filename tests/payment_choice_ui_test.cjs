const assert=require('node:assert/strict');
const {test}=require('node:test');
const fs=require('node:fs'),vm=require('node:vm');
class Element {
  constructor(tag,text=''){this.tag=tag;this.textContent=text;this.children=[];this.value='';this.checked=false;this.disabled=false;this.hidden=false;this.events={};}
  append(...children){this.children.push(...children);}
  prepend(...children){this.children.unshift(...children);}
  add(option){this.append(option);}
  get length(){return this.children.length;}
  set length(n){this.children.length=n;}
  setAttribute(){}
  addEventListener(event,fn){this.events[event]=fn;}
  querySelectorAll(sel){const matches=e=>sel==='input[type=radio]'?e.tag==='input'&&e.type==='radio':sel==='input:checked'?e.tag==='input'&&e.checked:false;return this.children.flatMap(e=>typeof e==='object'?[...(matches(e)?[e]:[]),...e.querySelectorAll(sel)]:[]);}
  querySelector(sel){return this.querySelectorAll(sel)[0];}
}
const settle=()=>new Promise(setImmediate);
test('radio choices, unavailable credit, quote on selection, term required, separate forms and quote invalidation',async()=>{
  const window={};
  vm.runInNewContext(fs.readFileSync('payment-choice.js','utf8'),{window,document:{createElement:tag=>new Element(tag)},Option:class extends Element {constructor(text,value){super('option',text);this.value=value;}},Error,Number,String});
  const form=new Element('form'),submit=new Element('button'),data={totalCents:1200,terms:[{months:12,monthlyCents:100}]};
  let calls=0;
  const payment=window.PDGPaymentChoice({form,submit,normalLabel:'Order',quote:async()=>{calls++;return data;}});
  const radios=payment.fieldset.querySelectorAll('input[type=radio]');
  const method=value=>{for(const r of radios)r.checked=r.value===value;payment.fieldset.children[1].events.change();};
  assert.equal(radios.length,3);assert.equal(radios[2].disabled,true);
  assert.throws(()=>payment.payload(),/invalid_payment_method/);
  method('bank_transfer');assert.equal(payment.payload().payment_method,'bank_transfer');assert.equal(calls,0);
  method('cash_on_delivery');assert.equal(payment.payload().payment_method,'cash_on_delivery');
  payment.setConfig({financingApplications:true},'rev1');
  method('unicredit');await settle();assert.equal(calls,1);
  assert.throws(()=>payment.payload(),/choose_financing_term/);
  const terms=payment.fieldset.children[2].children[1].children[0];terms.value='12';
  assert.equal(payment.payload().financingMonths,12);
  payment.setConfig({financingApplications:true},'rev2');await settle();assert.equal(calls,2);
  assert.throws(()=>payment.payload(),/choose_financing_term/);
  method('bank_transfer');assert.equal('financingMonths' in payment.payload(),false);
  const quick=window.PDGPaymentChoice({form:new Element('form'),submit:new Element('button'),normalLabel:'Quick',quote:async()=>data});
  assert.throws(()=>quick.payload(),/invalid_payment_method/);
  assert.equal(payment.payload().payment_method,'bank_transfer');
});
