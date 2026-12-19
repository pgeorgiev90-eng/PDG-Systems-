const {readFileSync}=require('node:fs');
const {test}=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');

class Element {
  constructor(tag,text=''){this.tagName=tag;this.textContent=text;this.children=[];this.value='';this.hidden=false;this.disabled=false;this.attrs={};this.className='';}
  append(...children){for(const c of children){if(typeof c==='object')c.parent=this;this.children.push(c);}}
  replaceChildren(...children){this.children=[];this.append(...children);}
  replaceWith(next){const index=this.parent.children.indexOf(this);this.parent.children[index]=next;next.parent=this.parent;}
  after(...children){this.afterChildren=children;}
  setAttribute(name,value){this.attrs[name]=value;}
  addEventListener(){}
  add(option){this.append(option);}
}
const ids=Object.fromEntries(['payment-filter','payment-stats','orders','detail','page','prev','next','reload','status','orders-app'].map(id=>[id,new Element('div')]));
const direct={id:1,order_number:'PDG-DIRECT',customer_name:'Direct',total_cents:1200,status:'new',created_at:'today',payment_method:'direct',bank_order_no:null};
const credit={id:2,order_number:'PDG-LOAN',customer_name:'Credit',total_cents:2400,status:'new',created_at:'today',payment_method:'unicredit',bank_order_no:'SCI-fixture',financing_status:'review',financing_message:'Проверете в UniCredit'};
const stats=[{method:'direct',total:1,cents:1200},{method:'unicredit',total:1,cents:2400,test_total:1}];
const requests=[];
const contents=e=>[e.textContent,...e.children.map(c=>typeof c==='object'?contents(c):String(c))].join(' ');
const find=(e,cls)=>[...(e.className===cls?[e]:[]),...e.children.flatMap(c=>typeof c==='object'?find(c,cls):[])];
const settle=()=>new Promise(resolve=>setImmediate(resolve));

test('payment badges, status detail, filtering, and stats',async()=>{
  const context={
    document:{getElementById:id=>ids[id],createElement:tag=>new Element(tag)},
    location:{search:''},URLSearchParams,Intl,Date,Number,Object,Error,
    Option:class extends Element {constructor(text,value){super('option',text);this.value=value;}},
    fetch:async(url,options)=>{
      requests.push(url);
      const response=body=>({ok:true,json:async()=>body});
      if(url.includes('account-draft.php'))return response({user:{role:'admin'},csrf:'fixture'});
      if(url.includes('admin-orders.php?id=')){
        return response({order:{...credit,subtotal_cents:2000,vat_cents:400,email:'',phone:'',city:'',address:'',notes:'',installation_at:''},items:[],financing:{bank_order_no:credit.bank_order_no,status:'review',message:'Проверете в UniCredit',invoice_state:''}});
      }
      if(url==='api/admin-orders.php'&&options.method==='POST')return response({status:'60',message:'Сключен договор'});
      const payment=new URLSearchParams(url.split('?')[1]).get('payment');
      const orders=[direct,credit].filter(o=>!payment||o.payment_method===payment);
      return response({orders,page:1,total:orders.length,payment_stats:stats});
    },
  };
  vm.runInNewContext(readFileSync('admin-orders.js','utf8'),context);
  await settle();
  assert.equal(ids['orders-app'].hidden,false);
  assert.match(contents(ids.orders.children[0]),/Директно плащане/);
  assert.match(contents(ids.orders.children[1]),/На изплащане · UniCredit/);
  assert.match(contents(ids.orders.children[1]),/Тестова среда/);
  assert.match(contents(ids.orders.children[1]),/Не изпращай/);
  assert.match(contents(ids['payment-stats']),/От тях тестови: 1/);
  ids['payment-filter'].value='unicredit';
  ids['payment-filter'].onchange();
  await settle();
  assert.equal(ids.orders.children.length,1);
  assert.ok(requests.at(-1).includes('payment=unicredit'));
  ids.orders.children[0].onclick();
  await settle();
  assert.match(contents(ids.detail),/№ SCI-fixture/);
  assert.match(contents(ids.detail),/Последно записан банков статус/);
  const refresh=ids.detail.children.find(x=>x.textContent==='Обнови статуса от UniCredit');
  await refresh.onclick();
  await settle();
  assert.match(contents(ids.detail),/Сключен договор/);
  assert.match(contents(ids.detail),/Банков статус ≠ потвърдено плащане/);
});
