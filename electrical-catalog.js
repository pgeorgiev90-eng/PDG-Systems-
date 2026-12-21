(()=>{
'use strict';
let products=[],rates=[],online=false,category='',limit=24;const byCode=new Map();
const norm=s=>String(s||'').normalize('NFKC').toUpperCase().replace(/[^\p{L}\p{N}]+/gu,'');
const publicPrice=p=>typeof p?.unitPrice==='number'&&Number.isFinite(p.unitPrice)?p.unitPrice:null;
const left=document.querySelector('.layout>aside'),result=$('catalogResults'),search=$('catalogSearch');
search.placeholder='Артикулен номер, EAN или модел';search.setAttribute('aria-label',search.placeholder);search.previousElementSibling.textContent='Търси апарат или корпус';
const filterBox=document.createElement('details');
filterBox.className='electric-filters';
const filterTitle=document.createElement('summary');
filterTitle.textContent='Технически филтри';
filterBox.append(filterTitle);
const filters={};
for(const [key,label,values] of [
 ['current','Номинален ток (A)',null],['voltage','Работно напрежение (V)',null],
 ['supply','Вид напрежение',[['AC','AC'],['DC','DC']]],['poles','Полюси',null],
 ['mount','Монтаж',[['din','DIN шина'],['plate','Монтажна плоча']]]
]){
 const field=document.createElement('label');
 field.textContent=label;
 const control=document.createElement(values?'select':'input');
 if(values){control.add(new Option('Всички',''));for(const [value,name] of values)control.add(new Option(name,value));}
 else{control.type='number';control.min='1';control.step=key==='poles'?'1':'any';}
 control.addEventListener('input',()=>{limit=24;render()});
 filters[key]=control;
 field.append(control);
 filterBox.append(field);
}
const reset=document.createElement('button');
reset.type='button';
reset.textContent='Изчисти филтрите';
reset.onclick=()=>{for(const control of Object.values(filters))control.value='';limit=24;render()};
filterBox.append(reset);
search.after(filterBox);

function matchesTechnical(product){
 const spec=product.specifications||{};
 const current=spec['Номинален ток']||product.rating||product.name;
 const rating=String(current).trim().match(/^[BCDКСВ](\d+(?:[.,]\d+)?)$/iu)||String(current).match(/(?:^|[^\p{L}\d])(?:(?:[BCDКСВ])\s*)?(\d+(?:[.,]\d+)?)\s*A\b/iu);
 let voltage=spec['Номинално работно напрежение']||spec['Работно напрежение']||spec['Номинално напрежение'];
 if(!voltage&&product.type!=='CONTACT')voltage=product.name;
 const voltages=[...String(voltage||'').matchAll(/(?:^|[^\p{L}\d])(\d+(?:[.,]\d+)?)\s*V(?:\s*(AC|DC))?\b/giu)];
 const mount=String(spec['Монтаж']||product.category||'');
 const mounting=/\bDIN\b/i.test(mount)?'din':/монтажна плоча/i.test(mount)?'plate':'';
 const number=value=>Number(value.replace(',','.'));
 return (!filters.current.value||(rating!==null&&number(rating[1])===Number(filters.current.value)))&&
  (!(filters.voltage.value||filters.supply.value)||voltages.some(v=>
   (!filters.voltage.value||number(v[1])===Number(filters.voltage.value))&&
   (!filters.supply.value||v[2]?.toUpperCase()===filters.supply.value)))&&
  (!filters.poles.value||Number(product.poles)===Number(filters.poles.value))&&
  (!filters.mount.value||mounting===filters.mount.value);
}
const brand=document.createElement('div');brand.className='electric-schrack';brand.textContent='SCHRACK TECHNIK';filterBox.after(brand);
const categories=document.createElement('div');categories.className='electric-categories';brand.after(categories);
for(const [key,label]of [['','Всички артикули'],['MCB','Автоматични прекъсвачи'],['RCD','Дефектнотокови защити'],['CONTACT','Контактори'],['ENCLOSURE','Табла и корпуси']]){const b=document.createElement('button');b.textContent=label+' ›';b.dataset.category=key;b.onclick=()=>{category=key;limit=24;render()};categories.append(b)}
const input=$('catalogFile'),label=input.previousElementSibling,help=input.nextElementSibling;const imports=document.createElement('details');const summary=document.createElement('summary');summary.textContent='Импорт на локален каталог за чертеж';imports.append(summary);input.before(imports);imports.append(label,input,help);$('catalogStatus').before(result);result.style.maxHeight='none';result.style.overflow='visible';
left.querySelector('.palette').closest('div').previousElementSibling.textContent='Условни символи';
const settings=document.querySelector('.cad-project-settings'),boardCard=document.createElement('div');boardCard.id='electricCabinetCard';settings.prepend(boardCard);
function fmt(p){return new Intl.NumberFormat('bg-BG',{style:'currency',currency:'EUR'}).format(p)}
function render(){const q=norm(search.value);filterTitle.textContent='Технически филтри'+(Object.values(filters).some(control=>control.value)?' · активни':'');const found=products.filter(p=>matchesTechnical(p)&&(!category||p.type===category)&&(!q||[p.sku,p.ean,p.name,p.rating].some(v=>norm(v).includes(q))));found.sort((a,b)=>Number(norm(b.sku)===q||norm(b.ean)===q)-Number(norm(a.sku)===q||norm(a.ean)===q));result.replaceChildren();categories.querySelectorAll('button').forEach(b=>b.classList.toggle('electric-current',b.dataset.category===category));for(const p of found.slice(0,limit)){const button=document.createElement('button');button.className='electric-product';button.title='Избери '+p.sku;const img=document.createElement('img');img.alt='';img.loading='lazy';if(/^https:\/\/image\.schrackcdn\.com\//.test(p.imageUrl||''))img.src=p.imageUrl;const desc=document.createElement('span'),name=document.createElement('strong');name.textContent=p.name;const sku=document.createElement('small');sku.textContent=p.sku;const dims=document.createElement('small');dims.textContent=p.widthMm+' × '+p.heightMm+' × '+p.depthMm+' mm';const price=document.createElement('small');price.textContent=publicPrice(p)===null?'Цена при запитване':fmt(p.unitPrice)+' без ДДС'+(p.priceSource==='schrack_2026_06'?' · справочна':'');desc.append(name,sku,dims,price);const plus=document.createElement('span');plus.className='cad-plus';plus.textContent='+';button.append(img,desc,plus);button.onclick=()=>{if(p.type==='ENCLOSURE'){PDGCad.chooseCabinet(p);renderCabinet();return}selectedCatalog=p;PDGCad.arm();if(view!=='front'&&view!=='schematic')setView('front');$('status').textContent='Избран '+p.sku+(view==='schematic'?' — избери захранване и „Добави към схемата“.':' — щракни в таблото, за да го поставиш.');result.querySelectorAll('button').forEach(b=>b.classList.toggle('electric-current',b===button))};result.append(button)}if(found.length>limit){const more=document.createElement('button');more.textContent='Покажи още '+Math.min(24,found.length-limit);more.onclick=()=>{limit+=24;render()};result.append(more)}$('catalogStatus').textContent=`${found.length} артикула${!online?' · справочни данни, цените се зареждат от сървъра':''}`;if(!found.length){const empty=document.createElement('p');empty.className='hint';empty.textContent='Няма намерен артикул. Провери каталожния номер.';result.append(empty);if(/^[A-Z0-9]{6,20}$/.test(q)){if(online){const load=document.createElement('button');load.className='primary';load.textContent='Зареди '+q+' от Schrack';load.onclick=async()=>{load.disabled=true;load.textContent='Зареждам…';try{const r=await fetch('api/electric-catalog.php?lookup=1&q='+encodeURIComponent(q),{cache:'no-store'});if(!r.ok)throw Error();const data=await r.json(),p=data.products?.find(x=>norm(x.sku)===q);if(!p)throw Error();products.push(p);byCode.set(norm(p.sku),p);if(p.ean)byCode.set(norm(p.ean),p);render()}catch{load.textContent='Не се зареди · опитай отново';load.disabled=false}};result.append(load)}}}}
function renderCabinet(){const c=PDGCad.cabinet(),p=byCode.get(norm(c.sku));boardCard.replaceChildren();const title=document.createElement('strong');title.textContent=p?p.sku:'▢ Корпус';const specs=document.createElement('p');specs.textContent=`${c.widthMm} × ${c.heightMm} × ${c.depthMm} mm`;const button=document.createElement('button');button.textContent='Избери корпус от каталога';button.onclick=()=>{category='ENCLOSURE';search.value='';render();left.scrollTop=0};boardCard.append(title,specs,button)}
function fromProduct(p,row,col){return {type:'CAT',width:p.modules,row,col,name:p.name,rating:p.rating,sku:p.sku,manufacturer:p.manufacturer,widthMm:p.widthMm,heightMm:p.heightMm,depthMm:p.depthMm,imageUrl:p.imageUrl,poles:p.poles,catalogType:p.type}}
const initialItems=items;const openingSavedOrNew=new URLSearchParams(location.search);let initialDemo=!openingSavedOrNew.has('support')&&!openingSavedOrNew.has('project')&&openingSavedOrNew.get('fresh')!=='1'&&items.length>0&&items.every(it=>!it.sku);const oldDemo=$('demo').onclick;$('demo').onclick=()=>{oldDemo();sample()};
// Illustrative single-line topology only. Never infer links in a user's board.
if(initialDemo){
 const names=['Главен','Група 1','Група 2','Хол','Спалня','Кухня','Фурна','Бойлер','Пералня','Климатик','Коридор'];
 const demo=names.map((name,i)=>({
    name,type:i===0?'MAIN':i<3?'RCD':'MCB',width:i<3?2:1,
    rating:i===0?'2P':i<3?'30 mA':[3,4,10].includes(i)?'B10':'B16',
    row:i<3?0:i<7?1:2,col:i<3?i*4:(i-3)%4,connectionId:'demo-'+i
 }));
 const links=demo.slice(1).map((it,k)=>({
    from:{device:demo[k<2?0:k<6?1:2].connectionId,side:'bottom',pole:0},
    to:{device:it.connectionId,side:'top',pole:0},phase:'L1',bends:[]
 }));
 PDGCad.restore({...PDGCad.project(),project:'ТП-01 · Учебен пример · Само фазови връзки',mode:'din',rows:3,modules:18,items:demo,connections:links,busbars:[]});
 selected=5;setView('schematic');showSelection();
 $('status').textContent='Учебна схема · Само фазови връзки. Не е монтажна документация.';
}
function sample(){const box=byCode.get(norm('WSA8060260'));if(box)PDGCad.chooseCabinet(box);const picks=[['BM617332',0,0],['BC054103',0,6],['BM617116',1,0],['BM617116',1,2],['BM617116',1,4],['BM617120',1,6],['BM617316',1,8],['BZ326471',2,0],['BZ326471',2,3]];const next=picks.flatMap(([sku,r,c])=>{const p=byCode.get(norm(sku));return p&&c+p.modules<=modules&&r<rows?[fromProduct(p,r,c)]:[]});if(next.length){items=next;selected=-1;redraw();showSelection()}renderCabinet()}
search.oninput=()=>{limit=24;if(search.value.trim())category='';render()};
const originalSelection=showSelection;showSelection=function(){originalSelection();const it=items[selected];if(!it?.sku||!$('editName'))return;const p=byCode.get(norm(it.sku)),el=$('selection'),head=document.createElement('div');head.className='electric-selected-product';if(/^https:\/\/image\.schrackcdn\.com\//.test(it.imageUrl||'')){const img=document.createElement('img');img.src=it.imageUrl;img.alt='';head.append(img)}const title=document.createElement('strong');title.textContent=it.sku;head.append(title);el.prepend(head);const detail=document.createElement('p');detail.className='hint';detail.textContent=`${it.widthMm||it.width*18} × ${it.heightMm||'—'} × ${it.depthMm||'—'} mm · ${publicPrice(p)===null?'Цена при запитване':fmt(p.unitPrice)+' без ДДС'+(p.priceSource==='schrack_2026_06'?' · справочна':'')}`;el.append(detail);};
window.addEventListener('pdg-cad-change',renderCabinet);
const exactLookups=new Map();
async function lookupExact(sku){
 const code=norm(sku);
 if(byCode.has(code))return byCode.get(code);
 if(!online||!/^(?=.*[A-Z])(?=.*\d)[A-Z0-9]{6,20}$/.test(code))return null;
 if(!exactLookups.has(code)){
  exactLookups.set(code,(async()=>{
   try{
    const reply=await fetch('api/electric-catalog.php?lookup=1&q='+encodeURIComponent(code),{cache:'no-store',signal:AbortSignal.timeout(6000)});
    if(!reply.ok)return null;
    const data=await reply.json();
    const product=data.products?.find(item=>norm(item.sku)===code);
    if(!product)return null;
    if(!byCode.has(code))products.push(product);
    byCode.set(code,product);
    if(product.ean)byCode.set(norm(product.ean),product);
    render();
    document.dispatchEvent(new Event('pdg-electric-catalog-ready'));
    return product;
   }catch{return null;}
   finally{exactLookups.delete(code);}
  })());
 }
 return exactLookups.get(code);
}
window.PDGElectricCatalog={lookupExact,find:sku=>byCode.get(norm(sku)),rate:(w,t)=>{const r=rates.find(x=>Number(x.width_mm)===Number(w)&&Number(x.thickness_mm)===Number(t));return r?Number(r.price_per_m_cents)/100:null},online:()=>online,ready:null};
window.PDGElectricCatalog.ready=(async()=>{try{const r=await fetch('api/electric-catalog.php',{cache:'no-store'});if(!r.ok)throw Error();const data=await r.json();if(!Array.isArray(data.products))throw Error();products=data.products;rates=data.busbarRates||[];online=true}catch{try{const r=await fetch('database/electrical-catalog-public.json');if(!r.ok)throw Error();products=(await r.json()).products||[];const ref=await fetch('database/electrical-reference-prices-public.json').then(r=>r.ok?r.json():{}).catch(()=>({}));rates=Object.values(ref.busbarRates||{});for(const p of products){const cents=ref.products?.[norm(p.sku)];if(Number.isInteger(cents)){p.unitPrice=cents/100;p.priceSource='schrack_2026_06'}}}catch{products=[]}}for(const p of products){byCode.set(norm(p.sku),p);if(p.ean)byCode.set(norm(p.ean),p)}render();renderCabinet();document.dispatchEvent(new Event('pdg-electric-catalog-ready'))})();
})();
