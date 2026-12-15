(() => {
  'use strict';
  const $=id=>document.getElementById(id),node=(tag,text)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;return e;};
  const labels={new:'Нова',confirmed:'Потвърдена',processing:'Подготвя се',shipped:'Изпратена',completed:'Приключена',cancelled:'Отказана'};
  const money=c=>(Number(c)/100).toLocaleString('bg-BG',{style:'currency',currency:'EUR'});
  let csrf='',page=1,current=null;
  async function req(url,data){const options={cache:'no-store',credentials:'same-origin'};if(data){options.method='POST';options.headers={'Content-Type':'application/json','X-CSRF-Token':csrf};options.body=JSON.stringify(data);}const r=await fetch(url,options),d=await r.json();if(!r.ok)throw Error(d.error);return d;}
  function error(e){if(e.message==='financing_contract_required'){$('status').textContent='Обнови банковия статус. Изпращането изисква сключен договор.';return;}$('status').textContent=['authentication_required','forbidden','session_expired'].includes(e.message)?'Необходим е администраторски вход. Влезте от страницата за вход.':'Неуспешна операция. Опитайте отново.';}
  function showOpsAvailability(input, target, request) {
    let version = 0;
    let monthCache;
    async function update() {
      const current = ++version;
      const day = input.value.slice(0, 10);
      const month = (day || new Intl.DateTimeFormat('sv-SE', {timeZone:'Europe/Sofia'}).format(new Date())).slice(0, 7);
      target.textContent = 'Проверка на заетостта в OPS…';
      try {
        if (monthCache?.month !== month || monthCache.expires < Date.now()) {
          monthCache = {month, expires:Date.now() + 15000, data:request(month)};
        }
        const {slots} = await monthCache.data;
        if (current !== version) return;
        if (!Array.isArray(slots)) throw Error('OPS');
        const times = slots.filter(slot => slot.date === day && slot.time).map(slot => slot.time);
        const untimed = slots.some(slot => slot.date === day && !slot.time);
        const days = [...new Set(slots.map(slot => Number(slot.date.slice(-2))))];
        const selectedTime = input.value.slice(11, 16);
        const dayStatus = !day ? '' : times.length || untimed
          ? (selectedTime && times.includes(selectedTime) ? 'Избраният час е зает. ' : '') +
            (times.length ? 'Заети часове: ' + times.join(', ') + '. ' : '') +
            (untimed ? 'Има и ангажимент без зададен час. ' : '')
          : 'Няма записани ангажименти за избраната дата. ';
        target.textContent = dayStatus + (days.length
          ? 'Дати с ангажименти през месеца: ' + days.join(', ') + '.'
          : 'Няма записани ангажименти през месеца.');
      } catch {
        if (current === version) {
          monthCache = undefined;
          target.textContent = 'Заетостта в OPS временно е недостъпна.';
        }
      }
    }
    input.addEventListener('focus', update);
    input.addEventListener('input', update);
  }
  async function open(id){
    const data=await req('api/admin-orders.php?id='+id);if(current!==id)return;
    const o=data.order,root=$('detail');root.replaceChildren(node('h2',o.order_number));
    for(const text of [o.customer_name,'Имейл: '+o.email,'Телефон: '+o.phone,'Адрес: '+o.city+', '+o.address,'Бележка: '+(o.notes||'—'),'Създадена: '+o.created_at+' (сървърно време)'])root.append(node('p',text));
    for(const p of data.items){const row=node('div');row.className='order-item';row.append(node('strong',p.name),node('p',p.code+' · '+p.quantity+' × '+money(p.unit_cents)+' без ДДС'),node('p',money(p.line_cents)+' без ДДС'));root.append(row);}
    root.append(node('p','Без ДДС: '+money(o.subtotal_cents)),node('p','ДДС: '+money(o.vat_cents)),node('strong','Продукти с ДДС: '+money(o.total_cents)),node('p','Доставката и плащането се уточняват с клиента.'));
    if(data.financing){
      const f=data.financing;
      const bankStatus=node('p','UniCredit '+f.bank_order_no+' · '+(f.message||f.status));
      bankStatus.setAttribute('role','status');
      const refreshBank=node('button','Обнови статуса от UniCredit');refreshBank.type='button';
      refreshBank.onclick=async()=>{
        refreshBank.disabled=true;
        try{
          const reply=await req('api/admin-orders.php',{id:Number(id),refreshFinancing:true});
          bankStatus.textContent='UniCredit · '+reply.status+' · '+reply.message;
        }catch{bankStatus.textContent='Статусът в UniCredit е недостъпен.';}
        finally{refreshBank.disabled=false;}
      };
      const uploads=node('fieldset');
      uploads.hidden=f.status!=='60'||!!f.invoice_state;
      const fields=[['Номер на фактура','text'],['Фактура (PDF)','file'],['Фактура за аванс (ако има)','file']]
        .map(([text,type])=>{
          const label=node('label',text+' '),input=node('input');input.type=type;
          if(type==='file')input.accept='.pdf';else input.maxLength=255;
          label.append(input);uploads.append(label);return input;
        });
      const send=node('button','Изпрати фактура към UniCredit');send.type='button';
      uploads.append(send);
      const refresh=refreshBank.onclick;
      refreshBank.onclick=async()=>{
        await refresh();
        uploads.hidden=!bankStatus.textContent.startsWith('UniCredit · 60 ·')||!!f.invoice_state;
      };
      async function encodeInvoice(file){
        if(!file||file.size>2097152)throw Error('Избери PDF файл до 2 MB.');
        const bytes=new Uint8Array(await file.arrayBuffer());let binary='';
        for(let offset=0;offset<bytes.length;offset+=16384)binary+=String.fromCharCode(...bytes.subarray(offset,offset+16384));
        return {fileName:file.name,fileContent:btoa(binary)};
      }
      send.onclick=async()=>{
        const [number,invoice,advance]=fields;
        if(!number.value.trim()){bankStatus.textContent='Въведи номер на фактура.';return;}
        send.disabled=true;
        try{
          const payload={id:Number(id),invoiceNo:number.value.trim(),invoiceFile:await encodeInvoice(invoice.files[0])};
          if(advance.files[0])payload.initialPaymentInvoiceFile=await encodeInvoice(advance.files[0]);
          await req('api/admin-financing-invoice.php',payload);
          f.invoice_state='sent';uploads.hidden=true;
          bankStatus.textContent='Фактурата е приета за обработка от UniCredit.';
        }catch(error){
          bankStatus.textContent=({
            invalid_invoice:'Избери валидна PDF фактура до 2 MB.',
            invoice_too_large:'Файловете надвишават допустимия размер.',
            contract_required:'Договорът трябва да е сключен и да чака фактура.',
            invoice_review_required:'Провери приемането на фактурата в UniCredit.',
            financing_unavailable:'Услугата временно е недостъпна.',
          })[error.message]||error.message;
        }finally{send.disabled=false;}
      };
      if(f.invoice_state)bankStatus.textContent+=' · Фактура: '+
        ({sent:'изпратена',pending:'в обработка',review:'провери в UniCredit'}[f.invoice_state]);
      root.append(bankStatus,refreshBank,uploads);
    }
    const label=node('label','Статус '),select=node('select');select.setAttribute('aria-label','Статус на поръчката');for(const [key,text] of Object.entries(labels)){const option=new Option(text,key);select.add(option);}select.value=o.status;label.append(select);const save=node('button','Запази статуса');save.type='button';
    save.onclick=async()=>{save.disabled=true;try{const result=await req('api/admin-orders.php',{id:Number(id),status:select.value});$('status').textContent=result.warranty==='sent'?'Гаранционната карта е приета за изпращане.':result.warranty==='review'?'Гаранционната карта изисква проверка преди повторно изпращане.':result.warranty==='pending'?'Статусът е запазен. Гаранционната карта още не е изпратена.':'Статусът е запазен.';await list();}catch(e){error(e);}finally{save.disabled=false;}};
    const actions=node('div');actions.className='actions';actions.append(label,save);root.append(actions);
    if(o.status!=='cancelled'){
      const dateLabel=node('label','Дата и час за монтаж '),at=node('input');
      at.type='datetime-local';at.value=o.installation_at||'';dateLabel.append(at);
      const schedule=node('button','Запази монтажа');schedule.type='button';
      schedule.onclick=async()=>{if(!at.value){$('status').textContent='Въведи дата и час за монтаж.';return;}
        schedule.disabled=true;try{await req('api/admin-orders.php',{id:Number(id),installationAt:at.value});$('status').textContent='Монтажът е насрочен.';}
        catch(e){error(e);}finally{schedule.disabled=false;}
      };
      const availability=node('p');
      availability.setAttribute('role','status');
      if (data.installationAvailability === true) {
        showOpsAvailability(at, availability, month => req('api/admin-orders.php?installationMonth='+month));
      }
      root.append(dateLabel,availability,schedule);
    }
  }
  async function list(){const data=await req('api/admin-orders.php?page='+page);$('orders').replaceChildren();for(const o of data.orders){const b=node('button');b.type='button';b.append(node('strong',(o.order_number.startsWith('PDG-Q-')?'Бърза поръчка · ':'')+o.order_number),node('div',o.customer_name),node('div',money(o.total_cents)+' · '+labels[o.status]),node('small',o.created_at));b.onclick=()=>{current=Number(o.id);open(current).catch(error);};$('orders').append(b);}if(!data.orders.length)$('orders').append(node('p','Все още няма поръчки.'));$('page').textContent='Страница '+page+' · '+data.total+' поръчки';$('prev').disabled=page<=1;$('next').disabled=page*30>=data.total;}
  const financeCheck=node('button','Провери UniCredit в тестова среда');
  financeCheck.type='button';
  const financeStatus=node('p');
  financeStatus.setAttribute('role','status');
  const financeSetup=node('details');
  const financeForm=node('form');
  const user=node('input');user.name='user';user.required=true;user.maxLength=160;user.autocomplete='off';
  const pass=node('input');pass.name='pass';pass.type='password';pass.required=true;pass.maxLength=200;pass.autocomplete='off';
  const userLabel=node('label','Тестов SUOS потребител');userLabel.append(user);
  const passLabel=node('label','Тестова SUOS парола');passLabel.append(pass);
  const verify=node('button','Провери връзката с UniCredit');verify.type='submit';
  financeForm.append(userLabel,passLabel,verify);
  financeSetup.append(node('summary','Настройки на UniCredit · тестова връзка'),
    node('p','Въведете данните за SUOS API. Използват се само за тази проверка.'),financeForm);
  $('reload').after(financeSetup,financeCheck,financeStatus);
  financeForm.onsubmit=async event=>{
    event.preventDefault();
    verify.disabled=true;
    financeStatus.textContent='Проверка…';
    try {
      const {products}=await req('api/admin-financing.php',{user:user.value,pass:pass.value});
      financeStatus.textContent=products.map(item=>item.code+' · '+(item.status==='ready'?'Връзката работи':'Проверете достъпа и кода')).join(' | ');
    }catch(error){
      financeStatus.textContent=error.message==='client_certificate_required'
        ?'Липсва клиентски сертификат за теста.':'Тестовата връзка не беше потвърдена.';
    }finally{pass.value='';verify.disabled=false;}
  };
  financeCheck.onclick=async()=>{
    financeCheck.disabled=true;
    financeStatus.textContent='Проверка…';
    try {
      const {products}=await req('api/admin-financing.php');
      financeStatus.textContent=products.map(({code,status,terms})=>code+' · '+(
        status==='ready'?terms.map(term=>term.months).join(', ')+' мес.':
        status==='disabled'?'Тестовата среда е изключена':'Няма достъпни условия')).join(' | ');
    }catch{financeStatus.textContent='Проверката е неуспешна.';}
    finally{financeCheck.disabled=false;}
  };
  $('reload').onclick=()=>list().catch(error);$('prev').onclick=()=>{page=Math.max(1,page-1);list().catch(error);};$('next').onclick=()=>{page++;list().catch(error);};
  (async()=>{try{const s=await req('api/account-draft.php?action=session');if(s.user?.role!=='admin'){const a=node('a','Вход в профила');a.href='auth.html';$('status').replaceChildren(node('span','Необходим е администраторски вход. '),a);return;}csrf=s.csrf;await list();$('orders-app').hidden=false;const wanted=Number(new URLSearchParams(location.search).get('order_id'));if(Number.isSafeInteger(wanted)&&wanted>0){current=wanted;await open(wanted);}$('status').textContent='Поръчките се записват в базата на магазина.';}catch(e){error(e);}})();
})();
