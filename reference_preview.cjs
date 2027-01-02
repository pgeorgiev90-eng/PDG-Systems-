const {chromium}=require('playwright');
const {readFileSync,existsSync,mkdirSync}=require('fs');
const {resolve,extname,join}=require('path');
const [rootArg,kind]=process.argv.slice(2);
const root=resolve(rootArg),clima=kind==='clima';
const mime={'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.webp':'image/webp','.jpg':'image/jpeg','.svg':'image/svg+xml','.png':'image/png','.ico':'image/x-icon'};
(async()=>{
  const opt={headless:true,args:['--no-sandbox','--disable-dev-shm-usage']};if(process.env.CHROME_BIN)opt.executablePath=process.env.CHROME_BIN;
  const browser=await chromium.launch(opt);
  try{
    const context=await browser.newContext({javaScriptEnabled:false,deviceScaleFactor:1});
    await context.route('**/*',async r=>{
      const u=new URL(r.request().url());if(u.hostname!=='pdg-fixture.test')return r.abort();
      const f=resolve(root,decodeURIComponent(u.pathname).replace(/^\//,'')||'index.html');
      if(!f.startsWith(root+'/')||!existsSync(f)||!mime[extname(f)])return r.fulfill({status:404,body:''});
      return r.fulfill({status:200,contentType:mime[extname(f)],body:readFileSync(f)});
    });
    const page=await context.newPage();mkdirSync('reference-preview',{recursive:true});
    const result=[];
    for(const [w,h] of [[1344,756],[390,844],[320,760],[768,1024],[1440,900]]){
      await page.setViewportSize({width:w,height:h});
      await page.goto('http://pdg-fixture.test/index.html',{waitUntil:'load'});
      await page.evaluate(async()=>{for(const n of document.querySelectorAll('.pdg-design-hero-media img,.clima-design-media img'))await n.decode();});
      const m=await page.evaluate(clima=>{
        const box=e=>{if(!e)return null;const b=e.getBoundingClientRect();return {x:Math.round(b.x),y:Math.round(b.y),width:Math.round(b.width),height:Math.round(b.height)}};
        const header=document.querySelector('header'),h=document.querySelector(clima?'#clima-business-title':'.pdg-business-intro h1'),hero=document.querySelector(clima?'.clima-business-intro':'.pdg-business-intro'),image=document.querySelector(clima?'.clima-design-media img':'.pdg-design-hero-main'),cards=document.querySelector(clima?'.home-solutions':'.quick-tools');
        return {width:innerWidth,scrollWidth:document.documentElement.scrollWidth,header:box(header),hero:box(hero),heading:box(h),headingFont:getComputedStyle(h).fontSize,heroImage:box(image),heroImageLoaded:image.complete&&image.naturalWidth>0,cards:box(cards),firstCard:box(cards?.firstElementChild),cssLoaded:!!document.querySelector('link[href="/pdg-reference-v2.css"]')?.sheet,headerItems:[...header.querySelectorAll('a[href],button,form')].map(e=>e.getAttribute('href')||e.id||e.getAttribute('action')),overflow:[...document.querySelectorAll('body *')].filter(e=>e.getBoundingClientRect().right>innerWidth+2&&e.getClientRects().length&&!e.closest('[hidden],dialog:not([open])')).slice(0,8).map(e=>({tag:e.tagName,id:e.id,cls:String(e.className),right:Math.round(e.getBoundingClientRect().right)}))};
      },clima);
      result.push(m);console.log('REFERENCE_GEOMETRY',JSON.stringify(m));
      if(w===1344||w===390)await page.screenshot({path:join('reference-preview',kind+'-'+w+'.png')});
    }
    require('fs').writeFileSync('reference-preview/geometry.json',JSON.stringify(result,null,2));
    if(result.some(m=>!m.heroImageLoaded||!m.cssLoaded||m.scrollWidth>m.width+2))throw Error('Preview visual geometry failed; inspect screenshots before approval');
  }finally{await browser.close()}
})().catch(err=>{console.error(err);process.exit(1)});
