import assert from 'node:assert/strict';
const editor=process.env.PDG_CAD_EDITOR;
assert(['solar','electric'].includes(editor));
const editorPage=editor==='solar'?'roof-cad.php':'electrical-cad.php';
const base='http://127.0.0.1:18766';
let n=0;
function session(){return {cookie:'',csrf:''}}
async function call(actor,path,body,csrf=true){
 const res=await fetch(base+path,{
  method:body===undefined?'GET':'POST',
  headers:{...(actor.cookie?{Cookie:actor.cookie}:{}),...(body===undefined?{}:{'Content-Type':'application/json',...(csrf&&actor.csrf?{'X-CSRF-Token':actor.csrf}:{})})},
  ...(body===undefined?{}:{body:JSON.stringify(body)}),redirect:'manual',signal:AbortSignal.timeout(10000)
 });
 const set=res.headers.get('set-cookie');
 if(set?.startsWith('PDGSESSION=')){assert.match(set,/secure/i);assert.match(set,/httponly/i);actor.cookie=set.split(';')[0]}
 const raw=await res.text();
 const data=raw&&res.headers.get('content-type')?.includes('application/json')?JSON.parse(raw):raw;
 return {status:res.status,data,location:res.headers.get('location')};
}
function ok(r,status){assert.equal(r.status,status,typeof r.data==='string'?r.data.slice(0,200):JSON.stringify(r.data));n++;return r.data}
async function login(name){
 const actor=session();
 actor.csrf=ok(await call(actor,'/api/account-draft.php?action=session'),200).csrf;
 ok(await call(actor,'/api/account-draft.php?action=login',{email:name+'@example.invalid',password:'synthetic-cad-password'}),200);
 const data=ok(await call(actor,'/api/account-draft.php?action=session'),200);
 actor.csrf=data.csrf;assert.equal(data.user.email,name+'@example.invalid');return actor;
}
const p=editor==='solar'?{version:1,projectName:'Synthetic CAD',planes:[{path:[[42,23],[42,23.0001],[42.0001,23]],panels:[]}]}:{version:2,project:'Synthetic CAD',items:[],busbars:[]};
const endpoint='/api/my-projects.php';
const anon=session();
const redirect=await call(anon,'/'+editorPage+'?project=1');
ok(redirect,302);assert.match(redirect.location,/auth\.html\?next=/);
ok(await call(anon,endpoint),401);
const a=await login('a'),b=await login('b'),admin=await login('admin');
const page=ok(await call(a,'/'+editorPage),200);assert.match(page,/data-account-user="1"/);
const create={action:'save',editor,name:'Synthetic CAD',project:p};
ok(await call(a,endpoint,create,false),403);
ok(await call(a,endpoint,{...create,project:{...p,version:999}}),422);
const created=ok(await call(a,endpoint,create),200).meta;
assert.equal(created.revision,1);const id=created.id;
const target=endpoint+'?id='+id;
assert.deepEqual(ok(await call(a,target),200).project,p);
ok(await call(b,target),404);
ok(await call(b,endpoint,{...create,id,revision:1}),404);
ok(await call(b,'/api/cad-projects.php?id='+id),403);
assert.equal(ok(await call(admin,'/api/cad-projects.php?id='+id),200).editor,editor);
const changed={...p,...(editor==='solar'?{projectName:'Synthetic edited'}:{project:'Synthetic edited'})};
const updated=ok(await call(a,endpoint,{...create,id,revision:1,name:'Synthetic edited',project:changed}),200).meta;
assert.equal(updated.revision,2);
ok(await call(a,endpoint,{...create,id,revision:1}),409);
assert.deepEqual(ok(await call(a,target),200).project,changed);
const history=ok(await call(a,target+'&view=history'),200);assert.deepEqual(history.versions.map(v=>Number(v.revision)),[2,1]);
const restored=ok(await call(a,endpoint,{action:'restore',id,revision:2,version:1}),200).meta;assert.equal(restored.revision,3);
const shared=ok(await call(a,endpoint,{action:'share',id,revision:3,problem:'Fixture only'}),200).meta;assert.equal(shared.status,'shared');assert.equal(shared.revision,4);
const duplicated=ok(await call(a,endpoint,{action:'duplicate',id,revision:4}),200).meta;assert.notEqual(duplicated.id,id);
const archived=ok(await call(a,endpoint,{action:'archive',id,revision:4,archived:true}),200).meta;assert.equal(archived.archived,true);
ok(await call(a,endpoint,{...create,id,revision:5}),409);
ok(await call(a,endpoint,{action:'delete_selected',projects:[{id,revision:5}]}),200);
ok(await call(a,target),404);
assert.equal(ok(await call(b,endpoint),200).projects.length,0);
ok(await call(a,'/api/account-draft.php?action=logout',{}),200);
ok(await call(a,endpoint),401);
console.log('PASS:',n,'real',editor,'PHP/MySQL account, editor gate, project save/reload, history, owner isolation, share, duplicate, archive, delete, logout cases; synthetic data only');
