(()=>{
'use strict';
const toolbar=document.querySelector('.toolbar');
const button=document.createElement('button');
button.type='button';
button.textContent='Номер на табло';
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
const status=document.createElement('p');
status.setAttribute('role','status');
const link=document.createElement('a');
link.hidden=true;
link.target='_blank';
link.rel='noopener noreferrer';
dialog.append(title,help,issue,close,status,link);
document.body.append(dialog);
toolbar.append(button);
button.onclick=()=>{
 status.textContent='';
 link.hidden=true;
 dialog.showModal();
};
close.onclick=()=>dialog.close();
async function request(path, options){
 const response=await fetch(path,{cache:'no-store',...options});
 const data=await response.json();
 if(!response.ok)throw Error(data.error||'service_unavailable');
 return data;
}
issue.onclick=async()=>{
 const url=new URL(location.href);
 const id=Number(url.searchParams.get('project'));
 link.hidden=true;
 if(url.searchParams.has('support')||!Number.isSafeInteger(id)||id<1){
  status.textContent='Първо запази собствен проект в акаунта.';
  return;
 }
 issue.disabled=true;
 status.textContent='Проверявам запазената версия…';
 try{
  const {csrf}=await request('api/account-draft.php?action=session');
  const {meta}=await request('api/my-projects.php?id='+id);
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
 }catch(error){
  status.textContent=error.message==='revision_changed'
   ?'Проектът е запазен в нова ревизия. Опитай отново.'
   :'Регистрацията не е потвърдена. Провери дали проектът е запазен и опитай отново.';
 }finally{
  issue.disabled=false;
 }
};
})();
