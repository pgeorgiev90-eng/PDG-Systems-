(()=>{
'use strict';
let requestToken=null,submitted=false,shopPricesConfirmed=false;const dialog=document.createElement('dialog');dialog.id='cadQuote';dialog.innerHTML='<div class="quote-heading"><div><small>PDG SYSTEMS · PDG Electric CAD</small><h2>Прогнозна оферта за материали</h2><p id="quoteProject"></p></div><button id="closeQuote" aria-label="Затвори офертата">✕</button></div><p class="hint">Корпус, поставена апаратура и шини. Цените са без ДДС. Справочните цени са по листата на Schrack от 06.2026, ако няма зададена цена от PDG Systems. Трудът се определя отделно след запитване.</p><div class="quote-table-wrap"><table><thead><tr><th>Артикул</th><th>Материал</th><th>Количество</th><th>Ед. цена</th><th>Стойност</th></tr></thead><tbody id="quoteRows"></tbody></table></div><div id="quoteTotals"></div><form id="electricEnquiry" class="electric-estimate-contact"><p>Изпрати проекта за потвърждение на материалите и отделна цена за труд.</p><label>Име / фирма<input id="enquiryName" required maxlength="160" autocomplete="name"></label><label>Имейл<input id="enquiryEmail" required type="email" maxlength="190" autocomplete="email"></label><label>Телефон (по желание)<input id="enquiryPhone" type="tel" maxlength="60" autocomplete="tel"></label><div class="quote-actions"><button id="sendEnquiry" class="primary" type="submit">Изпрати запитване</button></div><p id="enquiryStatus" role="status"></p></form><div class="quote-actions"><button id="quoteCsv">↓ Списък CSV</button><button id="quotePrint">Печат / PDF</button></div>';
document.body.append(dialog);const open=document.createElement('button');open.textContent='▣ Прогнозна оферта';open.id='openQuote';open.className='primary';document.querySelector('.toolbar').append(open);
const money=n=>new Intl.NumberFormat('bg-BG',{style:'currency',currency:'EUR'}).format(n);
function quote(){const p=PDGCad.project(),group=new Map(),lookup=s=>PDGElectricCatalog.find(s);const add=(sku,name,count=1)=>{const prod=lookup(sku),k=prod?.sku||sku||'unknown:'+name;const row=group.get(k)||{sku:prod?.sku||'',name:prod?.name||name,unit:'бр.',quantity:0,unitPrice:prod?.unitPrice??null};row.quantity+=count;group.set(k,row)};add(p.cabinet.sku,'Корпус — избери артикул');p.items.forEach(it=>{if(it.type!=='BLANK')add(it.sku,it.name)});const lines=[...group.values()];for(const [i,b]of p.busbars.entries())lines.push({sku:'',name:`Шина ${i+1} · ${b.width} × ${b.thickness} mm`,quantity:Math.round(PDGBusbar.length(b)*1000)/1e6,unit:'m',unitPrice:PDGElectricCatalog.rate(b.width,b.thickness)});return {project:p,parts:[...group.values()].filter(r=>r.sku).map(({sku,quantity})=>({sku,quantity})),unmapped:[...group.values()].some(r=>!r.sku),calc:PDGQuoteCore.calculate(lines,20,0)}}
function safeQuote(){try{return quote()}catch{return null}}
async function boundedWait(value){
 let timer;
 try{return await Promise.race([Promise.resolve(value),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('catalog timeout')),4000)})]);}
 finally{clearTimeout(timer);}
}
const calculationError='Офертата не може да бъде изчислена. Провери количествата и цените.';
function disableQuoteActions(){for(const id of ['sendEnquiry','quoteCsv','quotePrint'])$(id).disabled=true;}
const liveCost=document.createElement('output');
liveCost.setAttribute('aria-live','polite');
liveCost.className='hint';
open.after(liveCost);
function refreshCost(){
 const result=safeQuote();
 if(!result){liveCost.textContent=calculationError;disableQuoteActions();return;}
 const {calc}=result;
 const next=calc.complete?'Материали с ДДС: '+money(calc.total):
   'Непълна цена · '+calc.missing+' позиции без цена';
 if(liveCost.textContent!==next)liveCost.textContent=next;
}
let pending=false;
function scheduleCost(){
 if(pending)return;
 pending=true;
 requestAnimationFrame(()=>{pending=false;refreshCost()});
}
new MutationObserver(scheduleCost).observe($('drawing'),{childList:true});
document.addEventListener('pdg-electric-catalog-ready',scheduleCost);
scheduleCost();
function render(){const result=safeQuote();$('quoteRows').replaceChildren();$('quoteTotals').replaceChildren();if(!result){$('quoteProject').textContent='';const error=document.createElement('p');error.textContent=calculationError;$('quoteTotals').append(error);$('enquiryStatus').textContent=calculationError;disableQuoteActions();return false;}const {calc,project,unmapped}=result;$('quoteProject').textContent=project.project;$('quoteCsv').disabled=false;$('quotePrint').disabled=false;for(const row of calc.rows){const tr=document.createElement('tr');tr.classList.toggle('quote-incomplete',row.amount===null);for(const value of [row.sku||'—',row.name,(row.unit==='m'?row.quantity.toFixed(3).replace('.',','):row.quantity)+' '+row.unit,row.amount===null?'По запитване':money(row.unitPrice),row.amount===null?'—':money(row.amount)]){const td=document.createElement('td');td.textContent=value;tr.append(td)}$('quoteRows').append(tr)}const total=$('quoteTotals');total.replaceChildren();if(!shopPricesConfirmed){const notice=document.createElement('p');notice.textContent='Показаните цени са от CAD каталога; актуална магазинна цена не е потвърдена.';total.append(notice);}for(const text of calc.rows.some(r=>r.amount!==null)?[`Материали без ДДС: ${money(calc.subtotal)}`,`ДДС: ${money(calc.tax)}`,`${calc.complete?'Общо за материали':'Известна сума за материали'} с ДДС: ${money(calc.total)}`]:['Материали: цена по запитване']){const p=document.createElement('p');p.textContent=text;total.append(p)}if(calc.missing){const missing=document.createElement('strong');missing.className='quote-missing';missing.textContent=`${calc.missing} позиции по запитване. Крайната цена на материалите предстои да се потвърди.`;total.append(missing)}$('sendEnquiry').disabled=submitted||unmapped||!PDGElectricCatalog.online();$('enquiryStatus').textContent=unmapped?'За запитване избери корпус и апаратура с каталожни номера.':PDGElectricCatalog.online()?'':'Запитванията са достъпни на публикувания сайт.';return true;}
open.onclick=async()=>{if(dialog.open||open.disabled)return;open.disabled=true;shopPricesConfirmed=false;try{
  await boundedWait(PDGElectricCatalog.ready);
  if(typeof PDGElectricCatalog.refreshPrices==='function'){
    await boundedWait(PDGElectricCatalog.refreshPrices());
    shopPricesConfirmed=typeof PDGElectricCatalog.shopOnline==='function'&&PDGElectricCatalog.shopOnline()===true;
  }
 }catch{shopPricesConfirmed=false;}finally{open.disabled=false;}
 dialog.showModal();document.body.classList.add('quote-open');render();
};$('closeQuote').onclick=()=>dialog.close();dialog.onclose=()=>document.body.classList.remove('quote-open');$('quotePrint').onclick=()=>{if(render())window.print()};
$('quoteCsv').onclick=()=>{const result=safeQuote();if(!result){render();return;}const {calc,project}=result;const rows=[['PDG Systems — прогнозна оферта само за материали'],['Проект',project.project],['Валута','EUR'],['Артикул','Материал','Количество','Единица','Ед. цена без ДДС','Стойност'],...calc.rows.map(r=>[r.sku,r.name,r.quantity,r.unit,r.amount===null?'По запитване':r.unitPrice,r.amount??'По запитване']),['Материали без ДДС',calc.subtotal],['ДДС',calc.tax],['Известна сума за материали с ДДС',calc.total],['Позиции без цена',calc.missing]];const escape=v=>'"'+String(v).replace(/^[=+@-]/,"'$&").replaceAll('"','""')+'"';const url=URL.createObjectURL(new Blob(['\uFEFF'+rows.map(r=>r.map(escape).join(';')).join('\r\n')],{type:'text/csv;charset=utf-8'})),a=document.createElement('a');a.href=url;a.download='pdg-materials-estimate.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)};
$('electricEnquiry').onsubmit=async e=>{e.preventDefault();const button=$('sendEnquiry'),output=$('enquiryStatus');if(button.disabled)return;const result=safeQuote();if(!result||result.unmapped||!PDGElectricCatalog.online()){render();return;}const {project,parts}=result;button.disabled=true;output.textContent='Записвам запитването…';try{const url='api/electric-enquiries.php',token=requestToken??=await fetch(url,{cache:'no-store'}).then(r=>r.json());if(!token.csrf||!token.request_key)throw Error();const payload={request_key:token.request_key,name:$('enquiryName').value,email:$('enquiryEmail').value,phone:$('enquiryPhone').value,project:project.project,parts,busbars:project.busbars,drawing:project};const r=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json','X-CSRF-Token':token.csrf},body:JSON.stringify(payload)}),data=await r.json();if(!r.ok||!data.reference)throw Error(data.error);submitted=true;output.textContent='Запитването е записано. Номер: '+data.reference;button.textContent='Запитването е изпратено';}catch{output.textContent='Запитването не е записано. Провери връзката и опитай отново.';button.disabled=false}};
})();
