(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const id = new URLSearchParams(location.search).get('id');
  const money = price => Number(price).toLocaleString('bg-BG', {style:'currency',currency:'EUR'});
  function row(label, value) {
    const tr=document.createElement('tr'),th=document.createElement('th'),td=document.createElement('td');
    th.scope='row';th.textContent=label;td.textContent=value;tr.append(th,td);$('specs').append(tr);
  }
  function showShare(name) {
    const target = $('product-share');
    const canonical = document.querySelector('link[rel="canonical"]')?.href;
    const url = canonical && new URL(canonical).pathname === '/product.html'
      ? canonical : 'product.html?id=' + encodeURIComponent(id);
    if (!target || !name || target.firstChild) return;
    const share = window.PDGProductShare?.(name, url);
    if (share) target.append(share);
  }
  function initFinancing(productId, hasPrice) {
    const panel=$('product-unicredit'),button=$('product-unicredit-quote'),result=$('product-unicredit-result');
    const quantity=$('quantity');
    if(!panel||!button||!result)return;
    panel.hidden=false;
    if(!hasPrice) {
      button.hidden=true;
      result.textContent='За покупка на изплащане първо поискайте оферта за този артикул.';
      return;
    }
    quantity.addEventListener('input',()=>{result.textContent='';});
    button.onclick=async()=>{
      if(!quantity.reportValidity())return;
      const units=Number(quantity.value);
      button.disabled=true;
      result.textContent='Изчисляване…';
      try{
        let response=await fetch('api/cart.php',{cache:'no-store'});
        let guest=false;
        if(response.status===401){response=await fetch('api/quick-order.php',{cache:'no-store'});guest=true;}
        if(!response.ok)throw Error();
        const cart=await response.json();
        if((!guest&&!cart.financingPreview)||!cart.csrf)throw Error();
        const reply=await fetch('api/financing-quote.php'+(guest?'?quick=1':''),{method:'POST',
          headers:{'Content-Type':'application/json','X-CSRF-Token':cart.csrf},
          body:JSON.stringify({productId:Number(productId),quantity:units,...(guest?{request_key:cart.request_key}:{})})});
        const offer=await reply.json();
        if(!reply.ok)throw Error();
        if(Number(quantity.value)!==units)return;
        const list=document.createElement('ul');
        for(const term of offer.terms){
          const row=document.createElement('li');
          row.textContent=term.months+' мес. × '+money(term.monthlyCents/100);
          list.append(row);
        }
        result.replaceChildren('Ориентировъчни вноски при 0 € първоначална вноска.',list);
      }catch{if(Number(quantity.value)===units)result.textContent='Условията временно са недостъпни.';}
      finally{button.disabled=false;}
    };
  }
  async function load() {
    if(!id || !/^[1-9][0-9]*$/.test(id)) {$('status').textContent='Невалиден продукт. Изберете артикул от каталога.';return;}
    try {
      const r=await fetch('api/product-details.php?id='+encodeURIComponent(id),{cache:'no-store'});
      if(r.status===404){$('status').textContent='Този продукт вече не се предлага.';return;}
      if(!r.ok)throw Error();
      const data=await r.json(),p=data.product;
      const pricesVisible=data.prices_visible===true;
      document.title=p.name+' – цена и характеристики | PDG Systems';$('name').textContent=p.name;
      $('category').textContent=p.brand+' · '+p.category;$('code').textContent='Код: '+p.code+' · ID: #'+p.id;
      $('enquiry-product-id').defaultValue=String(p.id);
      $('enquiry-product-name').textContent=p.name;
      $('description').textContent=p.description||'';$('description-section').hidden=!p.description;
      $('image-caption').textContent=p.imageCaption||(p.imageUrl?'Изображение на продуктовата серия.':'');
      $('image-caption').hidden=!$('image-caption').textContent;
      $('specs').replaceChildren();
      const renderedPhoto = $('photo').querySelector('img.product-image');
      if (!renderedPhoto || (renderedPhoto.complete && !renderedPhoto.naturalWidth)) {
        $('photo').replaceChildren();
        const imageIndex=Number(p.imageIndex);
        if(p.imageUrl && /^https?:\/\//i.test(p.imageUrl)) {
          const img=document.createElement('img');img.className='product-image';img.src=p.imageUrl;img.alt=p.name;img.referrerPolicy='no-referrer';
          img.onerror=()=>{$('photo').textContent='Снимката временно не е достъпна';};$('photo').append(img);
        } else if(p.imageIndex!==null && Number.isInteger(imageIndex) && imageIndex>=0) {
          const photo=document.createElement('div');photo.className='sprite';photo.style.backgroundPosition=(-150*(imageIndex%10))+'px '+(-150*Math.floor(imageIndex/10))+'px';photo.setAttribute('role','img');photo.setAttribute('aria-label',p.name);$('photo').append(photo);
        } else {$('photo').textContent='Снимка предстои';}
      }
      if(!pricesVisible){
        $('price').textContent='Цена след регистрация';$('buy').hidden=true;
        const links=document.createElement('span');links.style.cssText='display:flex;gap:14px;margin-top:10px';
        for(const [label,mode]of [['Създай акаунт','register'],['Вход','login']]){const a=document.createElement('a');a.textContent=label;a.href='auth.html?next='+encodeURIComponent('product.html?id='+p.id)+(mode==='register'?'&mode=register':'');links.append(a);}$('price').append(links);
      }else if(Number(p.price)>0) {
        $('price').textContent=money(Number(p.price)*1.2)+' с ДДС';$('vat').textContent=money(p.price)+' без ДДС';$('buy').hidden=false;
        window.PDGQuickOrder?.(p);
        const quick = $('quick-order-button');
        const quickSlot = $('product-quick-action');
        if (quick && quickSlot) {
          const hint = quick.nextElementSibling;
          quickSlot.append(quick);
          if (hint?.tagName === 'SMALL') quickSlot.append(hint);
          quickSlot.hidden = false;
        }
        $('add').onclick=async()=>{if(!$('quantity').reportValidity())return;$('add').disabled=true;try{await window.PDGStore.add(p.id,Number($('quantity').value));}catch(e){}finally{$('add').disabled=false;}};
      } else {$('price').textContent='Цена по запитване';}
      if(data.financing_available) initFinancing(p.id, Number(p.price)>0);
      row('Производител',p.brand);row('Категория',p.category);row('Код на продукта',p.code);
      if(p.availability){const op=p.availability;if(op.availability==='unavailable')row('Статус','Не се предлага');if(Number.isInteger(op.lead_days)&&op.lead_days>=0)row('Ориентировъчен срок за доставка',op.lead_days+' дни');}
      const tools=$('product-tools');
      if(tools){
        tools.replaceChildren();
        for(const [label,hash] of [['Сравни','compare'],['Списъци и поръчки','quick-order']]){
          const link=document.createElement('a');
          link.href='shopping-tools.html#'+hash;
          link.textContent=label;
          tools.append(link);
        }
      }
      for(const f of data.fields)if(String(f.value??'').trim()&&!/^CAD\s*:|^дата на проверката|^бележка за версията|^наличност|^срок за доставка/i.test(String(f.label).trim()))row(f.label,f.value);
      showShare(p.name);
      $('empty').hidden=data.fields.length>0;$('status').hidden=true;$('product').hidden=false;
    } catch(e) {if($('product').dataset.serverRendered==='true')return;$('status').textContent='Продуктът временно не може да се зареди. Презаредете страницата, за да опитате отново.';}
  }
  if ($('product').dataset.serverRendered === 'true') showShare($('name').textContent.trim());
  load();
})();
