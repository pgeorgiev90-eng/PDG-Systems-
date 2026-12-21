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

// One workspace for the editable drawing, mounting plan and board passport.
window.addEventListener('DOMContentLoaded',()=>{
 const q=s=>document.querySelector(s), left=q('.layout>aside'), right=q('.layout>aside:last-child');
 const tabs=q('.cad-tabs'), tools=q('.toolbar'), canvas=q('.canvas'), main=q('main');
 const make=(tag,cls,label='')=>{const el=document.createElement(tag);el.className=cls;el.textContent=label;return el};
 const action=(label,fn)=>{const b=make('button','',label);b.onclick=fn;return b};
 const css=make('style','',`
 html,body{margin:0!important;min-width:0!important;width:100%!important;max-width:100%!important}
 body{display:grid!important;grid-template-rows:58px 43px minmax(0,1fr) 26px!important;height:100dvh!important;overflow:hidden!important;font:14px "Segoe UI",Arial,sans-serif!important;color:#122d4e}
 body>header,body>.cad-tabs,body>.layout,body>.cad-statusbar{box-sizing:border-box!important;position:static!important;width:100%!important;min-width:0!important;height:auto!important;margin:0!important}
 body>header{grid-row:1;display:flex!important;gap:12px!important;padding:0 16px!important;align-items:center;border-bottom:1px solid #d5dfed!important;overflow:auto}
 body header .cad-brand,body header .cad-brand img{width:156px!important;height:auto!important;min-width:0!important;flex:none!important}
 body header b{font-size:16px!important;white-space:nowrap}
 body header #project{flex:1;min-width:120px!important;max-width:480px;margin-right:auto!important}
 body>.cad-tabs{grid-row:2;display:flex!important;gap:0!important;align-items:stretch!important;padding:0 12px!important;overflow:auto;background:#f5f8fc!important}
 body>.cad-tabs button{font-size:13px!important;border:0!important;border-radius:0!important;background:transparent!important;color:#162f50!important;padding:0 16px!important;white-space:nowrap}
 body.cad-schematic-view #singleLine,body:not(.cad-schematic-view) #frontView{box-shadow:inset 0 -3px #1457fa!important;color:#064aff!important;background:#fff!important}
 body>.layout,body.cad-schematic-view>.layout{grid-row:3;display:grid!important;grid-template-columns:clamp(218px,16vw,320px) minmax(0,1fr) clamp(240px,18vw,345px)!important;overflow:hidden!important;min-height:0!important;gap:0!important}
 body.cad-wide>.layout{grid-template-columns:minmax(0,1fr)!important}
 body>.layout>*{min-width:0!important;min-height:0!important;width:auto!important;height:100%!important;box-sizing:border-box!important;overflow:auto;overflow-wrap:anywhere}
 body>.layout>aside{padding:14px!important;background:white!important;overflow-x:hidden}
 .layout aside *{box-sizing:border-box;max-width:100%}
 body>.layout>main{display:flex!important;flex-direction:column!important;padding:0!important;overflow:hidden!important}
 body main>.canvas{flex:1 1 0!important;min-height:0!important;min-width:0!important;overflow:auto!important;height:auto!important;width:100%!important;box-sizing:border-box;background:radial-gradient(#bacce0 .8px,transparent 1px) 0 0/14px 14px,#eaf0f7!important}
 body.sheet-active #drawing,body:not(.sheet-active) #liveSheet,body.cad-schematic-view .cad-mode,body main>.toolbar:not(.expanded),body .layout .isHidden{display:none!important}
 body main>.toolbar.expanded{display:flex!important;flex-wrap:wrap!important;max-height:32vh;overflow:auto;flex:none;align-items:center}
 body main>.canvas #liveSheet{display:block;background:white;box-shadow:0 3px 14px #132f5126;margin:22px auto;width:calc(100% - 38px);height:auto}
 body main>.canvas #liveSheet text{font-family:"Segoe UI",Arial,sans-serif;font-weight:600}
 .deskStrip,.deskFoot,.deskSwitch{display:flex;align-items:center;gap:5px;padding:7px 10px;flex:none;background:white;border-bottom:1px solid #d6e0ef;overflow:auto;white-space:nowrap}
 .deskStrip button,.deskSwitch button,.deviceList button{padding:8px 10px!important;border:0!important;border-radius:4px!important;color:#16345a!important;background:white!important;font:600 13px "Segoe UI",Arial!important;white-space:nowrap;width:auto!important}
 .deskStrip button:hover,.deviceList button:hover,.deskSwitch button:hover,.deviceList button.current,.deskSwitch button.current,.deskStrip #cadMount{color:#004bf0!important;background:#e7efff!important}
 .deskStrip #cadMount{margin-left:auto!important}
 .deskFoot{font-size:12px;color:#425879;justify-content:space-between}
 .deskSwitch{padding:0 0 10px}
 .deviceList button{display:grid!important;grid-template-columns:34px minmax(0,1fr) auto;gap:5px;width:100%!important;text-align:left!important;padding:10px 5px!important}
 .deviceList span{overflow:hidden;text-overflow:ellipsis}
 .deviceList small{font-weight:400;color:#536d91}
 .deviceList{margin:10px 0 20px}
 .deskAdd{border-top:1px solid #d5dfed;padding-top:12px}
 .deskAdd>*{width:100%;margin:4px 0}
 .deskInfo{padding:12px;background:#edf4ff;color:#074de2;font-weight:600;margin-bottom:12px;border-radius:5px}
 .layout .cad-mode{flex-wrap:wrap;padding:6px!important}
 body>.cad-statusbar{grid-row:4;background:#112f55!important;color:white!important;padding:4px 12px!important;overflow:auto;font-size:12px!important;white-space:nowrap}
 body>.cad-statusbar #status{color:white!important;background:transparent!important;margin:0!important;padding:0!important}
 @media(max-width:850px){body>.layout,body.cad-schematic-view>.layout{grid-template-columns:170px minmax(340px,1fr) 200px!important;overflow:auto!important}body.cad-wide>.layout{grid-template-columns:1fr!important}}
 `);
 document.head.append(css);
 const strip=make('div','deskStrip'), foot=make('div','deskFoot');
 tools.before(strip);canvas.after(foot);
 const find=t=>[...tools.querySelectorAll('button')].find(b=>b.textContent.trim()===t);
 const passport=find('Паспорт / QR / Solar CAD');
 if(passport)tabs.append(passport);
 $('singleLine').textContent='Еднолинейна схема';$('frontView').textContent='Монтаж на таблото';
 for(const t of ['−','100%','+','Скрий панелите','Чертай връзка']){
    const b=find(t);if(b)strip.append(b);
 }
 strip.append(action('Инструменти ▾',()=>tools.classList.toggle('expanded')),$('cadMount'));
 const wire=find('Чертай връзка')||[...strip.children].find(b=>b.textContent==='Чертай връзка');
 wire?.addEventListener('click',()=>tools.classList.toggle('expanded',wire.getAttribute('aria-pressed')==='true'));
 const catalog=make('div','deskCatalog'),tree=make('div','deskTree'),switcher=make('div','deskSwitch');
 catalog.append(...left.childNodes);left.append(switcher,tree,catalog);
 const list=make('div','deviceList'),add=make('div','deskAdd');
 const capacity=make('div','capacity');
 $('selection').after(capacity);
 const search=make('input','');search.placeholder='Търси по име или номер';
 const showCatalog=on=>{
   catalog.classList.toggle('isHidden',!on);tree.classList.toggle('isHidden',on);
   circuits.classList.toggle('current',!on);parts.classList.toggle('current',on);
 };
 const circuits=action('Кръгове',()=>showCatalog(false)),parts=action('Каталог',()=>showCatalog(true));
 switcher.append(circuits,parts);
 tree.append(make('h3','','Апарати и кръгове'),search,list,add);
 add.append(make('strong','','Добавяне на кръг'),q('select[aria-label^="Захранваща"]'),$('cadInsert'),action('Избор от каталог',()=>showCatalog(true)));
 showCatalog(false);
 catalog.addEventListener('click',e=>{
    if(e.target.closest('#catalogResults button')&&document.body.classList.contains('sheet-active'))showCatalog(false);
 });
 const info=make('div','deskInfo');$('selection').before(info);$('selection').after(q('.cad-mode'));
 q('.cad-statusbar').replaceChildren($('status'));
 const filter=()=>{for(const b of list.children)b.classList.toggle('isHidden',!b.textContent.toLowerCase().includes(search.value.toLowerCase()))};
 search.oninput=filter;
 function choose(i){selected=i;showSelection();redraw()}
 function update(){
    const project=PDGCad.project(), links=project.connections;
    const sheet=$('liveSheet');
    if(document.body.classList.contains('sheet-active')){
       const svg=pdgTechnicalSheet(project,$('project').value,choose,selected);
       svg.id='liveSheet';svg.style.zoom=$('drawing').style.zoom;
       svg.style.minWidth=Math.max(650,Number(svg.getAttribute('width'))*.72)+'px';
       if(sheet)sheet.replaceWith(svg);else canvas.append(svg);
    }
    const layout=pdgCircuitLayout(items,links);
    list.replaceChildren();
    items.forEach((it,i)=>{
       const b=action('',()=>choose(i));
       b.append(make('span','','Q'+(i+1)),make('span','',it.name||it.type),make('small','',it.rating));
       b.title=it.name||it.type;b.classList.toggle('current',selected===i);
       b.style.marginLeft=Math.min(layout.slots[i].level,3)*3+'px';list.append(b);
    });
    filter();
    info.textContent=items[selected]?'Q'+(selected+1)+' · '+items[selected].name:'Изберете апарат от чертежа';
    capacity.replaceChildren();
    if(project.mode==='din'){
       capacity.append(make('h3','','Заетост на таблото'));
       for(let r=0;r<project.rows;r++){
          const cells=make('div','');cells.style.cssText='display:flex;gap:2px;margin:6px 0 12px';
          capacity.append(make('small','','DIN '+(r+1)),cells);
          for(let c=0;c<project.modules;c++){
             const idx=items.findIndex(it=>it.row===r&&c>=it.col&&c<it.col+it.width);
             const cell=make('span','');cell.style.cssText='flex:1;height:10px;background:'+(idx<0?'#e1e9f4':idx===selected?'#004aff':'#769be4');
             cells.append(cell);
          }
       }
    }
    foot.textContent=(document.body.classList.contains('sheet-active')?'E-01   /   Еднолинейна схема':'Редактиране')+'     ·     '+items.length+' апарата     ·     '+links.length+' връзки     ·     Ctrl + колелце за мащаб';
 }
 window.addEventListener('pdg-cad-change',update);
 $('project').addEventListener('input',update);update();
});
