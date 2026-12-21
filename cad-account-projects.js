(()=>{'use strict';
// Install before catalogue requests: a saved project can retain its own price snapshot.
const nativeFetch=window.fetch.bind(window),params=new URLSearchParams(location.search),assistanceId=/^[1-9]\d*$/.test(params.get('support')||'')?Number(params.get('support')):null,requested=/^[1-9]\d*$/.test(params.get('project')||'')?Number(params.get('project')):null;
function cleanPrices(value){const out={products:{},electric:{},rates:[],capturedAt:typeof value?.capturedAt==='string'?value.capturedAt.slice(0,50):new Date().toISOString()};for(const type of ['products','electric'])if(value?.[type]&&typeof value[type]==='object')for(const [key,v]of Object.entries(value[type]).slice(0,10000))if(/^[A-Za-z0-9_.:+-]{1,100}$/.test(key)&&(v===null||Number.isFinite(Number(v))&&Number(v)>=0&&Number(v)<=1e9))Object.defineProperty(out[type],key,{value:v===null?null:Number(v),enumerable:true,writable:true,configurable:true});if(Array.isArray(value?.rates))out.rates=value.rates.slice(0,1000).filter(r=>r&&[r.width_mm,r.thickness_mm,r.price_per_m_cents].every(v=>Number.isFinite(Number(v))&&Number(v)>=0)).map(r=>({width_mm:Number(r.width_mm),thickness_mm:Number(r.thickness_mm),price_per_m_cents:Number(r.price_per_m_cents)}));return out;}
let prices=cleanPrices(null),frozen=false;
async function loadRequestedProject(){
  if(!assistanceId&&!requested)return null;
  const options={credentials:'same-origin',cache:'no-store'};
  const url=assistanceId?'api/project-support.php?id='+assistanceId:'api/my-projects.php?id='+requested;
  let response=await nativeFetch(url,options);
  let data;
  if(assistanceId&&response.status===404){
    response=await nativeFetch('api/project-requests.php?id='+assistanceId,options);
    if(response.ok){
      const sent=await response.json();
      data={project:sent.project,meta:{id:sent.project_id,name:sent.name,editor:sent.editor,revision:sent.revision},
        support:{email:sent.email,problem:sent.problem},readOnly:true};
    }
  }
  if(!response.ok){
    if(response.status===401)throw Error('Сесията изтече. Влез отново в администрацията.');
    if(response.status===403)throw Error('За този чертеж е необходим администраторски достъп.');
    if(response.status===404)throw Error(assistanceId?'Изпратената версия на чертежа липсва за тази заявка.':'Проектът не е намерен.');
    throw Error('Проектът не може да се отвори.');
  }
  if(!data)data=await response.json();
  if(params.get('prices')!=='current'&&data.project.accountPrices){prices=cleanPrices(data.project.accountPrices);frozen=true;}
  return data;
}
const boot=loadRequestedProject();boot.catch(()=>{});
window.fetch=async function(input,options){const url=new URL(typeof input==='string'?input:input.url,location.href),kind=url.origin===location.origin&&/\/api\/(?:products|product-details|electric-catalog)\.php$/.test(url.pathname);if(!kind)return nativeFetch(input,options);await boot.catch(()=>{});const response=await nativeFetch(input,options);if(!response.ok)return response;let data;try{data=await response.clone().json();}catch{return response;}
const electric=url.pathname.endsWith('/electric-catalog.php');for(const p of data.products||data.product&&[data.product]||[]){const key=String(electric?p.sku:p.id),map=electric?prices.electric:prices.products,field=electric?'unitPrice':'price';if(frozen&&Object.prototype.hasOwnProperty.call(map,key))p[field]=map[key];else map[key]=p[field]??null;}
if(electric){if(frozen&&prices.rates?.length)data.busbarRates=prices.rates;else prices.rates=data.busbarRates||[];}
const headers=new Headers(response.headers);headers.delete('content-length');headers.delete('content-encoding');return new Response(JSON.stringify(data),{status:response.status,statusText:response.statusText,headers});};
function sharedProjectNotice(){
  if(!params.has('support'))return null;
  const dialog=document.createElement('dialog');
  const notice=document.createElement('p');
  notice.setAttribute('role','status');
  notice.textContent='Зареждане на споделения чертеж…';
  const back=document.createElement('a');
  back.href='admin-dashboard.html#user-project-requests';
  back.textContent='Към споделените проекти';
  dialog.append(notice,back);
  dialog.addEventListener('cancel',event=>event.preventDefault());
  document.body.append(dialog);
  if(dialog.showModal)dialog.showModal();else dialog.open=true;
  return {error(text){notice.textContent=text;},close(){dialog.remove();}};
}
async function init(){const notice=sharedProjectNotice();
if(notice&&!assistanceId){notice.error('Връзката към споделения проект е невалидна.');return;}
const button=document.getElementById('save-account-project'),status=document.getElementById('account-project-status');if(!button||!status){notice?.error('Редакторът не успя да се зареди.');return;}const solar=button.dataset.editor==='solar',editor=solar?'solar':'electric',api=solar?window.PDGSolarEditor:window.PDGCad,nameField=document.getElementById(solar?'project-name':'project');if(!api?.restore||!api.project||!nameField){notice?.error('Редакторът не успя да се зареди.');return;}
const profile=document.createElement('a');profile.href=assistanceId?'admin-dashboard.html#user-project-requests':'my-projects.php';profile.textContent=assistanceId?'Споделени проекти':'Моите проекти';profile.style.cssText='display:inline-block;padding:8px 12px;color:#1949c6;background:#fff;border:1px solid #ccd8e8;border-radius:8px;text-decoration:none;white-space:nowrap';button.before(profile);
let current=null,session=null,busy=false,paused=false,dirty=false,last='',timer=null;window.addEventListener('pdg-account-invalidated',()=>{current=null;paused=true;dirty=false;clearTimeout(timer);button.disabled=true;});const originalProject=api.project,originalRestore=api.restore;
api.project=function(){return {...originalProject.call(this),accountPrices:JSON.parse(JSON.stringify(prices))};};
api.restore=function(p){if(p.accountPrices&&params.get('prices')!=='current'){prices=cleanPrices(p.accountPrices);frozen=true;}return originalRestore.call(this,p);};
function message(s){status.textContent=s;}if(assistanceId){button.textContent='Запази корекциите за клиента';nameField.readOnly=true;}function unlink(){if(assistanceId){message('Редактираш споделения клиентски проект. Запази корекциите за клиента.');return;}current=null;paused=false;dirty=false;last='';const u=new URL(location.href);u.searchParams.delete('project');u.searchParams.delete('prices');history.replaceState(null,'',u);message('Нов проект — запази го в акаунта.');}
async function request(data){const r=await nativeFetch(assistanceId?'api/project-support.php':'api/my-projects.php',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json','X-CSRF-Token':session.csrf},body:JSON.stringify(assistanceId?{...data,support:assistanceId}:data)});const d=await r.json();if(!r.ok){const e=Error(d.error||'unavailable');e.status=r.status;throw e;}return d;}
async function save(copy=false,automatic=false){if(busy||paused&&!copy||!session?.user||assistanceId&&(copy||automatic))return;if(!nameField.value.trim()){if(!automatic)message('Въведи име на проекта.');return;}const project=api.project(),serialized=JSON.stringify(project);if(automatic&&(!current||serialized===last))return;busy=true;button.disabled=true;message('Записване в акаунта…');try{const d=await request({action:'save',editor,name:copy?nameField.value.trim().slice(0,85)+' · копие '+new Date().toLocaleTimeString('bg-BG'):nameField.value.trim(),project,...(!copy&&current?{id:current.id,revision:current.revision}:{})});current=d.meta;if(copy)nameField.value=current.name;last=JSON.stringify(api.project());dirty=false;paused=false;copyButton.hidden=true;const url=new URL(location.href);if(!assistanceId)url.searchParams.set('project',current.id);url.searchParams.delete('fresh');history.replaceState(null,'',url);message((assistanceId?'Корекциите са запазени за клиента · версия ':'Запазено в акаунта · версия ')+current.revision+' · '+new Date().toLocaleTimeString('bg-BG'));}catch(e){dirty=true;if(e.status===409){paused=true;message(e.message==='project_archived'?'Проектът е архивиран. Възстанови го от „Моите проекти“.':'Има по-нов запис или проект със същото име. Автозаписът е спрян; отвори „Моите проекти“ или запази отделно копие.');copyButton.hidden=!!assistanceId;}else message(e.status===401?'Сесията изтече. Промените остават в редактора; влез отново и запази.':e.status===413?'Проектът надвишава 1 MB. Използвай JSON експорт.':'Облачният запис не успя. Промените остават в редактора.');}finally{busy=false;button.disabled=false;}}
const copyButton=document.createElement('button');copyButton.type='button';copyButton.textContent='Запази отделно копие';copyButton.hidden=true;copyButton.onclick=()=>save(true);status.after(copyButton);
button.onclick=()=>save(false,false);function changed(){if(!current||paused)return;dirty=true;clearTimeout(timer);if(assistanceId)return;timer=setTimeout(()=>save(false,true),2500);}for(const e of ['pdg-solar-change','pdg-cad-change'])window.addEventListener(e,changed);document.addEventListener('change',changed);document.addEventListener('input',changed);
window.addEventListener('beforeunload',e=>{if(current&&(busy||dirty)){e.preventDefault();e.returnValue='';}});
for(const id of [solar?'menu-new':null,solar?'import':'load'].filter(Boolean)){const el=document.getElementById(id);el?.addEventListener(id==='menu-new'?'click':'change',unlink,true);}
try{const r=await nativeFetch('api/account-draft.php?action=session',{cache:'no-store',credentials:'same-origin'});session=await r.json();if(Number(document.documentElement.dataset.accountUser)&&Number(session.user?.id)!==Number(document.documentElement.dataset.accountUser))throw Error('Акаунтът е сменен. Отвори проекта от правилния профил.');if(!r.ok||!session.user)throw Error('Влез в профила си, за да записваш проекти.');const d=await boot;if(assistanceId&&session.user.role!=='admin')throw Error('Само администратор може да редактира споделен проект.');if(d){if(d.meta.editor!==editor)throw Error('Проектът е за другия CAD редактор.');if(d.meta.archived)throw Error('Проектът е архивиран. Възстанови го от „Моите проекти“.');api.restore(d.project);current=d.meta;
if(d.readOnly){paused=true;button.disabled=true;button.hidden=true;}
nameField.value=d.meta.name;if(solar){window.PDGSolarEditor.open('cad');document.getElementById('welcome-panel').hidden=true;if(window.PDGSolarEditor.state().view!=='2d')window.PDGSolarEditor.toggle2d();}last=JSON.stringify(api.project());dirty=false;if(assistanceId){const details=document.createElement('section'),heading=document.createElement('strong'),problem=document.createElement('p');details.className='support-context';details.style.cssText='padding:12px 20px;background:#edf3ff;border-bottom:1px solid #ccd8e8;white-space:pre-wrap';heading.textContent=(d.readOnly?'Изпратен чертеж за преглед':'Помощ за '+d.support.email)+' · '+d.meta.name;problem.textContent=d.support.problem||'Няма добавено описание на проблема.';details.append(heading,problem);document.querySelector('header').after(details);}notice?.close();message((d.readOnly?'Само за преглед · изпратена версия ':'Отворен от акаунта · версия ')+current.revision+' · '+(frozen?'запазени цени':'текущи цени'));}
else if(params.get('fresh')==='1'){api.restore(solar?{version:1,planes:[],offer:null}:{version:2,project:'Нов електрически проект',rows:3,modules:12,items:[],busbars:[],connections:[],mode:'din',cabinet:{sku:'',widthMm:600,heightMm:800,depthMm:260}});nameField.value=solar?'Нов соларен проект':'Нов електрически проект';unlink();}
else message('Запази проекта, за да се появи в „Моите проекти“.');
}catch(e){current=null;paused=true;button.disabled=true;message(e.message);notice?.error(e.message);}
}
// Inline and deferred editor modules finish installing their restore handlers at DOMContentLoaded.
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',()=>setTimeout(init,0),{once:true});
else setTimeout(init,0);
})();

document.addEventListener('DOMContentLoaded',()=>{
 const save=document.getElementById('save-account-project');
 if(save?.dataset.editor!=='solar')return;
 const control=document.createElement('button');
 control.type='button';
 control.textContent='Присъединени табла';
 const dialog=document.createElement('dialog');
 const title=document.createElement('h2');
 title.textContent='Присъединени табла';
 const list=document.createElement('ul');
 list.setAttribute('aria-live','polite');
 const close=document.createElement('button');
 close.type='button';
 close.textContent='Затвори';
 close.onclick=()=>dialog.close();
 dialog.append(title,list,close);
 document.body.append(dialog);
 save.after(control);
 const show=text=>{
  const row=document.createElement('li');
  row.textContent=text;
  list.append(row);
 };
 control.onclick=async()=>{
  list.replaceChildren();
  dialog.showModal();
  const id=Number(new URL(location.href).searchParams.get('project'));
  if(!Number.isSafeInteger(id)||id<1){show('Първо запази проекта в акаунта.');return;}
  show('Зареждам…');
  try{
   const response=await fetch('api/electric-board.php?solar='+id,{cache:'no-store'});
   if(!response.ok)throw Error();
   const {boards}=await response.json();
   list.replaceChildren();
   if(!boards.length)show('Няма присъединени табла.');
   for(const board of boards){
    const row=document.createElement('li');
    const link=document.createElement('a');
    link.href='electrical-cad.php?project='+board.id;
    link.target='_blank';
    link.rel='noopener';
    link.textContent=board.number+' · '+board.name;
    row.append(link,' · Ревизия '+board.revision+
     (board.newer?' · Има по-нова версия в Electric CAD':''));
    list.append(row);
   }
   const create=document.createElement('a');
   create.href='electrical-cad.php?fresh=1&solar='+id;
   create.textContent='Създай табло за този проект';
   create.target='_blank';
   create.rel='noopener';
   const row=document.createElement('li');
   row.append(create);
   list.append(row);
  }catch{list.replaceChildren();show('Таблата временно са недостъпни.');}
 };
});
