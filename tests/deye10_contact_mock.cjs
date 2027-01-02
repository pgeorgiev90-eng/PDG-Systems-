const a=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
let focused=false,reset=false,status='',cb,n=0;
const posts=[];
const form={action:'/api/contact-enquiries.php',elements:{namedItem:()=>({focus(){focused=true}})},querySelector:()=>({}),addEventListener:(e,f)=>{if(e==='submit')cb=f},reset(){reset=true}};
const statusEl={textContent:''};
const document={getElementById:id=>id==='contactForm'?form:statusEl,querySelectorAll:()=>[]};
const fetch=async(url,opts)=>{
  if(!opts||!opts.method||opts.method==='GET')return{ok:true,json:async()=>({request_key:'k',csrf:'csrf'})};
  n++;const b=JSON.parse(opts.body);posts.push(b);
  if(n===1)return{ok:false,status:422,json:async()=>({error:'invalid_contact',field:'phone'})};
  return{ok:true,status:201,json:async()=>({ok:true,reference:'FIXTURE'})};
};
const ctx={document,fetch,location:{search:''},URLSearchParams,window:{},FormData:class{constructor(f){return [['phone','+359000000000'],['message','Deye 10 kW'],['name','Fixture'],['email','x@example.invalid'],['website','']]}},console};
vm.runInNewContext(fs.readFileSync(process.argv[2],'utf8'),ctx);
(async()=>{
  await cb({preventDefault(){}});
  a.ok(focused,'focus');a.ok(statusEl.textContent.includes('телефон'),'status phone');a.ok(!reset,'no reset first');
  await cb({preventDefault(){}});
  a.ok(reset,'reset second');a.ok(statusEl.textContent.includes('FIXTURE'),'reference');
  a.equal(posts.length,2,'two POSTs');
  a.equal(posts[0].phone,'+359000000000');a.equal(posts[0].message,'Deye 10 kW');a.equal(posts[0].request_key,'k');
  console.log('PASS');
})();
