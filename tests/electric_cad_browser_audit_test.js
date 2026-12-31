'use strict';
// Real browser with actual quote scripts and SVG sheet renderer. Synthetic project only.
const assert=require('node:assert/strict'),path=require('node:path');
const {chromium}=require('playwright');
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.PDG_CHROMIUM_PATH||undefined,headless:true,args:['--disable-dev-shm-usage']});
 let blocked=0;
 try{
  const page=await browser.newPage();
  await page.route('**/*',r=>{blocked++;return r.abort()});
  await page.setContent('<div class="toolbar"></div><div id="drawing"></div><main id="sheet"></main>');
  await page.evaluate(()=>{
   window.$=id=>document.getElementById(id);
   window.fixturePrice=12;
   window.PDGCad={project:()=>({project:'Synthetic',cabinet:{sku:'TEST01'},items:[],busbars:[]})};
   window.PDGElectricCatalog={ready:Promise.resolve(),online:()=>true,find:sku=>({sku,name:'Synthetic',unitPrice:window.fixturePrice}),rate:()=>null};
   window.PDGBusbar={length:()=>0};
  });
  for(const name of ['electrical-quote-core.js','electrical-quote.js','electrical-schematic-symbols.js','electrical-connections.js'])await page.addScriptTag({path:path.join(__dirname,'..',name)});
  await page.click('#openQuote');
  await page.waitForSelector('#cadQuote[open]');
  assert.match(await page.locator('#quoteTotals').innerText(),/не е потвърдена/);
  assert.equal(await page.locator('#sendEnquiry').isEnabled(),true);
  await page.click('#closeQuote');
  await page.evaluate(()=>{window.fixturePrice=Number.MAX_VALUE});
  await page.click('#openQuote');
  await page.waitForSelector('#cadQuote[open]');
  assert.match(await page.locator('#quoteTotals').innerText(),/не може да бъде изчислена/);
  for(const id of ['sendEnquiry','quoteCsv','quotePrint'])assert.equal(await page.locator('#'+id).isEnabled(),false);
  await page.click('#closeQuote');
  const results=await page.evaluate(()=>{
   const items=['a','b','c'].map((connectionId,i)=>({connectionId,type:'MCB',name:'Synthetic '+i,rating:'16 A',width:1,poles:1,row:0,col:i}));
   const link=(a,b)=>({from:{device:a,side:'bottom',pole:0},to:{device:b,side:'top',pole:0},phase:'L1',bends:[]});
   const links=[link('a','b')],sheet=$('sheet'),results={};
   PDGConnections.validate(items,links);
   const layout=pdgCircuitLayout(items,links);
   results.layout=layout.slots[1].level>layout.slots[0].level&&layout.slots[2].level===0;
   let selected=-1;
   sheet.replaceChildren(pdgTechnicalSheet({items,connections:links,mode:'din'},'Synthetic',i=>selected=i));
   results.rendered=sheet.querySelectorAll('svg [data-sheet-device]').length===3&&sheet.textContent.includes('Записани връзки: 1');
   sheet.querySelector('[data-sheet-device="1"]').dispatchEvent(new MouseEvent('click',{bubbles:true}));
   results.selection=selected===1;
   sheet.replaceChildren(pdgTechnicalSheet({items,connections:[link('a','b'),link('b','a')],mode:'din'},'Synthetic'));
   results.cycle=sheet.textContent.includes('Проверете цикличните връзки')&&sheet.querySelectorAll('[data-sheet-device]').length===3;
   return results;
  });
  assert(Object.values(results).every(Boolean),JSON.stringify(results));assert.equal(blocked,0);
  console.log('PASS: 2 actual Chromium quote-dialog checks and 4 schematic SVG/layout/selection/cycle checks; no network');
 }finally{await browser.close()}
})().catch(err=>{console.error(err);process.exitCode=1});
