const {chromium}=require('playwright'),fs=require('fs'),assert=require('node:assert/strict');
(async()=>{const browser=await chromium.launch({headless:true,...(process.env.PDG_CHROMIUM?{executablePath:process.env.PDG_CHROMIUM}:{})});
for(const width of [1440,390]){const page=await browser.newPage({viewport:{width,height:1000}});let period='today',passwordChange;const errors=[];page.on('pageerror',e=>errors.push(e.message));
await page.route('https://pdg.test/**',async route=>{const url=new URL(route.request().url()),path=url.pathname.slice(1);
if(path.startsWith('api/')){let d={};if(path==='api/admin-ops.php')d={queue:[],state:{orders:[],tasks:[],deliveries:[],notes:[]}};
else if(path==='api/account-draft.php'&&url.searchParams.get('action')==='change_password'){
  passwordChange={csrf:route.request().headers()['x-csrf-token'],body:route.request().postDataJSON()};
  d={ok:true};
}else if(path==='api/account-draft.php')d={user:{id:1,email:'admin@example.test',role:'admin'},csrf:'test'};else if(path==='api/admin-products-draft.php')d={products:[]};else if(path==='api/admin-users.php')d={users:[]};else if(path==='api/admin-stats.php')d={today:0,month:0,live:[],daily:[],popular:[]};else if(path==='api/enquiry-inbox.php')d={unread:2,enquiries:[],csrf:'test'};else if(path==='api/cad-projects.php')d={projects:[],more:false};else if(path==='api/admin-site-metrics.php')d={events:[],categories:[],products:[]};else if(path==='api/project-requests.php')d={requests:[]};else if(path==='api/admin-overview.php'){period=url.searchParams.get('period');d={metrics:{orders:3,unread:2,visits:248,clicks:86,registrations:5,projects:1},pending:3,orders:[{id:1,order_number:'TEST-1',customer_name:'<img src=x onerror=alert(1)>',status:'new',currency:'EUR',total_cents:12000}],daily:Array.from({length:7},(_,i)=>({day:'2026-11-'+String(i+5).padStart(2,'0'),total:10+i})),unavailable:[],updated_at:new Date().toISOString()};}return route.fulfill({json:d});}
if(path==='app-install.js')return route.fulfill({body:''});if(fs.existsSync(path)&&fs.statSync(path).isFile())return route.fulfill({path});return route.fulfill({status:404,body:''});});
await page.goto('https://pdg.test/auth.html');await page.waitForURL('https://pdg.test/admin-dashboard.html');await page.locator('#crm-metric-orders').filter({hasText:'3'}).waitFor();assert.equal(await page.locator('.crm-metric').count(),6);assert.equal(await page.locator('#admin-overview').isVisible(),true);assert.equal(await page.locator('#admin-inbox').isVisible(),false);assert.equal(await page.locator('#crm-recent-orders img').count(),0);
if(width===1440){
  const ops=page.locator('#pdg-ops-panel');
  await page.locator('#pdg-ops-toggle').click();
  await ops.getByRole('button',{name:'Виж пример'}).click();
  const table=ops.locator('.ops-block').filter({hasText:'Приоритети днес'});
  await table.getByText('Екип 1').waitFor();
  // The approved theme is light; keep the two exact computed style assertions and add contrast validation.
  const background=await table.evaluate(el=>getComputedStyle(el).backgroundColor);
  const foreground=await table.getByText('Екип 1').evaluate(el=>getComputedStyle(el).color);
  assert.equal(background,'rgb(255, 255, 255)');
  assert.equal(foreground,'rgb(23, 43, 69)');
  const lum=rgb=>rgb.match(/\d+/g).map(Number).map(v=>{v/=255;return v<=.04045?v/12.92:((v+.055)/1.055)**2.4}).reduce((a,v,i)=>a+v*[.2126,.7152,.0722][i],0);
  assert.ok((lum(background)+.05)/(lum(foreground)+.05)>=4.5,'OPS text contrast');
  await ops.getByRole('button',{name:'Обекти',exact:true}).click();
  await ops.locator('.ops-order-card').first().waitFor();
  await page.locator('#pdg-ops-toggle').click();
}
await page.getByRole('button',{name:'7 дни',exact:true}).click();await page.waitForFunction(()=>document.querySelector('[data-period=week]').getAttribute('aria-pressed')==='true');assert.equal(period,'week');
await page.screenshot({path:'/tmp/admin-crm-'+width+'.png',fullPage:false});
if(width===390){assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,'mobile must not overflow');await page.getByRole('button',{name:'Още',exact:true}).click();assert.equal(await page.locator('body').evaluate(e=>e.classList.contains('crm-menu-open')),true);}
if(width===390)await page.getByRole('button',{name:'Още',exact:true}).click();
await page.getByRole('button',{name:'Смяна на паролата',exact:true}).click();
const dialog=page.getByRole('dialog',{name:'Смяна на паролата'});
await dialog.getByLabel('Текуща парола').fill('example-current-password');
await dialog.getByLabel('Нова парола',{exact:true}).fill('example-updated-password');
await dialog.getByLabel('Потвърди новата парола').fill('example-mismatched-password');
await dialog.getByRole('button',{name:'Запази паролата'}).click();
await dialog.getByText('Новата парола и потвърждението не съвпадат.').waitFor();
assert.equal(passwordChange,undefined);
await dialog.getByLabel('Потвърди новата парола').fill('example-updated-password');
await dialog.getByRole('button',{name:'Запази паролата'}).click();
await dialog.waitFor({state:'hidden'});
assert.deepEqual(passwordChange,{csrf:'test',body:{password:'example-current-password',new_password:'example-updated-password'}});
await page.getByText('Паролата е сменена успешно.').waitFor();
if(width===390)await page.getByRole('button',{name:'Още',exact:true}).click();
await page.locator('.pdg-admin-nav a[data-view="admin-inbox"]').click();await page.locator('#admin-inbox').waitFor({state:'visible'});assert.equal(await page.locator('#admin-overview').isVisible(),false);
await page.goto('https://pdg.test/admin-dashboard.html#admin-settings');await page.locator('#admin-product-fields').waitFor({state:'visible'});
await page.goto('https://pdg.test/admin-orders.html');await page.locator('.crm-brand').waitFor();assert.equal(await page.locator('.pdg-admin-nav').count(),1);
assert.deepEqual(errors,[]);await page.close();}
await browser.close();console.log('PASS: desktop/mobile, six cards, periods, routing, settings, safe customer text, no overflow, subpage shell');})().catch(e=>{console.error(e);process.exit(1)});
