(()=>{
const header=document.querySelector('header');header.replaceChildren();const brand=document.createElement('a');brand.className='cad-brand';brand.href='index.html';const logo=document.createElement('img');logo.src='assets/pdg-systems-logo.svg?v=roof-plug-ltd';logo.alt='PDG Systems LTD';logo.width=438;logo.height=66;brand.append(logo);header.append(brand);const title=document.createElement('b');title.textContent='PDG Electric CAD';header.append(title,$('project'),$('save'),$('loadBtn'),$('svgExport'));$('save').textContent='▣ Запази';$('loadBtn').textContent='↥ Отвори';$('svgExport').textContent='↗ Експорт SVG';
const tabs=document.createElement('nav');tabs.className='cad-tabs';header.after(tabs);tabs.append($('singleLine'),$('frontView'));$('singleLine').textContent='⌁ Еднолинейна схема';$('frontView').textContent='▤ Подредба на таблото';header.after(tabs);
const technical=document.createElement('button');
technical.textContent='Чертожен лист Е-01';
tabs.append(technical);
technical.onclick=()=>{
 const preview=document.createElement('dialog');
 preview.style.cssText='width:94vw;max-width:1800px;border:1px solid #aac0df;border-radius:8px';
 const close=document.createElement('button');
 close.textContent='Назад към редактора';
 close.onclick=()=>preview.close();
 const print=document.createElement('button');
 print.textContent='Печат / PDF';
 print.className='primary';
 const drawing=pdgTechnicalSheet(PDGCad.project(),$('project').value,index=>{
  selected=index;
  preview.close();
  setView('schematic');
  showSelection();
 });
 drawing.style.cssText='width:100%;height:auto;min-width:860px';
 print.onclick=()=>{
  const section=document.createElement('section');
  section.className='drawing';
  section.append(drawing.cloneNode(true));
  PDGDocument.print(section,'PDG Electric CAD');
 };
 preview.append(close,print,drawing);
 document.body.append(preview);
 preview.onclose=()=>preview.remove();
 preview.showModal();
};
const modebar=document.createElement('div');modebar.className='cad-mode';modebar.innerHTML='<strong>Тип табло</strong>';const modeSelect=$('boardMode');for(const [value,label]of [['din','▤ Модулно табло'],['free','▢ Свободен монтаж']]){const b=document.createElement('button');b.textContent=label;b.dataset.mode=value;b.classList.toggle('primary',modeSelect.value===value);b.onclick=()=>{modeSelect.value=value;modeSelect.onchange();modebar.querySelectorAll('button').forEach(x=>x.classList.toggle('primary',x===b&&modeSelect.value===value))};modebar.append(b)}const note=document.createElement('small');note.textContent='Монтажна плоча · размери в mm';modebar.append(note);tabs.after(modebar);window.addEventListener('pdg-cad-change',()=>modebar.querySelectorAll('button').forEach(b=>b.classList.toggle('primary',b.dataset.mode===modeSelect.value)));modeSelect.style.display='none';modeSelect.previousElementSibling.remove();
const left=document.querySelector('.layout>aside'),right=document.querySelector('.layout>aside:last-child');
const board=document.createElement('section');board.className='cad-project-settings';const bh=document.createElement('h3');bh.textContent='▢ Табло';board.append(bh);for(const id of ['rows','modules']){const input=$(id),label=input.previousElementSibling;board.append(label,input)}board.append($('newBoard'));right.append(board);left.querySelector('h3').remove();const firstLabel=left.querySelector('label');if(firstLabel?.textContent==='Наименование')firstLabel.remove();
const settings=modeSelect.parentElement;settings.classList.add('cad-bar-controls');settings.querySelector('h3').textContent='Тоководеща шина';right.append(settings);
left.querySelector('h3').textContent='▧ Каталог апаратура';right.querySelector('h3').textContent='⚙ Свойства';
const toolbar=document.querySelector('.toolbar');toolbar.prepend($('drawBusbar'));$('drawBusbar').textContent='▰ Чертай шина';$('drawBusbar').classList.add('primary');const select=document.createElement('button');select.textContent='↖ Избор';select.onclick=()=>{PDGCad.arm(false);$('cancelBusbar').click();$('frontView').click()};toolbar.prepend(select);
left.querySelectorAll('.palette button').forEach(b=>{const icon=document.createElement('span');icon.className='cad-device-thumb';icon.setAttribute('aria-hidden','true');b.prepend(icon);const plus=document.createElement('span');plus.className='cad-plus';plus.textContent='+';plus.setAttribute('aria-hidden','true');b.append(plus)});
const checkButton=document.createElement('button');
checkButton.type='button';
checkButton.textContent='Провери схемата';
toolbar.append(checkButton);
checkButton.onclick=()=>{
 const project=PDGCad.project();
 const {errors,pending}=PDGConnections.audit(project.items,project.connections??[]);
 const box=$('cadCheck')||document.createElement('section');
 box.id='cadCheck';
 box.setAttribute('aria-live','polite');
 const title=document.createElement('strong');
 title.textContent='Проверка на записаните връзки';
 box.replaceChildren(title);
 const findings=document.createElement('ul');
 for(const [label,messages] of [['Грешка',errors],['За проверка',pending]]){
  for(const message of messages){
   const line=document.createElement('li');
   line.textContent=label+': '+message;
   findings.append(line);
  }
 }
 if(!findings.children.length){
  const line=document.createElement('li');
  line.textContent='В записаните връзки няма структурни грешки.';
  findings.append(line);
 }
 const note=document.createElement('p');
 note.textContent='Селективност, оразмеряване и токове на късо съединение не са проверени.';
 box.append(findings,note);
 document.querySelector('.layout>aside:last-child').prepend(box);
};
const workbenchStyle=document.createElement('style');
workbenchStyle.textContent=`
body.cad-schematic-view .cad-mount-only{display:none!important}
body.cad-schematic-view .toolbar #cadInsert,body.cad-schematic-view .toolbar #cadMount{color:#fff;background:#064bdc}
body.cad-wide .layout{display:block!important}
body.cad-wide .layout>aside{display:none!important}
.toolbar select[aria-label^="Захранваща"]{width:auto;max-width:245px}
.canvas{overflow:auto}

@media(min-width:1050px){
  body.cad-schematic-view .layout{grid-template-columns:clamp(210px,17vw,310px) minmax(0,1fr) clamp(220px,18vw,315px)}
  body.cad-schematic-view .canvas{padding:0;min-height:60vh}
  body.cad-schematic-view #drawing{box-shadow:none}
}
`;
document.head.append(workbenchStyle);
const bar=document.createElement('div');bar.className='cad-statusbar';bar.textContent='PDG Electric CAD · монтаж и тоководещи шини · JSON / SVG / CSV · Ctrl + колелце: мащаб · среден бутон: панорама · Enter: завърши шина · Escape: откажи';document.body.append(bar);
for(const id of ['drawBusbar','sideView','threeView','autoArrange']){
 const control=$(id);
 if(control)control.classList.add('cad-mount-only');
}
if(!new URLSearchParams(location.search).has('project'))setView('schematic');
})();
