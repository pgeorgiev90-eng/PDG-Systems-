'use strict';
// Execute actual quote UI and core with synthetic DOM, catalog and project.
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const core=fs.readFileSync(path.join(__dirname,'../electrical-quote-core.js'),'utf8');
const source=fs.readFileSync(path.join(__dirname,'../electrical-quote.js'),'utf8');
const make=tag=>({tag,id:'',children:[],textContent:'',disabled:false,open:false,classList:{add(){},remove(){},toggle(){}},append(...nodes){this.children.push(...nodes)},after(node){this.afterNode=node},replaceChildren(...nodes){this.children=nodes;this.textContent=''},setAttribute(){},showModal(){this.open=true},close(){this.open=false}});
function fixture({price=12,online=true,shopHooks,refreshFails=false,stuckReady=false}={}){
 const byId=new Map(),created=[],toolbar=make('toolbar'),body=make('body');
 const $=id=>{if(!byId.has(id))byId.set(id,make(id));return byId.get(id)};
 let fetchCount=0,refreshCount=0;
 const catalog={ready:stuckReady?new Promise(()=>{}):Promise.resolve(),online:()=>online,find:sku=>({sku,name:'Synthetic',unitPrice:price}),rate:()=>null};
 if(shopHooks){catalog.refreshPrices=async()=>{refreshCount++;if(refreshFails)throw Error('offline')};catalog.shopOnline=()=>true}
 const project={project:'Synthetic',cabinet:{sku:'TEST01'},items:[],busbars:[]};
 const context=vm.createContext({document:{body,createElement:tag=>{const el=make(tag);created.push(el);return el},querySelector:()=>toolbar,addEventListener(){}},$,PDGCad:{project:()=>project},PDGElectricCatalog:catalog,PDGBusbar:{length:()=>0},MutationObserver:class{observe(){}},requestAnimationFrame:fn=>fn(),setTimeout:(fn,ms)=>setTimeout(fn,stuckReady?1:ms),clearTimeout,fetch:async()=>{fetchCount++;throw Error('network blocked')},window:{print(){throw Error('no real print')}},console});
 vm.runInContext(core,context);vm.runInContext(source,context);
 const open=created.find(x=>x.id==='openQuote'),dialog=created.find(x=>x.id==='cadQuote');
 return {open,dialog,$,catalog,project,fetchCount:()=>fetchCount,refreshCount:()=>refreshCount,summary:()=> $('quoteTotals').children.map(x=>x.textContent).join(' ')};
}
(async()=>{
 let x=fixture();await x.open.onclick();
 assert(x.dialog.open);assert(!x.open.disabled);assert.match(x.summary(),/не е потвърдена/);assert(!x.$('sendEnquiry').disabled);
 x=fixture({stuckReady:true});await x.open.onclick();assert(x.dialog.open);assert(!x.open.disabled);assert.match(x.summary(),/не е потвърдена/);
 x=fixture({shopHooks:true,refreshFails:true});await x.open.onclick();
 assert(x.dialog.open);assert(!x.open.disabled);assert.equal(x.refreshCount(),1);assert.match(x.summary(),/не е потвърдена/);
 x=fixture({shopHooks:true});await x.open.onclick();assert(x.dialog.open);assert.equal(x.refreshCount(),1);assert.doesNotMatch(x.summary(),/не е потвърдена/);
 x=fixture({price:null,online:false});await x.open.onclick();assert(x.dialog.open);assert.match(x.summary(),/по запитване/);assert(x.$('sendEnquiry').disabled);
 x=fixture({price:'invalid'});await x.open.onclick();assert.match(x.summary(),/по запитване/);
 x=fixture({price:Number.MAX_VALUE});await x.open.onclick();
 assert(x.dialog.open);assert.match(x.summary(),/не може да бъде изчислена/);assert(x.$('sendEnquiry').disabled);assert(x.$('quoteCsv').disabled);assert(x.$('quotePrint').disabled);
 assert.match(x.open.afterNode.textContent,/не може да бъде изчислена/);await x.$('electricEnquiry').onsubmit({preventDefault(){}});assert.equal(x.fetchCount(),0);
 x=fixture();await x.open.onclick();x.project.items=[{sku:'TEST01',name:'Synthetic'}];x.catalog.find=sku=>({sku,name:'Synthetic',unitPrice:Number.MAX_VALUE});
 await x.$('electricEnquiry').onsubmit({preventDefault(){}});assert.equal(x.fetchCount(),0);assert(x.$('sendEnquiry').disabled);
 console.log('PASS: 8 actual quote UI synthetic scenarios; no network, orders or enquiries');
})().catch(err=>{console.error(err);process.exitCode=1});
