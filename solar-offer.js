(() => {
  'use strict';
  const $=id=>document.getElementById(id),core=window.PDGSolarOfferCore;
  if(core?.quoteVersion!=='20261108-costs-4'){const notice=document.createElement('p');notice.className='note';notice.textContent='Заредена е стара версия на изчисленията. Обновете страницата, за да изчислите офертата.';$('solar-offer-settings').prepend(notice);$('offer-generate').disabled=true;return;}
  function projectNavigation(){
    const nav=document.querySelector('.studio-project-nav');if(!nav)return;
    const existing=[...nav.querySelectorAll('button')],byPart=part=>existing.find(b=>b.dataset.part===part),byText=text=>existing.find(b=>b.textContent.trim().startsWith(text));
    let construction=byPart('construction')||byText('Монтажна конструкция');
    if(!construction){construction=document.createElement('button');construction.type='button';construction.onclick=()=>{const button=$('menu-construction');if(button)button.click();else{$('preview-advanced')?.click();const target=$('mountSection');if(target){const details=target.closest('details');if(details)details.open=true;target.scrollIntoView({block:'start'});}}};}
    const labour=document.createElement('button');labour.type='button';labour.onclick=()=>{const target=$('offer-install-settings');if(!target)return;const dialog=target.closest('dialog');if(dialog&&!dialog.open)dialog.showModal();target.scrollIntoView({block:'start'});};
    const entries=[['roof','Покрив',byPart('roof')],['construction','Конструкция',construction],['panel','Соларни панели',byPart('panel')],['inverter','Инвертор',byPart('inverter')],['battery','Батерия',byPart('battery')],['charger','Зарядна станция',byPart('charger')||byText('Зарядни станции')],['cables','Кабели и аксесоари',byPart('cables')||byText('Кабели и аксесоари')],['labour','Труд и материали',labour]];
    const ordered=[];for(const [part,label,button]of entries){if(!button)continue;button.dataset.part=part;const arrow=document.createElement('span');arrow.textContent='›';button.replaceChildren(document.createTextNode(label+' '),arrow);ordered.push(button);}nav.replaceChildren(...ordered);
    new MutationObserver(records=>{for(const record of records)for(const node of record.addedNodes)if(node.nodeType===1&&node.matches('button')&&node.dataset.part!=='construction'&&node.textContent.trim().startsWith('Монтажна конструкция'))node.remove();}).observe(nav,{childList:true});
    nav.addEventListener('click',event=>{const active=event.target.closest('button');if(active&&nav.contains(active))for(const button of nav.querySelectorAll('button'))button.setAttribute('aria-pressed',String(button===active));});
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',projectNavigation);else queueMicrotask(projectNavigation);
  const ids=['client','site','inverter','inverterName','inverterKw','inverterQty','inverterPrice','panelPrice','mountPrice','installPrice','installMode','installPanelsPrice','installInverterPrice','installBatteryPrice','installCentsPerW','materialsPrice','loss','yieldMode','manualYield','minTemperature'];
  let products=[],generation=0,ready=false,electricalSpec=null,specSequence=0,restoredProduct='';
  const field=id=>$('offer-'+id);
  const labour=document.createElement('fieldset');labour.id='offer-install-settings';
  labour.style.cssText='margin:14px 0;padding:10px;border:1px solid #d5dfef;border-radius:8px';
  labour.innerHTML='<legend>Монтаж</legend><label for="offer-installMode">Начин на ценообразуване</label><select id="offer-installMode"><option value="detailed">По отделни дейности</option><option value="perW">Общ монтаж — евроцента/W</option><option value="total">Общ монтаж — фиксирана сума</option></select><div id="offer-install-detailed"><label for="offer-installPanelsPrice">Конструкция и панели (€ без ДДС)</label><input id="offer-installPanelsPrice" type="number" min="0" max="100000000" step="0.01" placeholder="Ръчна обща цена"><label for="offer-installInverterPrice">Монтаж на инвертор (€ без ДДС)</label><input id="offer-installInverterPrice" type="number" min="0" max="100000000" step="0.01" placeholder="Ръчна обща цена"><label for="offer-installBatteryPrice">Монтаж на батерии (€ без ДДС)</label><input id="offer-installBatteryPrice" type="number" min="0" max="100000000" step="0.01" placeholder="Ръчна обща цена"></div><div id="offer-install-perW"><label for="offer-installCentsPerW">Общ монтаж (евроцента/W, без ДДС)</label><input id="offer-installCentsPerW" type="number" min="0" max="100000000" step="any" placeholder="Например 8"><p class="note">Ставката включва всички монтажни дейности и се умножава по общата DC мощност на панелите. Пример: 8 евроцента/W × 10 000 W = 800 € без ДДС.</p></div><div id="offer-install-total"><label for="offer-installPrice">Общ монтаж (€ без ДДС)</label></div><p class="note">Въведете 0 за дейност, която не се начислява. Само избраният начин се включва в офертата.</p>';
  const oldLabel=document.querySelector('label[for="offer-installPrice"]');oldLabel.before(labour);oldLabel.remove();
  $('offer-install-total').append(field('installPrice'));
  const materials=document.createElement('fieldset');materials.style.cssText=labour.style.cssText;materials.innerHTML='<legend>Останали материали</legend><label for="offer-materialsPrice">Обща цена (€ без ДДС)</label><input id="offer-materialsPrice" type="number" min="0" max="100000000" step="0.01" placeholder="Ръчна обща цена"><p class="note">Допълнителни материали извън вече избраните артикули в проекта.</p>';labour.after(materials);
  function installControls(){for(const mode of ['detailed','perW','total']){const group=$('offer-install-'+mode);group.hidden=field('installMode').value!==mode;for(const input of group.querySelectorAll('input'))input.disabled=group.hidden;}}
  field('installMode').addEventListener('change',installControls);installControls();
  function settings(){const data={};for(const id of ids)data[id]=field(id).value;return data;}
  function restore(data){
    if(!data||typeof data!=='object')data={};
    for(const id of ['installPanelsPrice','installInverterPrice','installBatteryPrice','installCentsPerW','materialsPrice','installPrice'])field(id).value='';
    field('installMode').value=['detailed','perW','total'].includes(data.installMode)?data.installMode:typeof data.installPrice==='string'&&data.installPrice!==''?'total':'detailed';
    if(!data.installMode&&typeof data.installPrice==='string'&&data.installPrice!=='')field('materialsPrice').value='0';
    for(const id of ids)if(typeof data[id]==='string')field(id).value=data[id].slice(0,500);
    if(!['detailed','perW','total'].includes(field('installMode').value))field('installMode').value='detailed';
    installControls();
    restoredProduct=typeof data.inverter==='string'?data.inverter:'';
    if(restoredProduct)field('inverterPrice').value='';
    if(products.length)loadElectrical(false);
    else{
      electricalSpec=null;specSequence++;
      field('inverterName').readOnly=field('inverterPrice').readOnly=Boolean(restoredProduct);
      field('inverterKw').readOnly=false;
    }
    invalidate();
  }
  window.PDGSolarOffer={settings,restore};
  function invalidate(){generation++;ready=false;$('offer-print').disabled=$('offer-download').disabled=true;if($('solarOfferDialog').open)$('offer-progress').textContent='Проектът е променен. Затворете офертата и я генерирайте отново.';previewStrings();}
  function previewStrings(){
    const box=$('offer-string-status');if(!box||!window.PDGSolarProject)return;
    const plan=core.stringPlan(window.PDGSolarProject.snapshot(),electricalSpec,field('minTemperature').value);
    box.replaceChildren();
    if(!electricalSpec?.limit){box.textContent=electricalSpec?.errors?.join(' ')||'Изберете каталожен инвертор с характеристика „Брой фази“. За ръчно въведен модел няма автоматично потвърден лимит.';return;}
    box.append(text('p',(electricalSpec.phase===1?'Монофазен':'Трифазен')+' инвертор · лимит '+electricalSpec.limit+' V на стринг (правило PDG: '+electricalSpec.policyLimit+' V).'));
    for(const r of plan.rows)box.append(text('p','Скат '+r.roof+' · '+r.power+' Wp: максимум '+r.maxPanels+' панела в серия, Voc при '+plan.temperature+'°C = '+number(r.coldVoc,2)+' V/панел. Предложение: '+r.strings.join(' + ')+' панела в отделни стрингове.'));
    for(const error of plan.errors)box.append(text('p',error));
    if(!plan.rows.length&&!plan.errors.length)box.append(text('p','Поставете панели с попълнени Voc и температурен коефициент.'));
    box.append(text('p','Ограничение по максимално напрежение. Броят MPPT/входове, токовете и минималното работно напрежение изискват отделна проверка.'));
  }
  const catalogPrice=p=>p?.price!==null&&p?.price!==undefined&&Number(p.price)>=0?String(p.price):'';
  const priceLabel=p=>catalogPrice(p)?Number(p.price).toLocaleString('bg-BG',{style:'currency',currency:'EUR'})+' без ДДС':'Цена по запитване';
  async function loadElectrical(setValues=true){
    const p=products.find(p=>String(p.id)===field('inverter').value),sequence=++specSequence;electricalSpec=null;
    field('inverterName').readOnly=field('inverterPrice').readOnly=Boolean(p);
    if(!p){field('inverterKw').readOnly=false;if(setValues)field('inverterPrice').value='';invalidate();return;}
    field('inverterName').value=p.name;
    field('inverterPrice').value=catalogPrice(p);
    const wasAutoPower=field('inverterKw').readOnly;
    if(setValues){field('inverterKw').value='';field('inverterKw').readOnly=false;}
    $('offer-inverter-status').textContent='Зареждане на характеристиките на '+p.name+'…';invalidate();
    try{
      const r=await fetch('api/product-details.php?id='+encodeURIComponent(p.id),{cache:'no-store'});if(!r.ok)throw Error();const data=await r.json();
      if(sequence!==specSequence||String(p.id)!==field('inverter').value)return;
      if(!data.product||String(data.product.id)!==String(p.id))throw Error();
      p.price=data.product.price;
      field('inverterPrice').value=catalogPrice(p);
      field('inverter').selectedOptions[0].textContent=p.brand+' · '+p.name+' · '+priceLabel(p);
      electricalSpec=core.electrical(data.fields);electricalSpec.productId=Number(p.id);
      if(electricalSpec.acPowerKw){field('inverterKw').value=String(electricalSpec.acPowerKw);field('inverterKw').readOnly=true;}
      else{field('inverterKw').readOnly=false;if(wasAutoPower)field('inverterKw').value='';}
      $('offer-inverter-status').textContent=electricalSpec.errors.length?electricalSpec.errors.join(' '):'Фазността, DC лимитът'+(electricalSpec.acPowerKw?' и AC мощността са заредени':' са прочетени')+' от техническите спецификации на артикула.';
    }catch(e){if(sequence!==specSequence)return;field('inverterPrice').value='';electricalSpec={errors:['Характеристиките на инвертора не могат да се заредят.']};$('offer-inverter-status').textContent=electricalSpec.errors[0];}
    invalidate();
  }
  window.addEventListener('pdg-solar-change',invalidate);
  $('solar-offer-settings').addEventListener('input',invalidate);
  $('solar-offer-settings').addEventListener('change',invalidate);
  $('offer-apply-tilt').onclick=()=>{const input=$('offer-roof-tilt');if(!input.reportValidity())return;const module=$('offer-module-tilt');if(!module.reportValidity())return;window.PDGSolarProject.setTilt(Number(input.value),module.value===''?null:Number(module.value));};
  $('offer-inverter').onchange=()=>loadElectrical(true);
  fetch('api/products.php',{cache:'no-store'}).then(r=>{if(!r.ok)throw Error();return r.json();}).then(d=>{
    products=d.products.filter(p=>/инвертор|inverter/i.test(p.category));
    for(const p of products){const o=new Option(p.brand+' · '+p.name+' · '+priceLabel(p),p.id);$('offer-inverter').add(o);}
    $('offer-inverter-status').textContent=products.length+' инвертора от магазина. Може да въведете и друг модел.';
    if(restoredProduct){field('inverter').value=restoredProduct;loadElectrical(false);}
  }).catch(()=>{loadElectrical(false);$('offer-inverter-status').textContent='Каталогът временно не се зарежда. Може да въведете модела и цената ръчно.';});
  const text=(tag,value,cls)=>{const e=document.createElement(tag);e.textContent=value;if(cls)e.className=cls;return e;};
  const number=(v,d=1)=>Number(v).toLocaleString('bg-BG',{maximumFractionDigits:d});
  const money=cents=>(cents/100).toLocaleString('bg-BG',{style:'currency',currency:'EUR'});
  function table(headers,rows){const t=document.createElement('table'),head=document.createElement('thead'),tr=document.createElement('tr'),body=document.createElement('tbody');for(const h of headers)tr.append(text('th',h));head.append(tr);for(const row of rows){const tr=document.createElement('tr');for(const v of row)tr.append(text('td',v));body.append(tr);}t.append(head,body);return t;}
  function modelName(group){const names={jinko440:'Jinko Tiger Neo JKM440N-54HL4R-B',longi435:'LONGi Hi-MO X6 LR5-54HTH-435M',custom:'Панел с ръчно въведени параметри'};return (names[group.model]||group.model)+' · '+group.power+' Wp';}
  async function forecast(roof,loss){
    const params=new URLSearchParams({lat:roof.latitude.toFixed(4),lon:roof.longitude.toFixed(4),angle:String(roof.moduleTilt),azimuth:String(roof.azimuth),loss:String(loss)});
    const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),35000);
    try{const r=await fetch('api/solar-yield.php?'+params,{cache:'no-store',signal:controller.signal});if(!r.ok)throw Error();const d=await r.json();if(!(d.annual_kwh_per_kwp>0))throw Error();return {...d,kwh:d.annual_kwh_per_kwp*roof.kwp};}finally{clearTimeout(timer);}
  }
  const currentSolarId=()=>Number(new URL(location.href).searchParams.get('project'));
  let solarId=currentSolarId();
  const selectedBoards=new Map();
  async function boardPrices(){
    const response=await fetch('api/electric-board.php?prices=1&solar='+solarId,{cache:'no-store'});
    if(!response.ok)throw Error('Грешка при зареждане на свързаните табла.');
    return (await response.json()).boards;
  }
  if(!new URL(location.href).searchParams.has("support")){
    const box=document.createElement('fieldset');
    const heading=document.createElement('legend');
    heading.textContent='Electric CAD · обща оферта';
    const refresh=document.createElement('button');
    refresh.type='button';
    refresh.textContent='Покажи свързаните табла';
    const list=document.createElement('div');
    refresh.onclick=async()=>{
      solarId=currentSolarId();
      if(!Number.isSafeInteger(solarId)||solarId<1){
        selectedBoards.clear();
        list.textContent='Първо запази соларния проект в акаунта.';
        return;
      }
      refresh.disabled=true;
      selectedBoards.clear();
      invalidate();
      list.textContent='Зареждане…';
      try{
        const boards=await boardPrices();
        list.textContent=boards.length?'Текущи каталожни цени без ДДС. Включи само непокрити разходи. Посочи вече включените материали без ДДС за всяко табло. Трудът се задава в монтажа на Solar CAD.':'Няма присъединени табла.';
        for(const board of boards){
          const line=document.createElement('p');
          const label=document.createElement('label');
          const check=document.createElement('input');
          check.type='checkbox';
          const credit=document.createElement('input');
          credit.type='number';credit.step='0.01';credit.min='0';credit.value='0';
          credit.disabled=true;
          credit.setAttribute('aria-label','Включена сума без ДДС за '+board.number);
          const amount=board.materialsCents;
          if(amount!==null)credit.max=String(amount/100);
          label.append(check,' '+board.number+' · '+board.name+' · рев. '+board.revision+
            (board.newer?' (има нова версия)':'')+' · '+(amount===null?'По запитване':money(amount)));
          check.onchange=()=>{
            credit.disabled=!check.checked||amount===null;
            if(check.checked)selectedBoards.set(board.id,{board,credit});
            else selectedBoards.delete(board.id);
            invalidate();
          };
          credit.oninput=invalidate;
          line.append(label,' Вече включени € ',credit);
          list.append(line);
        }
      }catch(error){list.textContent=error.message;}
      finally{refresh.disabled=false;}
    };
    box.append(heading,refresh,list);
    $('solar-offer-settings').append(box);
  }
  async function includeBoards(prices){
    if(currentSolarId()!==solarId)throw Error('Проектът е сменен. Зареди отново таблата.');
    const selected=[...selectedBoards.values()];
    const current=await boardPrices();
    if(currentSolarId()!==solarId)throw Error('Проектът е сменен. Зареди отново таблата.');
    let deductions=0;
    const original=prices.subtotal;
    for(const {board,credit} of selected){
      const live=current.find(b=>b.id===board.id);
      if(!live||live.revision!==board.revision||live.materialsCents!==board.materialsCents)
        throw Error('Табло или цена е променена. Зареди отново свързаните табла.');
      const amount=live.materialsCents;
      const name=live.number+' · рев. '+live.revision+' · материали';
      prices.rows.push({name,qty:1,unit:amount,total:amount});
      if(amount===null){prices.complete=false;continue;}
      if(!credit.checkValidity())throw Error('Провери приспадането за '+live.number);
      const deduction=Math.round(Number(credit.value)*100);
      deductions+=deduction;
      if(deductions>original)throw Error('Приспаданията надвишават стойността на соларната система.');
      if(deduction)prices.rows.push({name:'Вече включено · '+live.number,qty:1,unit:-deduction,total:-deduction});
      prices.subtotal+=amount-deduction;
    }
    prices.vat=Math.round(prices.subtotal*0.2);
    prices.total=prices.subtotal+prices.vat;
  }
  $('offer-generate').onclick=async()=>{
    // Re-read product characteristics so administrative edits cannot leave stale voltage limits.
    const generate=$('offer-generate');if(generate.disabled)return;generate.disabled=true;try{if(field('inverter').value)await loadElectrical(false);}finally{generate.disabled=false;}
    const controls=[...$('solar-offer-settings').querySelectorAll('input')];if(controls.some(e=>!e.reportValidity()))return;
    let summary,prices,s,strings;
    try{
      s=settings();summary=core.project(window.PDGSolarProject.snapshot());
      if(!summary.count)throw Error('Поставете панели в проекта, преди да генерирате оферта.');
      if(!s.inverterName.trim()||!(Number(s.inverterKw)>0))throw Error('Изберете инвертор и въведете неговата номинална AC мощност.');
      if(s.yieldMode==='manual'&&!(Number(s.manualYield)>0))throw Error('Въведете специфичен годишен добив за ръчната оценка.');
      if(summary.roofs.filter(r=>r.count).length>20)throw Error('Офертата поддържа до 20 ската с панели.');
      prices=core.costs(summary,s);
      if(selectedBoards.size){
        const version=++generation;
        await includeBoards(prices);
        if(version!==generation)return;
      }
      if(prices.rows.some(r=>r.name==='Монтаж и останали материали')||!prices.rows.some(r=>r.name==='Останали материали'))throw Error('Изчисленията са от стара версия. Обновете страницата и генерирайте офертата отново.');
      if(s.installMode==='perW'&&s.installCentsPerW!==''&&prices.rows.find(r=>r.name==='Монтаж — общо по мощност')?.total!==Math.round(summary.kwp*1000*Number(s.installCentsPerW)))throw Error('Несъответствие в изчислението на монтажа. Обновете страницата.');
      strings=core.stringPlan(window.PDGSolarProject.snapshot(),electricalSpec,s.minTemperature);
    }catch(e){$('offer-inverter-status').textContent=e.message;return;}
    const run=++generation;ready=false;$('offer-print').disabled=$('offer-download').disabled=true;
    const dialog=$('solarOfferDialog'),report=$('solar-offer-report');report.replaceChildren();dialog.showModal();
    $('offer-progress').textContent='Подготовка на офертата и прогнозния добив…';
    report.append(text('p','PDG Solar CAD · PDG Systems'),text('h1','Предварителна оферта за фотоволтаична система'),text('p','Дата: '+new Date().toLocaleDateString('bg-BG')));
    if(s.client)report.append(text('p','Клиент: '+s.client));if(s.site)report.append(text('p','Обект: '+s.site));
    report.append(text('p',summary.count+' панела · '+number(summary.kwp,2)+' kWp DC · '+s.inverterQty+' × '+s.inverterName,'offer-summary'));
    report.append(text('h2','Панели и инвертор'),table(['Компонент','Брой','Мощност'],[...summary.groups.map(g=>[modelName(g),String(g.count),number(g.count*g.power/1000,2)+' kWp']),[s.inverterName,s.inverterQty,number(s.inverterKw,2)+' kW AC / бр.']]));
    report.append(text('p','Обща AC мощност: '+number(Number(s.inverterKw)*Number(s.inverterQty),2)+' kW. Съотношение DC/AC: '+number(summary.kwp/(Number(s.inverterKw)*Number(s.inverterQty)),2)+'. Изборът на инвертор подлежи на проверка на стрингове, напрежения и токове по техническия лист.','offer-fine'));
    report.append(text('h2','Ограничение на напрежението и стрингове'));
    if(electricalSpec?.limit)report.append(text('p',(electricalSpec.phase===1?'Монофазен':'Трифазен')+' инвертор. Лимит PDG: '+electricalSpec.policyLimit+' V; приложен лимит: '+electricalSpec.limit+' V/стринг. Фазност и допълнителни ограничения: характеристики на артикул №'+electricalSpec.productId+'.'));
    if(strings.rows.length)report.append(table(['Скат / панел','Voc при студ','Макс. панели в серия','Предложени стрингове'],strings.rows.map(r=>['Скат '+r.roof+' / '+r.power+' Wp',number(r.coldVoc,2)+' V при '+strings.temperature+'°C',String(r.maxPanels),r.strings.join(' + ')+' панела; най-високо Voc '+number(r.maxStringVoltage,2)+' V'])));
    for(const error of strings.errors)report.append(text('p',error,'offer-pending'));
    if(!strings.valid)report.append(text('p','Проверката на стринговете е непълна. Не е потвърдена електрическа конфигурация.','offer-pending'));
    report.append(text('p','Voc(T) = Voc(STC) × [1 + βVoc/100 × (Tmin − 25°C)]. Ограниченията 400/750 V са проектно правило на PDG, а не максималното напрежение, обявено от производителя. При по-нисък продуктов DC лимит се използва той. Това е предварително разделяне по горна граница на напрежението; не назначава MPPT/входове и не проверява минимални MPPT напрежения, токове или паралелни стрингове. Броят инвертори не увеличава допустимото напрежение на стринг.','offer-fine'));
    report.append(text('h2','Покрив, конструкция и ъгли'),table(['Скат','Панели / kWp','Конструкция','Покрив / панели / азимут'],summary.roofs.map(r=>['Скат '+r.number,r.count+' / '+number(r.kwp,2),r.mounting,r.tilt+'° / '+r.moduleTilt+'° / '+r.azimuth+'°'])));
    report.append(text('p','Наклонът е спрямо хоризонталата. 10° е начална стойност за нов скат и трябва да се съобрази с реалния покрив. Ъгълът на панелите е спрямо хоризонталата; при липса на отделна стойност следва покрива. Азимут: 0° север, 90° изток, 180° юг, 270° запад. Отделният ъгъл на панелите се използва за добива; визуализацията и запълването не моделират повдигането и засенчването между редовете.','offer-fine'));
    if(summary.roofs.some(r=>r.count&&r.mounting==='Не е избрана'))report.append(text('p','За част от скатовете няма избрана конструкция. Запазете конструкцията за всеки скат преди окончателната оферта.','offer-pending'));
    report.append(text('h2','Прогнозен средногодишен добив'));
    const yieldBox=document.createElement('div');report.append(yieldBox);
    report.append(text('h2','Ценова оферта'),table(['Позиция','Количество','Ед. цена без ДДС','Стойност без ДДС'],prices.rows.map(r=>[r.name,r.qtyLabel||String(r.qty),r.unit===null?'По запитване':r.unitLabel||money(r.unit),r.total===null?'По запитване':money(r.total)])));
    report.append(text('p',(prices.complete?'Общо без ДДС: ':'Междинна сума на оценените позиции без ДДС: ')+money(prices.subtotal)),text('p','ДДС 20%: '+money(prices.vat)),text('p',(prices.complete?'Общо с ДДС: ':'Междинна сума с ДДС: ')+money(prices.total),'offer-summary'));
    if(!prices.complete)report.append(text('p','Офертата е с непопълнени цени. Междинната сума не е крайна цена на системата.','offer-pending'));
    report.append(text('p','Предварителна оферта. Каталожните цени и ръчно въведените стойности подлежат на потвърждение от PDG Systems. Доставката не е включена. Конструкцията, отстоянията, електрическата схема и крайната съвместимост се уточняват за конкретния обект.','offer-fine'));
    let forecastResults=null;const active=summary.roofs.filter(r=>r.count);
    if(s.yieldMode==='manual'){
      const kwh=summary.kwp*Number(s.manualYield);yieldBox.append(text('p',number(kwh,0)+' kWh/година · '+number(kwh/1000,2)+' MWh/година','offer-summary'),text('p','Ръчна оценка: '+s.manualYield+' kWh/kWp годишно, въведени от потребителя. Не е изчисление от PVGIS и не моделира отделно ориентацията, наклона и засенчването.','offer-fine'));
    }else{
      const results=[];let next=0;
      async function worker(){while(next<active.length){const i=next++;if(run!==generation)return;try{results[i]=await forecast(active[i],Number(s.loss));}catch(e){results[i]=null;}if(run===generation)$('offer-progress').textContent='Прогноза: обработени '+results.filter(x=>x!==undefined).length+' от '+active.length+' ската.';}}
      await Promise.all([worker(),worker()]);if(run!==generation)return;
      forecastResults=results;yieldBox.append(table(['Скат','Годишен добив','Специфичен добив'],active.map((r,i)=>['Скат '+r.number,results[i]?number(results[i].kwh,0)+' kWh':'Временно недостъпен',results[i]?number(results[i].annual_kwh_per_kwp,0)+' kWh/kWp':'—'])));
      if(results.every(Boolean)){const total=results.reduce((n,r)=>n+r.kwh,0);yieldBox.prepend(text('p',number(total,0)+' kWh/година · '+number(total/1000,2)+' MWh/година','offer-summary'));}
      else yieldBox.prepend(text('p','Няма пълна прогноза за всички скатове. Опитайте отново или изберете ръчна оценка.','offer-pending'));
      const sources=[...new Set(results.filter(Boolean).map(r=>(r.radiation_database||'PVGIS')+(r.year_min?' · '+r.year_min+'–'+r.year_max:'')))];
      yieldBox.append(text('p','Източник: PVGIS 5.3 / Европейска комисия, JRC. '+sources.join('; ')+'. Загуби: '+s.loss+'%. Кристален силиций, вентилиран монтаж и теренен хоризонт. Не се отчитат локални сенки от комини/дървета, редово засенчване, ограничения по износ и конкретното ограничаване от избрания инвертор. Стойностите са климатична прогноза, а не гаранция за производство.','offer-fine'));
    }
    if(run!==generation)return;window.PDGSolarOfferVisuals?.build({report,summary,s,prices,strings,results:forecastResults});ready=true;$('offer-print').disabled=$('offer-download').disabled=false;$('offer-progress').textContent='Офертата е готова за преглед и печат.';
  };
  $('offer-close').onclick=()=>$('solarOfferDialog').close();
  $('offer-print').onclick=()=>{if(ready)window.print();};
  $('offer-download').onclick=()=>{if(!ready)return;const doc='<!doctype html><html lang="bg"><meta charset="utf-8"><title>Оферта PDG Systems</title><style>body{font:15px/1.6 Arial;color:#183348;max-width:1000px;margin:30px auto;padding:20px}table{width:100%;border-collapse:collapse}td,th{text-align:left;border-bottom:1px solid #ccc;padding:10px;overflow-wrap:anywhere}h1{font-size:27px}.offer-summary{background:#e8f5ef;padding:15px}.offer-pending{color:#885d13}.offer-fine{font-size:12px}@media print{tr{break-inside:avoid}}</style><style>'+ (window.PDGSolarOfferVisuals?.css||'')+'</style>'+$('solar-offer-report').outerHTML+'</html>';const url=URL.createObjectURL(new Blob([doc],{type:'text/html;charset=utf-8'})),a=document.createElement('a');a.href=url;a.download='PDG-Solar-CAD-offer.html';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);};
})();
// The same shop-backed module picker is used by desktop and mobile CAD pages.
(()=>{const script=document.createElement('script');script.src='solar-panel-catalog.js?v=20261108-audit-1';document.head.append(script);})();
(()=>{const script=document.createElement('script');script.src='solar-project-start.js?v=20261124-slopes-1';document.head.append(script);})();

(()=>{const script=document.createElement('script');script.src='solar-inverter-match.js?v=20261108-specs-2';document.head.append(script);})();
