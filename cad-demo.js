(function(){
'use strict';
const SLOTS=12,ROW=6,PANELS=40;
function place(board,start,width){
 if(!Number.isInteger(start)||start<0||start>=SLOTS||!Number.isInteger(width)||width<1||width>4||start+width>SLOTS||Math.floor(start/ROW)!==Math.floor((start+width-1)/ROW)||board.some(x=>x.start<start+width&&start<x.start+x.width))return null;
 return [...board,{start,width}];
}
function remove(board,slot){return board.filter(x=>!(x.start<=slot&&slot<x.start+x.width));}
function toggle(panels,slot){if(!Number.isInteger(slot)||slot<0||slot>=PANELS)return panels;return panels.includes(slot)?panels.filter(x=>x!==slot):[...panels,slot];}
if(typeof module==='object'&&module.exports){module.exports={place,remove,toggle};return;}
const $=id=>document.getElementById(id);
let panels=[],board=[],landscape=false;
const roof=$('roof'),rail=$('rail'),status=$('demo-status');
function drawRoof(){
 for(const [i,b] of [...roof.children].entries()){b.setAttribute('aria-pressed',String(panels.includes(i)));b.setAttribute('aria-label','Позиция '+(i+1)+(panels.includes(i)?': панел':': свободна'));}
 $('solar-count').textContent=panels.length+' / '+PANELS+' панела';roof.classList.toggle('landscape',landscape);$('solar-orientation').textContent=landscape?'Хоризонтално':'Вертикално';$('rotate').setAttribute('aria-pressed',String(landscape));
}
function drawBoard(){
 for(const [i,b] of [...rail.children].entries()){const device=board.find(x=>x.start<=i&&i<x.start+x.width);b.setAttribute('aria-pressed',String(Boolean(device)));b.textContent=device?(i===device.start?'Апарат '+device.width+'M':'↳'):'М'+(i+1);b.setAttribute('aria-label','Модул '+(i+1)+(device?': зает, премахни апарат':': свободен'));}
 $('electric-count').textContent=board.reduce((sum,x)=>sum+x.width,0)+' / '+SLOTS+' модула';
}
for(let i=0;i<PANELS;i++){const b=document.createElement('button');b.type='button';b.onclick=()=>{panels=toggle(panels,i);drawRoof();};roof.append(b);}
for(let i=0;i<SLOTS;i++){const b=document.createElement('button');b.type='button';b.onclick=()=>{if(board.some(x=>x.start<=i&&i<x.start+x.width)){board=remove(board,i);status.textContent='Апаратът е премахнат.';}else{const next=place(board,i,Number($('device').value));if(!next){status.textContent='Няма достатъчно съседни свободни модули на този ред.';return;}board=next;status.textContent='Апаратът е поставен.';}drawBoard();};rail.append(b);}
$('fill-roof').onclick=()=>{panels=Array.from({length:PANELS},(_,i)=>i);drawRoof();};
$('clear-roof').onclick=()=>{panels=[];drawRoof();};$('rotate').onclick=()=>{landscape=!landscape;drawRoof();};
$('clear-board').onclick=()=>{board=[];status.textContent='Таблото е изчистено.';drawBoard();};
function mode(name){for(const x of ['solar','electric']){$(x).hidden=x!==name;$('mode-'+x).setAttribute('aria-pressed',String(x===name));}}
$('mode-solar').onclick=()=>mode('solar');$('mode-electric').onclick=()=>mode('electric');
mode(new URLSearchParams(location.search).get('mode')==='electric'?'electric':'solar');drawRoof();drawBoard();
})();
