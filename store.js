(() => {
  'use strict';
  const money = cents => (Number(cents) / 100).toLocaleString('bg-BG', {style:'currency', currency:'EUR'});
  const errors = {authentication_required:'Влезте в профила си, за да използвате количката.',shop_unavailable:'Магазинът временно не е достъпен.', product_unavailable:'Този продукт е само по запитване или вече не се предлага.', invalid_quantity:'Въведете количество от 1 до 999.', cart_limit:'Достигнат е лимитът на количката (50 продукта, до 999 броя).', invalid_request:'Сесията е обновена. Презаредете страницата.', cart_changed:'Количката или цените са променени. Прегледайте обновените суми и изпратете отново.', invalid_customer:'Проверете данните за контакт и адреса.', try_later:'Достигнат е лимитът за поръчки. Опитайте по-късно.', checkout_unavailable:'Поръчката не може да бъде потвърдена. Опитайте отново със същата количка.', empty_cart:'Количката е празна.', invalid_payment_method:'Изберете начин на плащане.', choose_financing_term:'Изберете актуален срок за изплащане.', financing_unavailable:'Финансирането временно не е достъпно. Опитайте отново или изберете друг метод.'};
  let cart = null, queue = Promise.resolve(),cartState='loading',refreshPromise=null,guestMode=false,pendingMutations=0,submitting=false;
  const node = (tag, text, cls) => {const e=document.createElement(tag);if(text!==undefined)e.textContent=text;if(cls)e.className=cls;return e;};
  const notice = node('div', '', 'store-toast');
  notice.setAttribute('role','status'); notice.setAttribute('aria-live','polite'); document.body.append(notice);
  let noticeTimer;
  function tell(text) {notice.textContent=text;notice.hidden=false;clearTimeout(noticeTimer);noticeTimer=setTimeout(()=>{notice.hidden=true;},6000);}
  async function request(url, data, timeoutMs=20000) {
    const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),timeoutMs);
    const options={credentials:'same-origin',cache:'no-store',signal:controller.signal};
    if(data!==undefined){options.method='POST';options.headers={'Content-Type':'application/json','X-CSRF-Token':cart?.csrf||''};options.body=JSON.stringify(data);}
    try{const endpoint=guestMode&&/^api\/(cart|checkout|financing-quote)\.php$/.test(url)?url+'?guest=1':url;const response=await fetch(endpoint,options);const result=await response.json().catch(()=>({}));
    if(!response.ok){const e=new Error(response.status===401?'authentication_required':result.error||'shop_unavailable');if(response.status===401 && !(url==='api/cart.php' && data===undefined && !guestMode))failed(e);throw e;}
    return result;}finally{clearTimeout(timeout);}
  }
  function updateBadge() {document.querySelectorAll('[data-cart-count]').forEach(e=>{e.textContent=cart?String(cart.items.reduce((sum,p)=>sum+p.quantity,0)):cartState==='login'?'Вход':cartState==='error'?'!':'…';e.setAttribute('aria-label',cart?'Продукти в количката: '+e.textContent:cartState==='login'?'За количката е необходим вход':cartState==='error'?'Количката временно не е достъпна':'Зареждане на количката');});}
  async function refresh(){if(refreshPromise)return refreshPromise;refreshPromise=(async()=>{try{let data;try{data=await request('api/cart.php');}catch(e){if(e.message!=='authentication_required'||guestMode)throw e;guestMode=true;data=await request('api/cart.php');}if(!Array.isArray(data.items))throw Error('shop_unavailable');cart=data;cartState='ready';updateBadge();return cart;}catch(e){failed(e);throw e;}finally{refreshPromise=null;}})();return refreshPromise;}
  function mutate(data) {
    if(submitting)return Promise.reject(Error('cart_changed'));
    pendingMutations++;syncCheckout();
    const operation=queue.then(async()=>{if(!cart)await refresh();cart=await request('api/cart.php',data);cartState='ready';updateBadge();return cart;});
    const settled=operation.finally(()=>{pendingMutations--;syncCheckout();});
    queue=settled.catch(()=>{});return settled;
  }
  function cartLink() {const a=node('a',undefined,'cart-link');a.href='cart.html';a.append(node('span','Количка '));const count=node('span','…');count.dataset.cartCount='';a.append(count);return a;}
  document.querySelectorAll('[data-store-cart-link]').forEach(e=>e.append(cartLink()));
  window.PDGStore={add:async(id,quantity=1)=>{try{await mutate({action:'add',id:Number(id),quantity});window.PDGTrack?.('cart_add');tell('Продуктът е добавен в количката.');}catch(e){tell(errors[e.message]||'Неуспешно добавяне. Опитайте отново.');throw e;}},money};
  const root=document.getElementById('cart-content'),form=document.getElementById('checkout-form'),status=document.getElementById('cart-status');
  const summary=document.getElementById('cart-summary');
  let preferCredit=location.hash==='#cart-unicredit';
  const payment=form&&window.PDGPaymentChoice?.({
    form,submit:form.querySelector('[type=submit]'),id:'cart-unicredit',
    normalLabel:'Изпрати поръчка за потвърждение',
    quote:()=>request('api/financing-quote.php',{revision:cart.revision})
  });
  function failed(error){
    cart=null;cartState=error.message==='authentication_required'?'login':'error';updateBadge();
    if(!root)return;root.replaceChildren();summary?.replaceChildren();if(form)form.hidden=true;

    if(cartState==='login'){
      setStatus('');root.append(node('h2','Влезте, за да използвате количката'),node('p','След вход ще видите продуктите, цените и отстъпката за вашия профил.'));
      for(const [label,mode]of [['Вход','login'],['Регистрация','register']]){const link=node('a',label,'button');link.href='auth.html?next=cart.html'+(mode==='register'?'&mode=register':'');link.style.marginRight='10px';root.append(link);}
    }else{root.append(node('p','Количката временно не е достъпна.'));const retry=node('button','Опитай отново');retry.type='button';retry.onclick=async()=>{retry.disabled=true;try{await refresh();render();setStatus('');}catch{}finally{retry.disabled=false;}};root.append(retry);}
  }
  const dataButtonLabel=()=>form?.querySelector('input[name="payment_method"]:checked')?.value==='unicredit'
    ? (cart?.financingSandbox?'Продължи към тестова среда на UniCredit':'Продължи към UniCredit'):'Изпрати поръчка за потвърждение';
  function syncCheckout(){
    if(form)form.querySelector('[type=submit]').disabled=submitting||pendingMutations>0||!cart?.can_checkout||!cart?.items?.length;
  }
  const setStatus=text=>{if(status)status.textContent=text;};
  function render() {
    if(!root)return;
    root.replaceChildren();summary.replaceChildren();
    payment?.setConfig(cart,cart.revision,preferCredit);
    preferCredit=false;
    if(!cart.items.length){root.append(node('p','Количката е празна. Разгледайте каталога и добавете продукти.'));form.hidden=true;return;}
    form.hidden=false;
    if(guestMode){const info=node('p','Поръчвате като гост, без регистрация.','muted');root.append(info);}
    for(const p of cart.items){
      const row=node('article',undefined,'cart-row'),info=node('div',undefined,'cart-product');
      info.append(node('h2',p.name),node('p','Код: '+p.code,'muted'),node('p',p.available?money(Math.round(p.unit_cents*1.2))+' / бр. с ДДС':'Продуктът не е достъпен. Премахнете го от количката.','muted'));
      const controls=node('div',undefined,'quantity-controls'),label=node('label','Количество '),input=node('input');
      input.type='number';input.min='1';input.max='999';input.step='1';input.value=p.quantity;input.setAttribute('aria-label','Количество за '+p.name);label.append(input);
      const save=node('button','Обнови'),remove=node('button','Премахни','secondary');save.type=remove.type='button';
      async function change(action){
        if(submitting)return;
        const quantity=action==='remove'?1:Number(input.value);
        if(!Number.isInteger(quantity)||quantity<1||quantity>999){setStatus(errors.invalid_quantity);return;}
        save.disabled=remove.disabled=true;pendingMutations++;syncCheckout();
        try{await mutate({action,id:p.id,quantity});render();setStatus('Количката е обновена.');}
        catch(e){try{await refresh();render();}catch{}setStatus('Провери обновената количка преди поръчка. '+(errors[e.message]||'Неуспешна промяна.'));save.disabled=remove.disabled=false;}finally{pendingMutations--;syncCheckout();}
      }
      save.onclick=()=>change('set');remove.onclick=()=>change('remove');controls.append(label,save,remove);
      row.append(info,controls,node('strong',p.available?money(Math.round(p.line_cents*1.2))+' с ДДС':'—'));root.append(row);
    }
    for(const [label,value] of [['Стойност без ДДС',cart.subtotal_cents],['ДДС 20%',cart.vat_cents],['Общо за продуктите с ДДС',cart.total_cents]]){const line=node('div',undefined,'sum-line');line.append(node('span',label),node('strong',money(value)));summary.append(line);}
    summary.append(node('p','Доставката не е включена. Цената и срокът се потвърждават с вас преди изпращане.','muted'));
    syncCheckout();
  }
  if(form)form.addEventListener('submit',async event=>{
    event.preventDefault();if(submitting||pendingMutations>0||!cart?.can_checkout||!cart?.items?.length||!form.reportValidity())return;
    submitting=true;const button=form.querySelector('[type=submit]');button.disabled=true;button.textContent='Изпращане…';
    root.querySelectorAll('button,input').forEach(e=>e.disabled=true);
    try {
      const data=Object.fromEntries(new FormData(form));
      data.acknowledge=form.elements.acknowledge.checked;data.checkout_key=cart.checkout_key;data.revision=cart.revision;
      if(!payment)throw Error('invalid_payment_method');
      Object.assign(data,payment.payload());
      payment.lock(true);
      const receipt=await request('api/checkout.php',data,data.financingMonths?40000:20000);
      window.PDGTrackOrder?.(receipt.order_number);
      form.reset();payment?.reset(true);form.hidden=true;root.replaceChildren();summary.replaceChildren();
  
      const confirmation=node('section',undefined,'order-success');confirmation.setAttribute('tabindex','-1');
      confirmation.append(node('h1','Поръчката е приета'),node('p','Номер: '+receipt.order_number),node('p','Продукти с ДДС: '+money(receipt.total_cents)),node('p','Запазете номера. Ще се свържем с вас за наличност, доставка и избрания начин на плащане. На този етап не е извършено плащане.'));
      if(data.payment_method==='bank_transfer')confirmation.append(node('p','Избран банков превод. Ще получите данни за превод след потвърждение.'));
      if(data.payment_method==='cash_on_delivery')confirmation.append(node('p','Избрано плащане при получаване.'));
      const back=node('a','Продължи пазаруването','button');back.href='catalog.html';confirmation.append(back);root.append(confirmation);confirmation.focus();setStatus('');
      cart={...cart,items:[],can_checkout:false};updateBadge();
      if (receipt.financing?.redirect) {
        confirmation.append(node('p','Прехвърляне към UniCredit…'));
        window.PDGPostToBank(receipt.financing.redirect);
      } else if (receipt.financing?.review) {
        confirmation.append(node('p','Заявката към UniCredit изисква проверка от търговеца.'));
      }
    } catch(e) {
      setStatus(errors[e.message]||'Не успяхме да потвърдим поръчката. Опитайте отново.');
      if(e.message==='cart_changed'){try{await refresh();render();}catch(_){}}
    } finally {
      submitting=false;payment?.lock(false);syncCheckout();button.textContent=dataButtonLabel();root.querySelectorAll('button,input').forEach(e=>e.disabled=false);
    }
  });
  refresh().then(render).catch(()=>{});
})();
