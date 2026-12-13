(() => {
'use strict';
if(WebReader.hosted||WebReader.standalone||!globalThis.isSecureContext||!globalThis.Worker||window.top!==window.self)return;
const titles=Object.freeze({'gpt-5.4-mini':'GPT-5.4 mini','gpt-5.4':'GPT-5.4','deepseek-flash':'DeepSeek Flash','deepseek-v4-pro':'DeepSeek V4 Pro'});
let port,shared=false,seq=0;
const pending=new Map();
const script=new URL('./reader/ai-worker.js?v=3.0.2',location.href);
function connect(){
 if(port)return;
 let worker;
 if(typeof SharedWorker==='function')try{
   worker=new SharedWorker(script.href,{name:'duidu-api-v1.2'});
   port=worker.port;shared=true;
 }catch{}
 if(!port){worker=new Worker(script.href);port=worker;shared=false;}
 const active=port;
 worker.onerror=()=>{
   if(active!==port)return;
   port=null;
   for(const {reject,timer} of pending.values()){clearTimeout(timer);reject(Error('无法启动精译，请刷新页面或使用本机快译。'));}
   pending.clear();
 };
 port.onmessage=({data:m})=>{
   const req=pending.get(m?.seq);if(!req)return;
   if(m.batch!==undefined){req.progress?.(m.batch);return;}
   clearTimeout(req.timer);pending.delete(m.seq);
   if(m.error)req.reject(Error(m.error));else req.resolve(m.value);
 };
 port.start?.();
}
function call(op,fields={},progress=null){
 return new Promise((resolve,reject)=>{
   connect();const id=++seq;
   const timer=setTimeout(()=>{
     pending.delete(id);
     reject(Error(op==='translate'?'没有收到完整结果，请先核对用量。':'暂时无法连接精译，请刷新后再试。'));
   },op==='translate'?3200000:8500);
   pending.set(id,{timer,resolve,reject,progress});
   port.postMessage({...fields,op,seq:id});
 });
}
window.addEventListener('pagehide',e=>{
 if(e.persisted)return;
 try{port?.postMessage({op:'leave',seq:++seq});}catch{}
});
const stored='duidu-provider-mode-v1';
function preferred(){
 try{const v=localStorage.getItem(stored);return Object.hasOwn(titles,v)?v:'';}catch{return '';}
}
function remember(model){
 try{if(Object.hasOwn(titles,model))localStorage.setItem(stored,model);else localStorage.removeItem(stored);}catch{}
}
globalThis.DuiduAI=Object.freeze({titles,preferred,remember,shared:()=>shared,
  status:()=>call('status'),disconnect:()=>call('forget'),drop:()=>call('drop'),
  configure:(model,key)=>call('connect',{model,key}),
  select:(model,session)=>call('select',{model,session}),
  quote:(model,rows,site)=>call('quote',{model,rows,site}),
  send:(id,approve,allowSite,cb)=>call('translate',{id,approve,allowSite},cb)
});
})();
