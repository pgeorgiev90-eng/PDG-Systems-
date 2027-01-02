/* Local-only markup/style regression test. The actual checkout/auth/AJAX tests run separately. */
const {chromium}=require('playwright');
const {readFileSync,existsSync,mkdirSync}=require('fs');
const {resolve,extname,join}=require('path');
const assert=require('node:assert/strict');
const [rootArg,baseArg,kind,out]=process.argv.slice(2);
const root=resolve(rootArg),base=resolve(baseArg),clima=kind==='clima';
const widths=[320,390,768,1024,1440,1920];
const paths=clima?['index.html','admin.html','account/index.html','pokupka-na-izplashtane.html','poveritelnost.html']:['index.html','shop.html','catalog.html','product.html','cart.html','auth.html','admin-dashboard.html','admin-orders.html','admin-electric.html','admin-price-history.html','admin-growth.html','shopping-tools.html','photovoltaic-systems.html','electrical-panels.html','help-center.html','pdg-ems/index.html','solax-support.html','deye-support.html','zavarsheni-obekti.html','gotovi-reshenia.html','pokupka-na-izplashtane.html','ai-asistent.html','solar-cad.html','electric-cad.html'];
const mime={'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.webp':'image/webp','.jpg':'image/jpeg','.svg':'image/svg+xml','.png':'image/png','.ico':'image/x-icon'};
(async()=>{
 const options={headless:true,args:['--no-sandbox','--disable-dev-shm-usage']};
 if(process.env.CHROME_BIN)options.executablePath=process.env.CHROME_BIN;
 const browser=await chromium.launch(options);
 const context=await browser.newContext({javaScriptEnabled:false,viewport:{width:1440,height:1000}});
 const page=await context.newPage();
 let folder=base,failed=[];
 await context.route('**/*',async r=>{
   const u=new URL(r.request().url());
   if(u.hostname!=='pdg-fixture.test')return r.abort();
   const rel=decodeURIComponent(u.pathname).replace(/^\//,'')||'index.html';
   const f=resolve(folder,rel);
   if(!f.startsWith(folder+'/')||!existsSync(f)||!mime[extname(f)])return r.fulfill({status:404,body:''});
   return r.fulfill({status:200,contentType:mime[extname(f)],body:readFileSync(f)});
 });
 const measure=async(p,width,dir)=>{
   folder=dir;await page.setViewportSize({width,height:1000});
   await page.goto('http://pdg-fixture.test/'+p,{waitUntil:'load'});
   await page.evaluate(async()=>{for(const img of document.querySelectorAll('.pdg-design-hero-media img,.clima-design-media img')) await img.decode();});
   if(!clima && p.startsWith('admin-'))await page.evaluate(()=>{
     // Test the post-login theme only; never simulate authentication in live app.
     document.body.classList.add('crm-admin');
     const nav=document.querySelector('.pdg-admin-nav');
     if(nav){nav.hidden=false;nav.innerHTML='<a class="crm-brand" href="#">PDG Systems</a><a class="active" href="#overview"><span class="crm-icon">▣</span>Общ преглед</a><a href="#products">Продукти</a>';}
   });
   return page.evaluate(()=>{
      const root=document.documentElement;
      const isVisible=e=>e.getClientRects().length>0&&getComputedStyle(e).visibility!=='hidden'&&getComputedStyle(e).display!=='none';
      const hiddenLeaks=[...document.querySelectorAll('[hidden]')].filter(isVisible).map(e=>e.id||e.className||e.tagName);
      const controls=[...document.querySelectorAll('a[href],button,input:not([type=hidden]),select,textarea')].filter(isVisible).map(e=>[e.id,e.tagName,e.getAttribute('href'),e.getAttribute('name'),(e.textContent||'').trim().slice(0,40)]).filter(x=>x[0]||x[2]||x[3]||x[4]);
      const offenders=[...document.querySelectorAll('body *')].filter(e=>isVisible(e)&&!e.closest('[hidden],.scroll,.table-scroll,.featured-track,dialog:not([open])')&&e.getBoundingClientRect().right>root.clientWidth+2).slice(0,12).map(e=>[e.tagName,e.id,String(e.className),Math.round(e.getBoundingClientRect().right)]);
      const hero=document.querySelector('.pdg-design-hero-main,.clima-design-media img');
      const inset=document.querySelector('.pdg-design-hero-inset'),caption=document.querySelector('.pdg-design-hero-media figcaption');
      const overlaps=!!(inset&&caption&&inset.getBoundingClientRect().bottom>caption.getBoundingClientRect().top+1);
      const theme=document.querySelector('link[href*="pdg-design-"]');
      const h1=document.querySelector('h1');
      return {scroll:root.scrollWidth,client:root.clientWidth,offenders,hiddenLeaks,controls,overlaps,hero:hero?{complete:hero.complete&&hero.naturalWidth>0,visible:isVisible(hero),width:hero.getBoundingClientRect().width}:null,theme:theme?!!theme.sheet:null,h1:h1?getComputedStyle(h1).color:null,background:getComputedStyle(document.body).backgroundColor};
   });
 };
 try{
   for(const p of paths){
     for(const w of widths){
       const old=await measure(p,w,base),now=await measure(p,w,root);
       const issue=[];
       if(now.theme!==true)issue.push('new stylesheet not loaded');
       if(now.scroll>now.client+1 && now.scroll>old.scroll+1)issue.push('horizontal overflow '+old.scroll+' -> '+now.scroll+' offenders '+JSON.stringify(now.offenders));
       if(now.hiddenLeaks.some(x=>!old.hiddenLeaks.includes(x)))issue.push('new hidden leakage');
       const newKeys=new Set(now.controls.map(x=>JSON.stringify(x.slice(0,4))));
       // Text of seasonal CTA may change intentionally. IDs, href, names and element types must remain.
       const missing=old.controls.filter(x=>(x[0]||x[2]||x[3])&&!newKeys.has(JSON.stringify(x.slice(0,4))));
       if(missing.length)issue.push('lost visible control '+JSON.stringify(missing.slice(0,4)));
       if(p==='index.html'&&(!now.hero?.complete||!now.hero.visible||now.hero.width<100))issue.push('hero did not load');
       if(now.overlaps) issue.push('inset overlaps caption');
       if(issue.length)failed.push({page:p,width:w,issue});
       if(out&&[390,1440].includes(w)&&['index.html','admin-dashboard.html','admin.html','shop.html','catalog.html'].includes(p)){
         mkdirSync(out,{recursive:true});await page.screenshot({path:join(out,p.replaceAll('/','-')+'-'+w+'.png'),fullPage:false});
       }
     }
     console.log('VIEWPORT_CHECK',p,widths.join(','));
   }
   console.log(JSON.stringify({kind,pages:paths.length,checks:paths.length*widths.length,failed},null,2));
   assert.equal(failed.length,0,'Visual regression');
   console.log('PDG_DESIGN_BROWSER_PASS');
 }finally{await browser.close()}
})().catch(err=>{console.error(err);process.exit(1)});
