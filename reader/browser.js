(() => {
'use strict';
let fetcher, dbase, cachedStyle;
const namespace='duidu-web-2-'+(WebReader.hosted?'main':WebReader.standalone?'file':'pages');
const preferenceKey=namespace+'-preferences';
let access={allowed:false,signin:null};
async function call(path,data,signal){
  let r;
  try{
    r=await fetch('/api/'+path,{method:'POST',headers:{'Content-Type':'application/json','X-Duidu':'reader'},
      body:JSON.stringify(data),credentials:'same-origin',cache:'no-store',signal});
  }catch(e){if(e.name==='AbortError')throw e;throw Error('网络连接中断，请检查后重试。');}
  const body=await r.json().catch(()=>null);
  if(!r.ok||!body)throw Error(body?.error||'服务暂时没有响应，请稍后重试。');
  return body;
}
function database(){
  return dbase??=new Promise((resolve,reject)=>{
    const op=indexedDB.open(namespace,1);
    op.onupgradeneeded=()=>op.result.createObjectStore('pages',{keyPath:'id'});
    op.onsuccess=()=>resolve(op.result);
    op.onerror=()=>reject(op.error);
    op.onblocked=()=>reject(Error('请关闭其他对读标签页后重试。'));
  });
}
async function change(operation) {
  const db=await database();
  return new Promise((resolve,reject)=>{
    const tx=db.transaction('pages','readwrite');
    const store=tx.objectStore('pages');let out;
    tx.onabort=tx.onerror=()=>reject(Error('无法使用这个浏览器的存储空间。'));
    tx.oncomplete=()=>resolve(out);
    operation(store,v=>out=v);
  });
}
function list(store,result){
  const r=store.getAll();r.onsuccess=()=>{
    const values=r.result.sort((a,b)=>b.time-a.time);
    values.slice(12).forEach(v=>store.delete(v.id));
    result(values.slice(0,12).map(({content,...other})=>other));
  };
}
function settings(){try{return localStorage.getItem(preferenceKey)||'{}';}catch{return '{}';}}
function download({name,html}){
  const a=document.createElement('a'), url=URL.createObjectURL(new Blob([html],{type:'text/html;charset=utf-8'}));
  a.href=url;a.download=name.replace(/[/\\?%*:|"<>\n]/g,'-')+' · 对读.html';a.rel='noopener';document.body.append(a);a.click();a.remove();
  setTimeout(()=>URL.revokeObjectURL(url),60000);return true;
}
async function browser(op,value=null){
  switch(op){
    case 'boot':{
      const reading=change(list).catch(()=>[]);
      const style=WebReader.standalone?(document.getElementById('readerRules')?.textContent||''):fetch('./reader/reader.css').then(r=>r.ok?r.text():'').catch(()=>'');
      const state=!WebReader.hosted?null:fetch('/api/access',{cache:'no-store',signal:AbortSignal.timeout(5500)})
        .then(r=>r.json()).catch(()=>null);
      const [recent,css,a]=await Promise.all([reading,style,state]);
      if(a)access={allowed:a.allowed===true,signin:typeof a.signin==='string'&&a.signin.startsWith('/signin-with-chatgpt?')?a.signin:null};
      cachedStyle=css;
      return {recent,prefs:settings(),style:css,access};
    }
    case 'title':document.title=value?value+' · 对读':'对读 · 英中对照阅读';return;
    case 'prefs':try{localStorage.setItem(preferenceKey,value);}catch{}return;
    case 'load':{
      fetcher?.abort();const session=fetcher=new AbortController();
      const timer=setTimeout(()=>session.abort(),47000);
      try{return await WebReader.read(value,session.signal,(url,signal)=>call('article',{url},signal));}
      catch(e){if(e.name==='AbortError')throw Error('读取超时，请重试或粘贴英文正文。');throw e;}
      finally{clearTimeout(timer);if(session===fetcher)fetcher=null;}
    }
    case 'abort':fetcher?.abort();return;
    case 'recall':return change((store,result)=>{const get=store.get(value);get.onsuccess=()=>result(get.result?.content);});
    case 'store':return change((store,result)=>{store.put({...value,time:Date.now()});list(store,result);});
    case 'forget':return change((store,result)=>{if(value==='*')store.clear();else store.delete(value);list(store,result);});
    case 'save':return download(value);
  }
  throw Error('当前浏览器不支持这个操作。');
}
globalThis.BrowserIO={browser,call,access:()=>access};
})();

// Opt-in personal edition. Ordinary readers do not contact the local service.
// A paired device stores a non-extractable browser key, never a provider API key.
(()=>{
  'use strict';
  if(WebReader.hosted||WebReader.standalone)return;
  const host='http://127.0.0.1:43617',flag='duidu-connected-1';
  let current=null;
  const db=()=>new Promise((ok,no)=>{
    const req=indexedDB.open('duidu-personal-1',1);
    req.onupgradeneeded=()=>req.result.createObjectStore('private');
    req.onsuccess=()=>ok(req.result);req.onerror=req.onblocked=()=>no(Error('此浏览器无法保存本机连接。'));
  });
  async function record(op,value){
    const store=await db();
    try{return await new Promise((ok,no)=>{
      const tx=store.transaction('private',op==='get'?'readonly':'readwrite'),s=tx.objectStore('private');
      const r=op==='get'?s.get('device'):op==='put'?s.put(value,'device'):s.delete('device');
      tx.oncomplete=()=>ok(r.result);tx.onabort=tx.onerror=()=>no(Error('未能保存连接。'));
    })}finally{store.close()}
  }
  const str=data=>btoa(Array.from(new Uint8Array(data),n=>String.fromCharCode(n)).join(''));
  const bytes=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
  const encode=s=>new TextEncoder().encode(s);
  async function send(action,data={},key=current){
    if(!key)throw Error('请先打开个人精译，连接这台 Mac。');
    const iv=crypto.getRandomValues(new Uint8Array(12));
    const body={iv:str(iv),data:str(await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:encode('duidu-req-1')},key,
      encode(JSON.stringify({action,...data,at:Date.now()}))))};
    let result;
    try{
      const res=await fetch(host+'/read',{method:'POST',headers:{'Content-Type':'application/json','X-Duidu':'personal'},
        referrerPolicy:'no-referrer',credentials:'omit',cache:'no-store',redirect:'error',
        signal:AbortSignal.timeout(action==='translate'?235000:9000),body:JSON.stringify(body)});
      if(!res.ok)throw Error();
      const pack=await res.json();
      const answer=await crypto.subtle.decrypt({name:'AES-GCM',iv:bytes(pack.iv),additionalData:encode('duidu-res-1:'+body.iv)},key,bytes(pack.data));
      result=JSON.parse(new TextDecoder().decode(answer));
    }catch{throw Error('连接不上个人精译。请确认 Mac 上的个人服务已打开。不会自动改用快译。');}
    if(result?.error)throw Error(result.error);
    return result;
  }
  async function restore(){
    try{
      if(localStorage.getItem(flag)==='yes'){
        current=await record('get');
        if(!current)throw Error();
        return true;
      }
    }catch{throw Error('未能恢复个人精译连接。请重新连接这台 Mac。');}
    return false;
  }
  function connect(prompt,success,fail){
    if(location.hash!=='#pair-mac')return;
    const peer=window.opener;history.replaceState(null,'',location.pathname);
    if(!peer){fail('请从 Mac 的个人精译页发起连接。');return;}
    const clear=()=>{clearTimeout(timer);window.removeEventListener('message',receive);window.opener=null;};
    const timer=setTimeout(()=>{clear();fail('连接邀请已过期。');},12000);
    function receive(e){
      if(e.origin!==host||e.source!==peer||e.data?.kind!=='duidu-personal-1'||typeof e.data.device!=='string'||e.data.device.length!==44)return;
      clear();
      prompt(async()=>{
        try{
          const key=await crypto.subtle.importKey('raw',bytes(e.data.device),{name:'AES-GCM'},false,['encrypt','decrypt']);
          const info=await send('ping',{},key);
          if(!info.ready||info.model!=='gpt-5.4-mini')throw Error('个人服务还没有准备好。');
          await record('put',key);localStorage.setItem(flag,'yes');current=key;
          peer.postMessage('duidu-pair-done-1',host);
          success();
        }catch(e){fail(e.message||'连接没有完成。');}
      });
    }
    window.addEventListener('message',receive);peer.postMessage('duidu-pair-ready-1',host);
  }
  async function disconnect(){current=null;localStorage.removeItem(flag);await record('remove');}
  async function translate(all,approve){
    const rows=all.filter(u=>!u.part.skip).map(u=>[u.idx,u.bi,u.part.text]);
    const quote=await send('quote',{rows});
    if(!quote.ready)throw Error('OpenAI 项目尚未连接。');
    if(!quote.approved){
      if(quote.ceiling>quote.allowance)throw Error('新文章未开启支出，或剩余预算不足。请在 Mac 的个人精译页设置本次预算。');
      if(!await approve(quote))throw Error('已取消，本篇未提交给 GPT。');
    }
    const r=await send('translate',{rows,ref:quote.ref,hash:quote.hash,approve:!quote.approved,repeat:!!quote.seen});
    if(r.hash!==quote.hash||r.model!==quote.model||r.translations?.length!==rows.length||
      r.translations.some((v,i)=>v.id!==rows[i][0]||typeof v.zh!=='string'||!v.zh.trim()))throw Error('GPT 返回的句子没有对齐，已保留原稿。');
    return r;
  }
  globalThis.DuiduPersonal=Object.freeze({restore,connect,disconnect,translate});
})();
