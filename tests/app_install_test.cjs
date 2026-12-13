'use strict';
const { JSDOM } = require(process.env.PDG_JSDOM || 'jsdom');
const fs = require('fs'), vm = require('vm'), assert = require('node:assert/strict');
const tick = () => new Promise(setImmediate);

(async () => {
  const dom = new JSDOM('<main><h1>Моите проекти</h1></main>', {
    url: 'https://pdgsystems.bg/my-projects.php', runScripts: 'outside-only',
  });
  const window = dom.window;
  let registration = false;
  Object.defineProperty(window.navigator, 'serviceWorker', {
    value: { register: async () => { registration = true; } },
  });
  window.eval(fs.readFileSync('app-install.js', 'utf8'));
  window.document.dispatchEvent(new window.Event('DOMContentLoaded'));
  await tick();
  assert.equal(registration, false, 'retired install script must not register a worker');
  assert.equal(window.document.querySelector('.pdg-app-offer'), null, 'installation promotions stay retired');
  window.close();
for(const role of ['admin','customer',null]){let destination;const context={AbortController,setTimeout,clearTimeout,fetch:async()=>({ok:true,json:async()=>({user:role?{role}:null})}),location:{search:'',replace:url=>{destination=url;}},document:{getElementById:()=>({})}};vm.runInNewContext(fs.readFileSync('app-launch.js','utf8'),context);await tick();assert.equal(destination,role==='admin'?'/admin-dashboard.html':role?'/my-projects.php':'/auth.html?next=app.html');}
const manifest=JSON.parse(fs.readFileSync('pdg-app.webmanifest'));assert.equal(manifest.start_url,'/app.html');assert.equal(manifest.display,'standalone');for(const icon of manifest.icons)assert(fs.existsSync(icon.src.slice(1)));
const handlers={};let cacheAdds=[],requests=0;const worker={self:{addEventListener:(name,fn)=>handlers[name]=fn,skipWaiting:async()=>{},clients:{claim:async()=>{}}},caches:{open:async()=>({add:async url=>cacheAdds.push(url)}),keys:async()=>[],match:async()=>({offline:true})},fetch:async()=>{requests++;throw Error('offline');}};vm.runInNewContext(fs.readFileSync('pdg-app-sw.js','utf8'),worker);let pending;handlers.install({waitUntil:p=>pending=p});await pending;assert.deepEqual(cacheAdds,['/app-offline.html']);let intercepted=false;handlers.fetch({request:{method:'GET',mode:'cors',url:'/api/my-projects.php'},respondWith:()=>{intercepted=true;}});assert(!intercepted,'private API traffic is never cached or intercepted');handlers.fetch({request:{method:'GET',mode:'navigate'},respondWith:p=>pending=p});assert((await pending).offline);assert.equal(requests,1);
for(const page of ['auth.html','account-draft.html','my-projects.php','admin-dashboard.html','admin-electric.html','admin-orders.html','admin-products-draft.html','admin-preview.html','profile-preview.html','shopping-tools.html','admin-growth.html']){const html=fs.readFileSync(page,'utf8');if(page!=='admin-products-draft.html')assert(html.includes('/pdg-app.webmanifest'),page);assert(!html.includes('/app-install.js?v=3'),page+' retired install script');}
console.log('PASS: Retired installation promotions, role-aware launch, panel integration, icons and no private offline caching');})().catch(e=>{console.error(e);process.exitCode=1;});
