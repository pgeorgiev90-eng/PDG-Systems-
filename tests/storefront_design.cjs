const {chromium}=require('playwright');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(process.argv[2]||'.'),out=process.argv[3]||'/tmp/pdg-store-shots';
const mime={'.html':'text/html;charset=utf-8','.css':'text/css;charset=utf-8','.js':'text/javascript;charset=utf-8','.svg':'image/svg+xml','.jpg':'image/jpeg','.webp':'image/webp','.png':'image/png'};
const products=Array.from({length:989},(_,i)=>({id:i+1,name:'Тестов '+['хибриден инвертор','батериен модул','фотоволтаичен панел','електрически апарат'][i%4]+' '+(i+1),brand:['SolaX','Deye','Enerack','Schrack Technik'][i%4],category:['Инвертори','Батерии','Фотоволтаични панели','Електроапаратура'][i%4],code:'TEST-'+(i+1),price:100+i,imageUrl:'https://pdg-fixture.test/assets/pdg-thumb-shop.svg',description:'Контролен артикул само за локален тест'}));
(async()=>{
 const options={headless:true,args:['--no-sandbox','--disable-dev-shm-usage']};if(process.env.CHROME_BIN)options.executablePath=process.env.CHROME_BIN;
 const browser=await chromium.launch(options);
 const c=await browser.newContext({viewport:{width:1440,height:900}});
 let writes=0,checks=0;
 await c.route('**/*',async r=>{
  const u=new URL(r.request().url());if(u.hostname!=='pdg-fixture.test')return r.abort();
  if(r.request().method()!=='GET'){if(/api\/(cart|checkout|quick-order|financing-quote)\.php/.test(u.pathname))writes++;return r.fulfill({status:403,body:''})}
  const name=u.pathname.slice(1);
  if(name.startsWith('api/')){
   let data={},status=200;
   if(name==='api/products.php')data={products,prices_visible:true};
   else if(name==='api/catalog-facets.php')data={items:{}};
   else if(name==='api/product-details.php')data={product:products[0],fields:[{label:'Мощност',value:'10 kW'}],prices_visible:true,financing_available:true};
   else if(name==='api/cart.php'||name==='api/quick-order.php')data={items:[],count:0};
   else status=401;
   return r.fulfill({status,json:data});
  }
  const f=path.resolve(root,name||'index.html');
  if(f.startsWith(root+'/')&&fs.existsSync(f)&&fs.statSync(f).isFile())return r.fulfill({status:200,contentType:mime[path.extname(f)]||'application/octet-stream',body:fs.readFileSync(f)});
  return r.fulfill({status:404,body:''});
 });
 const p=await c.newPage();fs.mkdirSync(out,{recursive:true});
 async function checkLayout(sel,width,height){
  await p.locator(sel).first().waitFor({state:'visible',timeout:15000});
  const m=await p.evaluate(sel=>{const el=document.querySelector(sel),r=el.getBoundingClientRect();return {w:document.documentElement.clientWidth,scroll:document.documentElement.scrollWidth,y:r.top,h:r.height,hidden:[...document.querySelectorAll('[hidden]')].filter(e=>e.getClientRects().length).map(e=>e.id||e.className),sheet:!!document.querySelector('link[href*="pdg-store-refined-v2.css"]')?.sheet}},sel);
  assert(m.sheet,'new CSS missing');assert(m.scroll<=m.w+1,JSON.stringify({width,sel,m}));assert.equal(m.hidden.length,0,JSON.stringify(m.hidden));
  assert(m.y<height-40,'product below viewport '+JSON.stringify({width,sel,m}));checks++;
  return m;
 }
 try{
  for(const w of [320,390,768,1024,1440,1920]){
   await p.setViewportSize({width:w,height:900});
   await p.goto('http://pdg-fixture.test/shop.html');
   await p.locator('#shop-featured-grid>a').first().waitFor();
   const cookie=p.getByRole('button',{name:'Само необходимите',exact:true});if(await cookie.isVisible())await cookie.click();
   const a=await checkLayout('#shop-featured-grid>a',w,900);
   console.log('SHOP_LAYOUT',w,JSON.stringify(a));
   if([390,1024,1440].includes(w))await p.screenshot({path:path.join(out,'shop-'+w+'.png')});
   assert.equal(await p.locator('.hero').evaluate(e=>getComputedStyle(e).backgroundColor),'rgb(243, 247, 250)');
   if(w>800)assert(await p.locator('.pdg-shop-sidebar').evaluate(e=>e.getBoundingClientRect().right<document.querySelector('#shop-featured-grid').getBoundingClientRect().left));
   if(w>800)assert(a.y<500,'first shop card top '+a.y+' should be within first screen');
   assert.equal(await p.locator('#categories .category-tile').count(),15);
   
   await p.locator('[data-featured-next]').click();await p.waitForFunction(()=>document.querySelector('#shop-featured-page').textContent.includes('2'));checks++;
   await p.locator('#search').fill('TEST-1');await p.locator('#product-search-grid .card').first().waitFor();assert(await p.locator('#shop-featured').isHidden());checks++;
   await p.locator('#search').fill('');await p.locator('#shop-featured-grid>a').first().waitFor();await p.locator('#product-search').waitFor({state:'hidden'});checks++;
   await p.goto('http://pdg-fixture.test/catalog.html?sort=price_asc&page=2');
   await p.locator('#products .card').first().waitFor();
   const b=await checkLayout('#products .card',w,900);
   console.log('CATALOG_LAYOUT',w,JSON.stringify(b));
   if(w>800)assert(b.y<485,'first catalog card should be above fold');
   assert.equal(await p.locator('#products .card').count(),24);
   assert.match(await p.locator('#products .product-link').first().getAttribute('href'),/id=25&/);
   if([390,1440].includes(w))await p.screenshot({path:path.join(out,'catalog-'+w+'.png')});
   if(w<=800){await p.locator('.filter-open').click();assert(await p.locator('.catalog-filter-dialog').isVisible());await p.locator('.filter-close').click();assert(await p.locator('.catalog-filter-dialog').isHidden());checks++;}
   await p.locator('#search').fill('TEST-1');await p.waitForFunction(()=>document.querySelector('#products .product-link')?.getAttribute('href')?.includes('id=1&'));checks++;
   await p.goto('http://pdg-fixture.test/product.html?id=1');
   await p.locator('#product').waitFor();
   await checkLayout('#photo',w,900);
   assert(await p.locator('#add').isVisible());assert(await p.locator('#product-unicredit').isVisible());assert(await p.locator('#product .product-enquiry').isVisible());
   if([390,1440].includes(w))await p.screenshot({path:path.join(out,'product-'+w+'.png')});
   console.log('STOREFRONT_VIEWPORT_PASS',w,'shop first card',Math.round(a.y),'catalog first card',Math.round(b.y));
  }
  assert.equal(writes,0,'Unexpected external mutation');console.log('PDG_STOREFRONT_DESIGN_PASS',checks,'checks; no orders or payments');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exit(1)});
