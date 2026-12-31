'use strict';
// Run with Node + Playwright and a local Chromium; all network blocked.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const source=fs.readFileSync(path.join(__dirname,'../roof-cad.php'),'utf8');
const read=(a,b)=>{const start=source.indexOf(a),end=source.indexOf(b,start+1);assert(start>=0&&end>start);return source.slice(start,end)};
const actual=[
 read('function rad(d)','function meters'),
 read('function areaHorizontal(','function actualArea'),
 read('function contains(pt,poly)','function panelMoveGroup'),
 read('function translatePanels(','function choosePanel'),
 read('function rotateSelected(','function draw(){'),
 read('function panelFitsRoof(','function roofPanelAngle'),
 read("$('finishPlane').onclick=","$('cancel').onclick=")
].join('\n');
const fixtureCode=`
    const $=id=>document.getElementById(id);
    let planes=[],selected=0,selectedPanel=0,markedPanels=new Set(),draft=[],mode='roof',editVertices=false;
    const msg=text=>$('message').textContent=text;
    const render=()=>{},setMode=value=>{mode=value};
    `+actual+`
    const R=6371008.8,radUnit=Math.PI/180,lat=42.7,lng=23.32;
    const at=([x,y])=>[lat+y/R/radUnit,lng+x/(R*Math.cos(lat*radUnit))/radUnit];
    const panel=(x,y,w=2,h=2,rotation=0)=>{const [lat,lng]=at([x,y]);return {lat,lng,w,h,rotation,power:450}};
    const rectangle=[[0,0],[10,0],[10,10],[0,10]];
    const concave=[[0,0],[10,0],[10,10],[6,10],[6,4],[4,4],[4,10],[0,10]];
    const roof=(shape,panels)=>({path:shape.map(at),panels,azimuth:180,tilt:30});
    const reset=(shape,panels)=>{planes=[roof(shape,panels)];selected=0;selectedPanel=0;markedPanels=new Set(panels.map((_,i)=>i));return planes[0]};
    window.fixture={at,panel,roof,reset,rectangle,concave,fit:panelFitsRoof,
      state:()=>planes,move:(x,y)=>{const [a,b]=at([0,0]),[c,d]=at([x,y]);return translatePanels(planes[0].panels.map(panel=>({panel,roof:planes[0],lat:panel.lat,lng:panel.lng})),c-a,d-b)},
      draft:shape=>{planes=[];selected=-1;draft=shape.map(at);mode='roof'},
      prepare:()=>window.PDGSolarProjectFormat.validProject({version:1,planes}),
    };
    $('rotate').onclick=()=>rotateSelected(90);
    $('move').onclick=()=>window.fixture.move(3,0);
  `;
const checksFn=()=>{
    const f=fixture,results={};let p=f.reset(f.rectangle,[f.panel(1,2)]);
    results.boundary=f.fit(p.panels[0],p.path)&&f.fit(f.panel(5,9),p.path);
    p=f.reset(f.concave,[f.panel(5,8,6,2)]);results.notch=!f.fit(p.panels[0],p.path);
    p=f.reset(f.rectangle,[f.panel(5,5)]);results.validMove=f.move(1,0)&&f.prepare();
    p=f.reset(f.rectangle,[f.panel(2,5),f.panel(8,5)]);const before=JSON.stringify(p.panels);
    document.getElementById('move').click();results.groupRollback=JSON.stringify(p.panels)===before;
    p=f.reset(f.rectangle,[f.panel(5,5,1,3)]);document.getElementById('rotate').click();results.validRotate=p.panels[0].rotation===90&&f.prepare();
    p=f.reset(f.rectangle,[f.panel(.75,5,1,3),f.panel(5,5,1,3)]);document.getElementById('rotate').click();results.rotateRollback=p.panels.every(p=>p.rotation===0);
    p=f.reset(f.rectangle,[f.panel(5,5)]);const initially=f.fit(p.panels[0],p.path);p.path[1][0]=p.path[0][0];p.path[1][1]=p.path[0][1];results.inPlaceInvalid=initially&&!f.fit(p.panels[0],p.path);
    f.draft([[0,0],[10,10],[0,10],[8,0]]);document.getElementById('finishPlane').click();results.invalidDraft=f.state().length===0;
    f.draft(f.rectangle);document.getElementById('finishPlane').click();results.validDraft=f.state().length===1&&f.prepare();
    return results;
};
(async()=>{
 let checks;
 if(process.argv.includes('--browser')){
  const {chromium}=require('playwright');
  const browser=await chromium.launch({executablePath:process.env.PDG_CHROMIUM_PATH||undefined,headless:true,args:['--disable-dev-shm-usage']});
  let blocked=0;
  try{
   const page=await browser.newPage();
   await page.route('**/*',r=>{blocked++;return r.abort()});
   await page.setContent('<button id="finishPlane">finish</button><button id="rotate">rotate</button><button id="move">move</button><input id="rotation"><input id="mountScope" value="selected"><input id="mountBrand"><input id="roofType"><input id="mountSystem"><button id="mapEdit"></button><output id="message"></output>');
   await page.addScriptTag({path:path.join(__dirname,'../solar-project-format.js')});
   await page.addScriptTag({content:fixtureCode});
   checks=await page.evaluate(checksFn);
   assert.equal(blocked,0,'no network attempts');
  }finally{await browser.close()}
 }else{
  const elements=new Map();
  const context=vm.createContext({document:{getElementById(id){if(!elements.has(id))elements.set(id,{value:id==='mountScope'?'selected':'',classList:{remove(){}},click(){this.onclick?.()}});return elements.get(id)}}});
  context.window=context;
  vm.runInContext(fs.readFileSync(path.join(__dirname,'../solar-project-format.js'),'utf8'),context);
  vm.runInContext(fixtureCode,context);
  checks=vm.runInContext('('+checksFn.toString()+')()',context);
 }
 console.log(checks);
 assert(Object.values(checks).every(Boolean),'Editor regression');
 console.log('PASS:',Object.keys(checks).length,'actual extracted editor function/DOM cases',process.argv.includes('--browser')?'Chromium':'VM synthetic DOM');
})().catch(err=>{console.error(err);process.exitCode=1});
