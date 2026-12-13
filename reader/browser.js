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
