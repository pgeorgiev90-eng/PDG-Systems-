const fs=require('node:fs');const path=require('node:path');const assert=require('node:assert/strict');const {chromium}=require('playwright');
(async()=>{const browser=await chromium.launch({headless:true});try{
 for(const width of [1344,390,320]){
  const page=await browser.newPage({viewport:{width,height:950},reducedMotion:'no-preference'});
  await page.route('**/*',route=>{const u=new URL(route.request().url());if(u.hostname!=='pdg.test')return route.abort();const file=u.pathname.slice(1)||'index.html';if(fs.existsSync(file)&&fs.statSync(file).isFile())return route.fulfill({path:file});return route.fulfill({status:404,body:''});});
  await page.goto('https://pdg.test/',{waitUntil:'domcontentloaded'});
  const img=page.locator('.pdg-energy-image');await img.waitFor({state:'visible'});
  assert.equal(await page.locator('.pdg-energy-figure button,.pdg-energy-mobile-caption').count(),0);
  for(const [reduced,expected] of [['no-preference','pdg-energy-flow.svg'],['reduce','pdg-energy-flow-still.svg']]){
   await page.emulateMedia({reducedMotion:reduced});await page.waitForFunction(expected=>{const e=document.querySelector('.pdg-energy-image');return e?.complete&&e.naturalWidth>0&&e.currentSrc.endsWith(expected);},expected);
   assert.ok(await img.evaluate(e=>e.getBoundingClientRect().width>180));assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
   console.log('PDG_CLEAN_HERO_BROWSER_PASS',width,reduced);
  }
  await page.close();
 }
}finally{await browser.close()}})().catch(e=>{console.error(e);process.exit(1)});
