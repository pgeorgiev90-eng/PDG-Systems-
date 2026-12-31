'use strict';
// Real browser; all checkout, quote and quantity requests are synthetic.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {chromium}=require('playwright');
const root=path.join(__dirname,'..');
const html=fs.readFileSync(path.join(root,'cart.html'),'utf8');
const form=html.match(/<form id="checkout-form"[^>]*>.*?<\/form>/s)[0];
const baseline=process.env.PDG_BASELINE_STORE;
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.PDG_CHROMIUM_PATH||undefined,headless:true,args:['--disable-dev-shm-usage']});
 let blocked=0,passed=0;
 try{
  async function setup(options={}){
   const page=await browser.newPage();
   await page.route('**/*',r=>{blocked++;return r.abort()});
   await page.setContent('<div id="cart-content"></div><div id="cart-summary"></div><p id="cart-status"></p>'+form);
   await page.evaluate(opts=>{
    const makeCart=(quantity=1,revision='r1')=>({items:[{id:1,name:'Synthetic',code:'FIX',available:true,quantity,unit_cents:10000,line_cents:10000*quantity}],subtotal_cents:10000*quantity,vat_cents:2000*quantity,total_cents:12000*quantity,can_checkout:true,csrf:'fake',checkout_key:'0'.repeat(64),revision,financingApplications:true,financingSandbox:true});
    let cart=makeCart();
    window.calls=[];window.releaseMutation=null;window.bankCalls=0;
    const response=(data,status=200)=>({ok:status<400,status,json:async()=>data});
    window.fetch=async (url,options={})=>{
     const data=options.body?JSON.parse(options.body):null;window.calls.push({url,data});
     if(url==='api/cart.php'&&!data)return response(cart);
     if(url==='api/cart.php'&&data){
      if(opts.pending) return await new Promise(resolve=>{window.releaseMutation=()=>{if(opts.failMutation)return resolve(response({error:'shop_unavailable'},503));cart=makeCart(data.quantity,'r2');resolve(response(cart));}});
      cart=makeCart(data.quantity,'r2');return response(cart);
     }
     if(url==='api/financing-quote.php')return response({terms:[{months:12,monthlyCents:1000}],totalCents:cart.total_cents});
     if(url==='api/checkout.php'){
      if(opts.stale){cart=makeCart(2,'r2');return response({error:'cart_changed'},409)}
      return response({order_number:'SYNTHETIC-ORDER',total_cents:cart.total_cents,...(data.payment_method==='unicredit'?{financing:{review:true}}:{})});
     }
     throw Error('unexpected network route: '+url);
    };
   },options);
   await page.addScriptTag({path:path.join(root,'payment-choice.js')});
   await page.evaluate(()=>{window.PDGPostToBank=()=>{window.bankCalls++}});
   await page.addScriptTag({path:baseline||path.join(root,'store.js')});
   await page.waitForSelector('#checkout-form:not([hidden])');
   for(const [name,value] of Object.entries({name:'Synthetic',email:'fixture@example.invalid',phone:'00000000',city:'Fixture',address:'Fixture'}))await page.locator('[name="'+name+'"]').fill(value);
   await page.locator('[name=acknowledge]').check();
   return page;
  }
  const submit=page=>page.locator('#checkout-form [type=submit]');
  const checkouts=page=>page.evaluate(()=>calls.filter(x=>x.url==='api/checkout.php'));
  if(!baseline){
   for(const method of ['cash_on_delivery','bank_transfer','unicredit']){
    const page=await setup();
    await page.locator('[name=payment_method][value="'+method+'"]').check();
    if(method==='unicredit'){await page.waitForSelector('.payment-credit-panel select option[value="12"]',{state:'attached'});await page.locator('.payment-credit-panel select').selectOption('12')}
    await submit(page).click();await page.waitForSelector('.order-success');
    const req=await checkouts(page);assert.equal(req.length,1);assert.equal(req[0].data.payment_method,method);
    assert.equal(req[0].data.financingMonths,method==='unicredit'?12:undefined);
    assert.equal(await page.evaluate(()=>bankCalls),0);assert(await submit(page).isDisabled());
    await page.evaluate(()=>document.querySelector('#checkout-form').dispatchEvent(new Event('submit',{cancelable:true})));
    assert.equal((await checkouts(page)).length,1);passed++;await page.close();
   }
   const page=await setup({stale:true});
   await page.locator('[name=payment_method][value=cash_on_delivery]').check();
   await submit(page).click();
   await page.waitForFunction(()=>document.querySelector('#cart-content input[type=number]')?.value==='2');
   assert.match(await page.locator('#cart-status').innerText(),/променени/);assert.equal((await checkouts(page)).length,1);passed++;await page.close();
  }
  for(const fail of baseline?[true]:[false,true]){
   const page=await setup({pending:true,failMutation:fail});
   await page.locator('[name=payment_method][value=cash_on_delivery]').check();
   await page.locator('#cart-content input[type=number]').fill('2');
   await page.getByRole('button',{name:'Обнови'}).click();
   await page.waitForFunction(()=>typeof releaseMutation==='function');
   if(baseline){assert(await submit(page).isEnabled());await submit(page).click();}
   else {assert(await submit(page).isDisabled());await page.evaluate(()=>document.querySelector('#checkout-form').dispatchEvent(new Event('submit',{cancelable:true})))}
   await page.evaluate(()=>releaseMutation());
   if(baseline){await page.waitForSelector('.order-success');assert.equal((await checkouts(page)).length,1);console.log('REPRODUCED: old UI submits after rejected quantity update');}
   else{
    await page.waitForFunction(()=>!document.querySelector('#checkout-form [type=submit]').disabled);
    assert.equal((await checkouts(page)).length,0);
    assert.equal(await page.locator('#cart-content input[type=number]').inputValue(),fail?'1':'2');
    await submit(page).click();await page.waitForSelector('.order-success');
    const req=await checkouts(page);assert.equal(req.length,1);assert.equal(req[0].data.revision,fail?'r1':'r2');passed++;
   }
   await page.close();
  }
  assert.equal(blocked,0);if(!baseline)console.log('PASS:',passed,'actual Chromium checkout scenarios, synthetic fetch, no network/real orders');
 }finally{await browser.close()}
})().catch(err=>{console.error(err);process.exitCode=1});
