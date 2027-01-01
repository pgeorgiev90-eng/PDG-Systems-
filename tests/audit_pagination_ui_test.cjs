const {JSDOM}=require(process.env.PDG_JSDOM||'jsdom');
const fs=require('node:fs'),assert=require('node:assert/strict');
const products=Array.from({length:989},(_,i)=>({id:i+1,name:'Артикул '+String(i+1).padStart(4,'0'),brand:'Test',category:'Инвертори',code:'Item'+(i+1),price:100+i}));
const html=fs.readFileSync('catalog.html','utf8').replace(/<script\b[^>]*src=[^>]*><\/script>/g,'');
const pause=ms=>new Promise(r=>setTimeout(r,ms));
async function start(query,{productFailure=false,facetsFailure=false}={}){
 let fail=productFailure,errors=[];
 const dom=new JSDOM(html,{url:'https://pdgsystems.bg/catalog.html?'+query,runScripts:'dangerously',beforeParse(w){
  w.matchMedia=()=>({matches:false,addEventListener(){}});w.addEventListener('error',e=>errors.push(e.message));
  w.fetch=async url=>String(url).includes('catalog-facets')?{ok:!facetsFailure,json:async()=>({items:{}})}:{ok:!fail,json:async()=>({products,prices_visible:true})};
 }});
 const w=dom.window,d=w.document;for(const f of ['catalog-sections.js','catalog-filter-core.js','catalog-card.js','catalog-app.js'])w.eval(fs.readFileSync(f,'utf8'));
 await pause(80);
 return {w,d,errors,recover:()=>{fail=false;}};
}
function ids(d){return [...d.querySelectorAll('#products article .product-link')].map(a=>Number(new URL(a.href).searchParams.get('id')));}
(async()=>{
 for(const page of [2,10,14,999]){
  const {w,d,errors}=await start('sort=price_asc&page='+page);
  const p=Math.min(page,42);assert.equal(ids(d)[0],(p-1)*24+1);assert.equal(ids(d).length,Math.min(24,989-(p-1)*24));assert.equal(new URL(w.location.href).searchParams.get('page'),String(p));assert.deepEqual(errors,[]);w.close();
 }
 const {w,d,errors}=await start('sort=price_asc&page=2');
 const [prev,next]=d.querySelectorAll('.catalog-pagination button');
 next.click();assert.equal(ids(d)[0],49);assert.equal(new URL(w.location.href).searchParams.get('page'),'3');
 w.history.back();await pause(80);assert.equal(ids(d)[0],25);
 w.history.forward();await pause(80);assert.equal(ids(d)[0],49);
 prev.click();assert.equal(ids(d)[0],25);
 d.querySelector('#more').click();assert.equal(ids(d).length,48);assert.equal(ids(d)[0],25);
 const search=d.querySelector('#search');search.value='Item1';search.dispatchEvent(new w.Event('input'));await pause(250);assert.equal(ids(d)[0],1);assert.equal(new URL(w.location.href).searchParams.get('page'),null);
 assert.deepEqual(errors,[]);w.close();
 const fallback=await start('page=2',{facetsFailure:true});assert.equal(ids(fallback.d).length,24);assert.match(fallback.d.querySelector('.filter-note').textContent,/временно/);fallback.w.close();
 const failure=await start('page=2',{productFailure:true});assert.equal(ids(failure.d).length,0);const retry=[...failure.d.querySelectorAll('button')].find(b=>b.textContent==='Опитай отново');assert(!retry.hidden);failure.recover();retry.click();await pause(80);assert.equal(ids(failure.d).length,24);assert.equal(new URL(failure.w.location.href).searchParams.get('page'),'2');failure.w.close();
 console.log('PASS: direct URLs, filters, back/forward, more, facet degradation, retry');
})().catch(e=>{console.error(e);process.exitCode=1;});
