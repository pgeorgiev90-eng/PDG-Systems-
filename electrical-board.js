(()=>{
'use strict';
const toolbar=document.querySelector('.toolbar');
const button=document.createElement('button');
button.type='button';
button.textContent='Паспорт / QR / Solar CAD';
const dialog=document.createElement('dialog');
dialog.setAttribute('aria-labelledby','electric-board-title');
const title=document.createElement('h2');
title.id='electric-board-title';
title.textContent='Регистрация на табло';
const help=document.createElement('p');
help.textContent='Регистрира последната запазена версия. Публичната проверка показва номера, ревизията и датата на регистрация.';
const issue=document.createElement('button');
issue.type='button';
issue.className='primary';
issue.textContent='Регистрирай запазената версия';
const close=document.createElement('button');
close.type='button';
close.textContent='Затвори';
const pdf=document.createElement('button');
pdf.type='button';
pdf.textContent='Печат / Запази като PDF';
pdf.hidden=true;
let registered=null;
const solar=document.createElement('select');
solar.setAttribute('aria-label','Проект в PDG Solar CAD');
solar.hidden=true;
const attach=document.createElement('button');
attach.type='button';
attach.textContent='Присъедини към Solar CAD';
attach.hidden=true;
const status=document.createElement('p');
status.setAttribute('role','status');
const link=document.createElement('a');
link.hidden=true;
link.target='_blank';
link.rel='noopener noreferrer';
const sharing=document.createElement('section');
sharing.hidden=true;
const publish=document.createElement('button');
publish.textContent='Публикувай схема с постоянен QR';
const revoke=document.createElement('button');
revoke.textContent='Оттегли публичната схема';
const preview=document.createElement('div');
const notice=document.createElement('p');
notice.textContent='Всеки с кода ще вижда типовете, номиналите и клемните връзки на публикуваната ревизия. Повторно публикуване обновява същия адрес.';
sharing.append(notice,publish,revoke,preview);
async function publication(action){
 const current=registered;
 if(!current)return;
 if(action==='revoke'&&!confirm('Да деактивирам ли постоянния QR код на '+current.board.number+'?'))return;
 publish.disabled=revoke.disabled=issue.disabled=true;
 try{
  const {csrf}=await request('api/account-draft.php?action=session');
  const result=await request('api/electric-board.php',{method:'POST',
   headers:{'Content-Type':'application/json','X-CSRF-Token':csrf},
   body:JSON.stringify({action,project:current.id,revision:current.board.revision})});
  if(registered!==current)return;
  preview.replaceChildren();
  if(result.revoked){
   delete current.drawing;
   status.textContent='Публичният достъп е оттеглен.';
   return;
  }
  const address=new URL(result.url,location.origin);
  if(address.origin!==location.origin||address.pathname!=='/api/electric-board.php')throw Error();
  current.drawing=address.href;
  const open=document.createElement('a');
  open.href=address.href;
  open.target='_blank';
  open.rel='noopener noreferrer';
  open.textContent='Отвори публикуваната схема';
  const print=document.createElement('button');
  print.textContent='Печат на QR етикет';
  print.onclick=()=>{
   const sheet=document.createElement('section');
   const title=document.createElement('h2');
   title.textContent=current.board.number+' · Сканирай за схема';
   sheet.append(title,PDGElectricQR(address.href));
   PDGDocument.print(sheet,'PDG Systems');
  };
  preview.append(PDGElectricQR(address.href),open,print);
  status.textContent='Публикувана ревизия '+current.board.revision;
 }catch{status.textContent='Операцията не е потвърдена. Провери запазената ревизия.';}
 finally{publish.disabled=revoke.disabled=issue.disabled=false;}
}
publish.onclick=()=>publication('publish');
revoke.onclick=()=>publication('revoke');
dialog.append(title,help,issue,pdf,sharing,solar,attach,close,status,link);
document.body.append(dialog);
toolbar.append(button);
button.onclick=()=>{
 status.textContent='';
 link.hidden=true;
 pdf.hidden=true;
 solar.hidden=true;
 attach.hidden=true;
 registered=null;
 sharing.hidden=true;preview.replaceChildren();
 dialog.showModal();
};
close.onclick=()=>dialog.close();
async function request(path, options){
 const response=await fetch(path,{cache:'no-store',...options});
 const data=await response.json();
 if(!response.ok)throw Error(data.error||'service_unavailable');
 return data;
}
function canonical(value){
 if(Array.isArray(value))return value.map(canonical);
 if(value&&typeof value==='object')return Object.fromEntries(
  Object.keys(value).sort().filter(key=>value[key]!==undefined).map(key=>[key,canonical(value[key])]));
 return value;
}
const signature=value=>JSON.stringify(canonical(value));
pdf.onclick=()=>{
 if(!registered)return;
 const {id,board,project}=registered;
 if(Number(new URL(location.href).searchParams.get('project'))!==id||
    signature(PDGCad.project())!==signature(project)){
  status.textContent='Чертежът е променен. Запази го и регистрирай текущата ревизия.';
  return;
 }
 const section=document.createElement('section');
 const heading=document.createElement('h1');
 heading.textContent=board.number+' · Ревизия '+board.revision;
 const name=document.createElement('p');
 name.textContent=project.project;
 const verification=document.createElement('p');
 verification.textContent=registered.drawing?'Публична схема на таблото · '+registered.drawing:'Проверка на ревизията: '+link.href;
 section.append(heading,name,PDGElectricQR(registered.drawing||link.href),verification);
 const spec=document.createElement('h2');
 spec.textContent='Спецификация';
 const list=document.createElement('ul'), counts=new Map();
 for(const device of [project.cabinet,...project.items]){
  if(!device||device.type==='BLANK')continue;
  const label=[device.sku,device.name].filter(Boolean).join(' · ');
  if(label)counts.set(label,(counts.get(label)||0)+1);
 }
 for(const [label,quantity] of counts){
  const row=document.createElement('li');
  row.textContent=quantity+' × '+label;
  list.append(row);
 }
 const dimensions=document.createElement('p');
 dimensions.textContent='Тоководещи шини: '+(project.busbars?.length??0);
 section.append(spec,list,dimensions);
 const findings=PDGConnections.audit(project.items,project.connections??[]);
 const check=document.createElement('p');
 check.textContent='Структурна проверка: '+findings.errors.length+' грешки, '+findings.pending.length+' позиции за проверка.';
 section.append(check);
 const previous=view;
 try{
  for(const [mode,label] of [['schematic','Еднолинейна схема'],['front','Монтажен изглед']]){
   setView(mode);
   const block=document.createElement('section');
   block.className='drawing';
   const title=document.createElement('h2');
   title.textContent=label;
   const sheet=mode==='schematic'?pdgTechnicalSheet(project,board.number):document.getElementById('drawing').cloneNode(true);
   sheet.style.zoom='1';
   block.append(title,sheet);
   section.append(block);
  }
 }finally{setView(previous);}
 PDGDocument.print(section,'PDG Electric CAD');
};

async function loadSolarProjects(){
 solar.replaceChildren(new Option('Избери проект в Solar CAD',''));
 for(let page=1;page<=100;page++){
  const result=await request('api/my-projects.php?editor=solar&page='+page);
  for(const project of result.projects)solar.add(new Option(project.name,String(project.id)));
  if(!result.more)break;
 }
 const preferred=new URL(location.href).searchParams.get('solar');
 if(preferred&&[...solar.options].some(o=>o.value===preferred))solar.value=preferred;
 solar.hidden=false;
 attach.hidden=false;
}
attach.onclick=async()=>{
 if(!registered||!solar.value)return;
 attach.disabled=true;
 solar.disabled=true;
 issue.disabled=true;
 try{
  const {csrf}=await request('api/account-draft.php?action=session');
  const {id,board}=registered;
  await request('api/electric-board.php',{method:'POST',
   headers:{'Content-Type':'application/json','X-CSRF-Token':csrf},
   body:JSON.stringify({action:'attach',project:id,revision:board.revision,solar:Number(solar.value)})});
  status.textContent=board.number+' · Ревизия '+board.revision+' е присъединена. ';
  const target=document.createElement('a');
  target.href='roof-cad.php?project='+Number(solar.value);
  target.textContent='Отвори Solar CAD за обща оферта';
  status.append(target);
 }catch{
  status.textContent='Таблото не е присъединено. Провери проекта и опитай отново.';
 }finally{attach.disabled=false;solar.disabled=false;issue.disabled=false;}
};
issue.onclick=async()=>{
 const url=new URL(location.href);
 const id=Number(url.searchParams.get('project'));
 link.hidden=true;
 pdf.hidden=true;
 solar.hidden=true;
 attach.hidden=true;
 registered=null;
 if(url.searchParams.has('support')||!Number.isSafeInteger(id)||id<1){
  status.textContent='Първо запази собствен проект в акаунта.';
  return;
 }
 sharing.hidden=true;
 issue.disabled=true;
 status.textContent='Проверявам запазената версия…';
 try{
  const {csrf}=await request('api/account-draft.php?action=session');
  const {meta,project}=await request('api/my-projects.php?id='+id);
  if(!csrf||meta.editor!=='electric')throw Error('invalid_project');
  const board=await request('api/electric-board.php',{method:'POST',
   headers:{'Content-Type':'application/json','X-CSRF-Token':csrf},
   body:JSON.stringify({project:id,revision:meta.revision})});
  const target=new URL(board.url,location.origin);
  if(target.origin!==location.origin||target.pathname!=='/api/electric-board.php')throw Error('invalid_url');
  status.textContent=board.number+' · Ревизия '+board.revision;
  link.href=target.href;
  link.textContent='Отвори публичната проверка';
  link.hidden=false;
  registered={id,board,project};
  sharing.hidden=false;preview.replaceChildren();
  pdf.hidden=false;
  try{await loadSolarProjects();}catch{status.textContent+=' · Списъкът със соларни проекти е недостъпен.';}
 }catch(error){
  status.textContent=error.message==='revision_changed'
   ?'Проектът е запазен в нова ревизия. Опитай отново.'
   :'Регистрацията не е потвърдена. Провери дали проектът е запазен и опитай отново.';
 }finally{
  issue.disabled=false;
 }
};
})();
