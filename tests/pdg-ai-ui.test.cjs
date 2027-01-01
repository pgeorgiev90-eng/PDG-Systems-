const {chromium}=require('playwright');
const http=require('node:http'), fs=require('node:fs'),path=require('node:path'), assert=require('node:assert/strict');
const root=process.cwd();
const templates=JSON.parse(fs.readFileSync(path.join(root,'scripts/pdg_ai_pages.json'),'utf8'));
for(const template of templates){
  const html=fs.readFileSync(path.join(root,template),'utf8');
  assert.equal((html.match(/pdg-ai-chat-widget:start/g)||[]).length,1,template);
  assert.equal((html.match(/src="\/pdg-ai-widget\.js\?v=global-20270101"/g)||[]).length,1,template);
  assert.equal((html.match(/id="pdg-ai-chat-link"/g)||[]).length,0,template);
}
console.log('PDG_AI_SOURCE_TEMPLATES_PASS',templates.length);

const server=http.createServer((req,res)=>{
 const url=new URL(req.url,'http://localhost');
 if(url.pathname==='/api/site-ai-chat.php'){
   res.setHeader('content-type','application/json');
   if(url.searchParams.get('op')==='submit')res.end(JSON.stringify({id:'local-ui-test'}));
   else res.end(JSON.stringify({status:'done',model:'qwen4-35b-a3b-ud-q4_k_m',answer:JSON.stringify({version:1,kind:'requested',text:'Тестов отговор за клиент. Това е симулирана оферта.',items:[{id:1,name:'Тестов инвертор с много дълго продуктово наименование 10 kW трифазен хибриден',quantity:1,code:'TEST-10KW',unit_cents:10000}]})}));
   return;
 }
 const file=path.join(root,url.pathname==='/'?'index.html':url.pathname==='/ai-chat.html'?'ai-chat/index.html':url.pathname.slice(1));
 if(fs.existsSync(file)&&fs.statSync(file).isFile()){
  const ext=path.extname(file);res.setHeader('content-type',({'html':'text/html; charset=utf-8','.html':'text/html; charset=utf-8','.js':'application/javascript; charset=utf-8','.webp':'image/webp','.css':'text/css'}[ext]||'application/octet-stream'));res.end(fs.readFileSync(file));
 }else{res.statusCode=404;res.end('');}
});
(async()=>{
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const origin='http://127.0.0.1:'+server.address().port;
 const browser=await chromium.launch({...(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{}),headless:true,args:['--no-sandbox']});
 try{
 for(const [w,h,route] of [[320,568,'/'],[390,844,'/'],[430,932,'/shop.html'],[1366,768,'/shop.html'],[844,390,'/'],[390,844,'/catalog.html'],[390,844,'/photovoltaic-systems.html'],[390,844,'/pokupka-na-izplashtane.html'],[390,844,'/poveritelnost.html']]){
  const page=await browser.newPage({viewport:{width:w,height:h},isMobile:w<600,hasTouch:w<600,reducedMotion:'reduce'});
  await page.goto(origin+route,{waitUntil:'domcontentloaded'});
  await page.locator('#pdg-ai-chat-link').waitFor({state:'visible'});
  const legacy=await page.locator('#pdg-launch').count();
  assert.equal(await page.locator('#pdg-ai-chat-link:visible').count(),1);
  assert.equal(await page.locator('#pdg-launch:visible').count(),0);
  await page.waitForFunction(()=>{const img=document.querySelector('#pdg-ai-chat-link img');return img?.complete&&img.naturalWidth>0;});
  console.log('LAUNCH_GEOMETRY',route,await page.evaluate(()=>{
    const e=document.getElementById('pdg-ai-chat-link'), r=e.getBoundingClientRect(), v=visualViewport, c=getComputedStyle(e);
    const hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);
    return JSON.stringify({rect:{x:r.x,y:r.y,w:r.width,h:r.height},inner:[innerWidth,innerHeight],client:[document.documentElement.clientWidth,document.documentElement.clientHeight],scroll:[scrollX,scrollY,document.documentElement.scrollWidth],vv:[v.width,v.height,v.offsetLeft,v.offsetTop,v.scale],position:c.position,pointer:c.pointerEvents,hit:hit?.id||hit?.className||hit?.tagName});
  }));
  await page.locator('#pdg-ai-chat-link').click({timeout:8000});
  assert.equal(await page.locator('#pdg-ai-chat-panel').evaluate(d=>d.open),true);
  const frame=page.frameLocator('#pdg-ai-chat-frame');
  const field=frame.locator('#question'),send=frame.locator('button[type=submit]');
  await field.waitFor({state:'visible'});
  const bounds=await page.locator('#pdg-ai-chat-panel').boundingBox();
  assert(bounds.x>=-1&&bounds.y>=-1&&bounds.x+bounds.width<=w+1&&bounds.y+bounds.height<=h+1,JSON.stringify(bounds));
  assert.equal(await field.evaluate(e=>parseFloat(getComputedStyle(e).fontSize)),16);
  const buttonBounds=await send.boundingBox(); assert(buttonBounds.y+buttonBounds.height<=h+1,JSON.stringify(buttonBounds));
  if(w===390&&route==='/'){
   await field.fill('Покажи подходящ тестов инвертор');
   await send.click();
   await frame.locator('.offer-row').waitFor({timeout:15000});
   assert.equal(await frame.locator('.offer-row').count(),1);
   const widths=await frame.locator('#messages').evaluate(e=>({scroll:e.scrollWidth,client:e.clientWidth}));
   assert(widths.scroll<=widths.client+1,JSON.stringify(widths));
   await page.screenshot({path:'/tmp/pdg-mobile-test.png'});
   // Simulated reduced viewport, as when a keyboard occupies the lower screen.
   await page.setViewportSize({width:390,height:420});
   await page.waitForTimeout(150);
   const keyboard=await send.boundingBox(); assert(keyboard.y+keyboard.height<=421,JSON.stringify(keyboard));
   await page.setViewportSize({width:390,height:844});
  }
  if(legacy){
    await page.locator('#pdg-ai-chat-guide').click();
    assert.equal(await page.locator('#pdg-ai-guide #pdg-panel:visible').count(),1);
    await page.locator('#pdg-ai-guide #pdg-menu button').first().click();
    assert((await page.locator('#pdg-ai-guide #pdg-msg').innerText()).includes('PDG Solar CAD'));
    await page.locator('#pdg-ai-chat-guide').click();
    assert.equal(await field.isVisible(),true);
  }
  await page.locator('#pdg-ai-chat-close').click();
  assert.equal(await page.locator('#pdg-ai-chat-panel').evaluate(d=>d.open),false);
  assert.equal(await page.locator('#pdg-ai-chat-link').evaluate(a=>document.activeElement===a),true);
  await page.locator('#pdg-ai-chat-link').click();
  assert.equal(await field.isVisible(),true);
  if(w===390&&route==='/')assert.equal(await frame.locator('.offer-row').count(),1);
  if(w===1366)await page.screenshot({path:'/tmp/pdg-desktop-test.png'});
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('#pdg-ai-chat-panel').evaluate(d=>d.open),false);
  console.log('PASS',w,h,route);
  await page.close();
 }
 }finally{await browser.close();server.close();}
})().catch(err=>{console.error(err);server.close();process.exitCode=1;});
