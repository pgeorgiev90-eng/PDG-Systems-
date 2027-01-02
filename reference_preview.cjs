const {chromium}=require('playwright');
const {readFileSync,existsSync,mkdirSync}=require('fs');
const {resolve,extname,join}=require('path');
const [rootArg,kind]=process.argv.slice(2);
const root=resolve(rootArg),clima=kind==='clima';
const mime={'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.webp':'image/webp','.jpg':'image/jpeg','.svg':'image/svg+xml','.png':'image/png','.ico':'image/x-icon','.js':'application/javascript'};
(async()=>{
  const opt={headless:true,args:['--no-sandbox','--disable-dev-shm-usage']};if(process.env.CHROME_BIN)opt.executablePath=process.env.CHROME_BIN;
  const browser=await chromium.launch(opt);
  try{
    const context=await browser.newContext({javaScriptEnabled:true,deviceScaleFactor:1,reducedMotion:'no-preference'});
    await context.route('**/*',async r=>{
      const u=new URL(r.request().url());if(u.hostname!=='pdg-fixture.test')return r.abort();
      const f=resolve(root,decodeURIComponent(u.pathname).replace(/^\//,'')||'index.html');
      if(extname(f)==='.js'&&u.pathname!=='/pdg-energy-motion.js')return r.abort();
      if(!f.startsWith(root+'/')||!existsSync(f)||!mime[extname(f)])return r.fulfill({status:404,body:''});
      return r.fulfill({status:200,contentType:mime[extname(f)],body:readFileSync(f)});
    });
    const page=await context.newPage();mkdirSync('reference-preview',{recursive:true});
    const result=[];
    for(const [w,h] of [[1344,756],[390,844],[320,760],[768,1024],[1440,900]]){
      await page.setViewportSize({width:w,height:h});
      await page.goto('http://pdg-fixture.test/index.html',{waitUntil:'load'});
      await page.locator('.pdg-energy-motion').waitFor({state:'visible'});
      await page.evaluate(async()=>{await document.querySelector('.pdg-energy-image').decode();});
      const m=await page.evaluate(clima=>{
        const box=e=>{if(!e)return null;const b=e.getBoundingClientRect();return {x:Math.round(b.x),y:Math.round(b.y),width:Math.round(b.width),height:Math.round(b.height)}};
        const header=document.querySelector('header'),h=document.querySelector(clima?'#clima-business-title':'.pdg-business-intro h1'),hero=document.querySelector(clima?'.clima-business-intro':'.pdg-business-intro'),image=document.querySelector(clima?'.clima-design-media img':'.pdg-design-hero-main'),cards=document.querySelector(clima?'.home-solutions':'.quick-tools');
        return {width:innerWidth,scrollWidth:document.documentElement.scrollWidth,header:box(header),hero:box(hero),heading:box(h),headingFont:getComputedStyle(h).fontSize,heroImage:box(image),heroImageLoaded:image.complete&&image.naturalWidth>0,cards:box(cards),firstCard:box(cards?.firstElementChild),cssLoaded:!!document.querySelector('link[href="/pdg-reference-v2.css"]')?.sheet,headerItems:[...header.querySelectorAll('a[href],button,form')].map(e=>e.getAttribute('href')||e.id||e.getAttribute('action')),overflow:[...document.querySelectorAll('body *')].filter(e=>e.getBoundingClientRect().right>innerWidth+2&&e.getClientRects().length&&!e.closest('[hidden],dialog:not([open])')).slice(0,8).map(e=>({tag:e.tagName,id:e.id,cls:String(e.className),right:Math.round(e.getBoundingClientRect().right)}))};
      },clima);
      result.push(m);console.log('REFERENCE_GEOMETRY',JSON.stringify(m));
      if(w===1344||w===390)await page.screenshot({path:join('reference-preview',kind+'-'+w+'.png')});
    }
    require('fs').writeFileSync('reference-preview/geometry.json',JSON.stringify(result,null,2));
    // Browser-level checks: actual pixels move; pause stops movement; reduced motion uses static SVG.
    await page.setViewportSize({width:1344,height:756});
    await page.goto('http://pdg-fixture.test/index.html',{waitUntil:'load'});
    const img=page.locator('.pdg-energy-image'), button=page.locator('.pdg-energy-motion');
    await button.waitFor({state:'visible'});
    async function decoded(){await img.evaluate(n=>n.decode());}
    async function frames(){
      await decoded();
      const one=await img.screenshot({animations:'allow'});
      await page.waitForTimeout(470);
      const two=await img.screenshot({animations:'allow'});
      return !one.equals(two);
    }
    const checks={};
    checks.thumbnailsLoaded=await page.evaluate(async clima=>{
      const cards=[...document.querySelectorAll(clima?'.home-solutions>a':'.quick-tools>a')];
      const loaded=await Promise.all(cards.map(async card=>{
        const bg=getComputedStyle(card,clima?'::before':'::after').backgroundImage;
        const match=bg.match(/url\(["']?(.*?)["']?\)/);
        if(!match||!match[1].includes('pdg-thumb-'))return false;
        const v=new Image();v.src=match[1];
        try{await v.decode();return v.naturalWidth===200&&v.naturalHeight===140}catch{return false}
      }));return loaded.length===3&&loaded.every(Boolean);
    },clima);
    checks.animatedSource=(await img.getAttribute('src')).endsWith('pdg-energy-flow.svg');
    checks.animationMoves=await frames();
    await button.focus();await page.keyboard.press('Space');
    await decoded();
    checks.keyboardPause=(await button.getAttribute('aria-pressed'))==='true'&&(await img.getAttribute('src')).endsWith('-still.svg');
    checks.pauseStatic=!(await frames());
    await page.keyboard.press('Enter');await decoded();
    checks.keyboardResume=(await button.getAttribute('aria-pressed'))==='false'&&(await frames());
    await page.emulateMedia({reducedMotion:'reduce'});await page.waitForTimeout(150);await decoded();
    checks.preferenceChange=(await img.getAttribute('src')).endsWith('-still.svg')&&!(await frames());
    await page.reload({waitUntil:'load'});await button.waitFor({state:'visible'});await decoded();
    checks.reducedMotionOnLoad=(await img.getAttribute('src')).endsWith('-still.svg')&&(await button.isDisabled())&&!(await frames());
    await img.screenshot({path:join('reference-preview',kind+'-diagram.png')});
    // Test the fallback when the enhancement script is absent.
    await page.route('**/pdg-energy-motion.js',r=>r.abort());
    await page.reload({waitUntil:'load'});
    await decoded();
    checks.noScriptFallback=(await img.getAttribute('src')).endsWith('-still.svg')&&!(await button.isVisible())&&!(await frames());
    // Inspect the SVG itself, including callout label bounds, at native vector size.
    const vectorPage=await context.newPage();
    await vectorPage.goto('http://pdg-fixture.test/'+(clima?'img':'assets')+'/pdg-energy-flow.svg');
    const labels=await vectorPage.evaluate(()=>{
      return [...document.querySelectorAll('.tag')].flatMap(rect=>{
        const rb=rect.getBBox(),failures=[];let n=rect.nextElementSibling;
        while(n&&(n.localName==='text'||n.localName==='circle')){
          if(n.localName==='text'){
            const b=n.getBBox();
            if(b.x<rb.x-1||b.x+b.width>rb.x+rb.width-3||b.y<rb.y-1||b.y+b.height>rb.y+rb.height+1)failures.push({text:n.textContent,box:{x:b.x,width:b.width},frame:{x:rb.x,width:rb.width}});
          }n=n.nextElementSibling;
        }return failures;
      });
    });
    checks.labelBounds=labels.length===0;
    Object.assign(checks,await vectorPage.evaluate(clima=>{
      const result={noSunArrows:!document.querySelector('[marker-end="url(#arrow-solar)"]')};
      if(!clima){
        result.noVisibleSystemText=document.querySelectorAll('text').length===0;
        const a=document.querySelector('#systems-inverter rect').getBoundingClientRect(),b=document.querySelector('#systems-battery rect').getBoundingClientRect();
        result.deviceAlignment=Math.abs(a.y-b.y)<.01&&Math.abs(a.bottom-b.bottom)<.01&&Math.abs(a.width-b.width)<.01&&Math.abs(a.height-b.height)<.01&&b.x>a.right;
      }else{
        const coil=document.querySelector('#floor-meander>path:nth-child(2)'),
          hot=[...document.querySelectorAll('#heatpump-supply>g>path:nth-child(2)')],
          cool=[...document.querySelectorAll('#heatpump-return>g>path:nth-child(2)')];
        const d=coil.getAttribute('d'),p=(path,t)=>path.getPointAtLength(path.getTotalLength()*t),dist=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
        result.continuousMeander=(d.match(/ M /g)||[]).length===0&&(d.match(/ L /g)||[]).length===8&&(d.match(/ C /g)||[]).length===7;
        result.connectedCircuit=hot.length===2&&cool.length===2&&dist(p(hot[1],1),p(coil,0))<.1&&dist(p(coil,1),p(cool[0],0))<.1;
        const sample=path=>{const n=Math.max(3,Math.ceil(path.getTotalLength()/2)+1);return Array.from({length:n},(_,i)=>p(path,i/(n-1)))};
        // Strict interior segment intersection excludes intentional joins at endpoints.
        const intersect=(a,b,c,d)=>{
          const x=(p,q,r)=>(q.x-p.x)*(r.y-p.y)-(q.y-p.y)*(r.x-p.x);
          return x(a,b,c)*x(a,b,d)<-1e-5&&x(c,d,a)*x(c,d,b)<-1e-5;
        };
        const pts=[coil,...hot,...cool].map(sample);
        let crossing=false;
        for(let i=0;i<pts.length;i++)for(let j=i;j<pts.length;j++)
          for(let a=1;a<pts[i].length;a++)for(let b=1;b<pts[j].length;b++){
            if(i===j&&Math.abs(a-b)<=1)continue;
            if(intersect(pts[i][a-1],pts[i][a],pts[j][b-1],pts[j][b]))crossing=true;
          }
        result.noPipeCrossings=!crossing;
      }
      return result;
    },clima));
    console.log('ENERGY_LABEL_BOUNDS',JSON.stringify(labels));
    await vectorPage.close();
    console.log('ENERGY_MOTION_CHECKS',JSON.stringify(checks));
    require('fs').writeFileSync('reference-preview/motion.json',JSON.stringify(checks,null,2));
    if(Object.values(checks).some(v=>!v))throw Error('Energy-motion checks failed: '+JSON.stringify(checks));

    if(result.some(m=>!m.heroImageLoaded||!m.cssLoaded||m.scrollWidth>m.width+2))throw Error('Preview visual geometry failed; inspect screenshots before approval');
  }finally{await browser.close()}
})().catch(err=>{console.error(err);process.exit(1)});
