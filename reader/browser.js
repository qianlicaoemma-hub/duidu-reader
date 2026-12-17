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
// Keep a light index in this tab, without loading every saved body on a scroll.
let catalog=new Map();
const latest=()=>[...catalog.values()].sort((a,b)=>b.time-a.time);
function list(store,result){
  const next=new Map();
  const r=store.openCursor();
  r.onsuccess=()=>{
    const cursor=r.result;
    if(!cursor){catalog=next;result(latest());return;}
    const {content,...meta}=cursor.value;
    next.set(meta.id,meta);cursor.continue();
  };
}
async function keep(value){
  const record={...value,time:Date.now()};
  await change(store=>store.put(record));
  const {content,...meta}=record;
  catalog.set(meta.id,meta);
  return latest();
}
async function forget(value){
  await change(store=>{if(value==='*')store.clear();else store.delete(value);});
  if(value==='*')catalog.clear();else catalog.delete(value);
  return latest();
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
    case 'list':return change(list);
    case 'store':return keep(value);
    case 'forget':return forget(value);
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
  const local=typeof location!=='undefined'&&location.origin===host&&location.pathname==='/reader/';
  const sol='gpt-6.2-sol';
  const labels=Object.freeze({[sol]:'GPT-6.2 Sol','gpt-5.4-mini':'GPT-5.4 mini'});
  const label=id=>Object.hasOwn(labels,id)?labels[id]:'个人 GPT';
  function checkModel(info){
    if(!Object.hasOwn(labels,info?.model))throw Error('个人服务的模型无法识别。请更新对读页面，未提交。');
    return info;
  }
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
        signal:AbortSignal.timeout(action==='translate'?235000:action==='ping'?3500:9000),body:JSON.stringify(body)});
      if(!res.ok)throw Error();
      const pack=await res.json();
      const answer=await crypto.subtle.decrypt({name:'AES-GCM',iv:bytes(pack.iv),additionalData:encode('duidu-res-1:'+body.iv)},key,bytes(pack.data));
      result=JSON.parse(new TextDecoder().decode(answer));
    }catch{throw Error('未能连接个人精译。请检查 Mac 上的服务或直接打开本机对读。');}
    if(result?.error)throw Error(result.error);
    return result;
  }
  async function restore(){
    try{
      if(local){
        const res=await fetch('/reader-device',{method:'POST',headers:{'X-Duidu':'local'},cache:'no-store',redirect:'error'});
        if(!res.ok)throw Error();
        const {device}=await res.json();
        current=await crypto.subtle.importKey('raw',bytes(device),{name:'AES-GCM'},false,['encrypt','decrypt']);
        return true;
      }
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
          const info=checkModel(await send('ping',{},key));
          if(!info.ready)throw Error('个人服务还没有准备好。');
          await record('put',key);localStorage.setItem(flag,'yes');current=key;
          peer.postMessage('duidu-pair-done-1',host);
          success(info);
        }catch(e){fail(e.message||'连接没有完成。');}
      });
    }
    window.addEventListener('message',receive);peer.postMessage('duidu-pair-ready-1',host);
  }
  async function disconnect(){current=null;localStorage.removeItem(flag);await record('remove');}
  async function status(){return checkModel(await send('ping'));}
  const inputs=all=>all.filter(u=>!u.part.skip).map(u=>[u.idx,u.bi,u.part.text]);
  async function example(all){
    const rows=local?undefined:inputs(all);
    const saved=checkModel(await send('example',{rows}));
    const source=local?saved.rows:rows;
    if(saved.model!==sol||!Array.isArray(source)||!source.length||saved.translations?.length!==source.length||
       source.some(([id],i)=>saved.translations[i]?.id!==id||!saved.translations[i].zh?.trim()))throw Error('试读稿没有对齐。');
    return {...saved,rows:source};
  }
  async function translate(all,approve,onQuote){
    const rows=inputs(all);
    const quote=checkModel(await send('quote',{rows,acceptModel:sol}));
    onQuote?.(quote);
    if(!quote.ready)throw Error('OpenAI 项目尚未连接。');
    if(!quote.approved){
      if(!Number.isSafeInteger(quote.ceiling)||quote.ceiling<1||quote.ceiling>100000||
        !Number.isSafeInteger(quote.allowance)||quote.allowance<0)throw Error('费用预估无效，未提交。');
      if(quote.ceiling>quote.allowance)throw Error(quote.allowance?'本次预算不足，未提交。':'新文章预算已关闭，未提交。');
      if(!await approve(quote))throw Error('已取消，本篇未提交给 GPT。');
    }
    const r=await send('translate',{rows,ref:quote.ref,hash:quote.hash,model:quote.model,approve:!quote.approved,repeat:!!quote.seen});
    if(r.hash!==quote.hash||r.model!==quote.model||r.translations?.length!==rows.length||
      r.translations.some((v,i)=>v.id!==rows[i][0]||typeof v.zh!=='string'||!v.zh.trim()))throw Error('GPT 返回的句子没有对齐，已保留原稿。');
    return r;
  }
  globalThis.DuiduPersonal=Object.freeze({restore,connect,disconnect,translate,status,label,local,example,settings:host+'/#limits',reader:host+'/reader/'});
})();

// Shared editions have to be explicitly authored for this release. Nothing
// from IndexedDB, the clipboard, a selected file or the opener can join them.
(() => {
  'use strict';
  function key(url){
    if(!url)return '';
    try{
      const q=new URL(url);
      if(!/^https?:$/.test(q.protocol)||q.username||q.password)return '';
      if(!/^#(?:!|\/|\?)/.test(q.hash))q.hash='';
      for(const k of [...q.searchParams.keys()]){
        if(/^(utm_.*|gclid|fbclid|msclkid|dclid|mc_cid|mc_eid|igshid|_hsenc|_hsmi)$/i.test(k))q.searchParams.delete(k);
      }
      return q.href;
    }catch{return '';}
  }
  function same(a,b){
    if(!a?.blocks?.length||a.blocks.length!==b?.blocks?.length||a.title?.text!==b.title?.text)return false;
    return a.blocks.every((x,i)=>{
      const y=b.blocks[i];
      return !!y&&(x.kind==='code')===(y.kind==='code')&&x.parts.length===y.parts.length&&
        x.parts.every((p,j)=>p.text===y.parts[j]?.text);
    });
  }
  function completed(a){
    return [a.title,...a.blocks].filter(Boolean).every(b=>b.parts.every(p=>p.skip||p.zh&&!p.error));
  }
  // Original, fictional product vignette. Same text works in an empty profile.
  const sampleRows=[
    [['The Button Everyone Loved','那个人人都爱点的按钮']],
    [['Our new Save button was a hit.','新做的“保存”按钮，火了。'],
     ['The average writer clicked it eleven times a minute.','写稿的人平均每分钟要点十一回。']],
    [['We wrote to the person who clicked it the most.','我们给点得最多的那位作者发了封邮件。'],
     ['What did she like about it?','想问问她，这个按钮到底哪儿好用？']],
    [['“Like it?” she wrote back.','“好用？”她回了信。'],
     ['“I just wanted to know if it worked.”','“我就是想知道，到底存上了没有。”']],
    [['On a slow connection, the button looked exactly the same before and after a click.','网速一慢，点之前和点之后，按钮看上去一模一样。']],
    [['We added a line under it.','我们在下面加了一行字。'],
     ['“Saved at 10:42.”','“已于 10:42 保存。”']],
    [['Clicks fell by 93 percent.','点击量跌了 93%。'],
     ['It was the best drop we’d ever seen.','看到数据往下掉，我们头一回这么高兴。']]
  ];
  function buildSample(){
    const blocks=sampleRows.map((group,i)=>{
      let text='';
      const parts=group.map(([en,zh])=>{
        if(text)text+=' ';
        const part={text:en,zh,start:text.length,origin:'curated'};
        text+=en;return part;
      });
      return {kind:i?'text':'title',text,parts,links:[]};
    });
    return {title:blocks.shift(),blocks,author:'对读原创',capture:'虚构示例',url:'',shared:'save-button',
      engine:'manual',id:'shared:save-button:v1'};
  }
  const sample=buildSample();
  const sampleHash='#edition/save-button';
  function isSample(url){
    try{const u=new URL(url);return u.origin===location.origin&&u.pathname===location.pathname&&u.hash===sampleHash;}
    catch{return false;}
  }
  function matchShared(article){
    if(!same(article,sample))return false;
    for(const [i,b] of [article.title,...article.blocks].entries()){
      const ref=i?sample.blocks[i-1]:sample.title;
      for(const [k,p] of b.parts.entries())if(!p.edited)Object.assign(p,{origin:'curated',zh:ref.parts[k].zh});
    }
    article.shared=sample.shared;
    article.id=sample.id;
    return true;
  }
  function fromFile(html){
    if(typeof html!=='string'||html.length>5500000)throw Error('请选择小于 5 MB 的对读文章文件。');
    // Parse only in an inert template. No scripts, links or elements are mounted.
    const temp=document.createElement('template');temp.innerHTML=html;
    const paper=temp.content.querySelector('#paper');
    if(!paper)throw Error('没有读到对照内容，请选择从对读保存的文章 HTML。');
    const pick=(selector,n=paper)=>[...n.querySelectorAll(selector)];
    const text=node=>node?.textContent?.trim()||'';
    if(pick('.pending,.retry').length)throw Error('译文还没完成，请先译完再导入。');
    let count=0,bytes=0;
    function readBlock(el,kind){
      let merged='';
      const right=pick('.translation',el);
      const left=pick('.origin',el);
      if(!left.length||left.length!==right.length)throw Error('对照页的中英文数量不同。');
      const parts=left.map((item,i)=>{
        const zhNode=right[i];
        if(item.dataset.idx!==String(count)||zhNode.dataset.idx!==String(count))throw Error('原文和译文的编号没有对齐。');
        const en=text(item),zh=text(zhNode);
        if(!en||!zh||zh==='〔此句未翻译〕')throw Error('文件中有缺失的正文或译文。');
        bytes+=en.length+zh.length;
        if(++count>8001||bytes>750000)throw Error('这篇内容太长，暂不支持导入。');
        if(merged)merged+=' ';
        const part={text:en,start:merged.length,zh,origin:'imported',star:item.closest('.marked')!=null};
        merged+=en;return part;
      });
      return {kind,text:merged,parts,links:[]};
    }
    pick('.flag,.pencil,script,style,svg,button:not(.number),iframe,form,embed,object').forEach(n=>n.remove());
    const label=paper.querySelector('#headline');
    const title=label?.querySelector('.origin')?readBlock(label,'title'):null;
    if(!title)count=1;
    const blocks=pick('#rows > .section').map(el=>readBlock(el,['lead','code','h','quote','list','table','caption'].find(c=>el.classList.contains(c))||'text'));
    if(!blocks.length)throw Error('对照页没有正文。');
    const raw=paper.querySelector('#source')?.getAttribute('href');
    let url='';
    if(raw)try{url=WebReader.permitted(raw)}catch{}
    const tags=pick('#meta > span').map(text);
    const author=tags[0]&&!/\d+\s*段|^\S+\.\w+$/.test(tags[0])?tags[0].slice(0,100):'';
    const date=(tags.find(x=>/^\d{4}[.-]\d{2}[.-]\d{2}$/.test(x))||'').replaceAll('.','-');
    return {title,blocks,url,author,date,capture:'本机导入',localBook:true,engine:'manual'};
  }
  globalThis.DuiduShelf=Object.freeze({key,same,completed,buildSample,sampleHash,isSample,matchShared,fromFile});
})();

// Public addresses carry an edition ID or an ordinary article address only.
// A link never encodes local content, device identity, a secret or API access.
(() => {
  'use strict';
  // Never bake the owner's account or preview address into the page.
  const here=typeof location!=='undefined'?location:new URL('https://localhost/');
  const canonical=loc=>loc.origin+loc.pathname.replace(/\/index\.html$/,'/');
  const configured=globalThis.document?.querySelector?.('meta[name="duidu-public-base"]')?.content;
  let published=WebReader.standalone?'':canonical(here);
  if(configured&&/^https:\/\//.test(configured))try{published=canonical(new URL(configured));}catch{}

  const sample='#edition/save-button';
  const ian='https://www.iankduncan.com/engineering/2026-11-19-smart-people-who-give-a-shit-use-tools';
  const base=()=>WebReader.standalone?published:canonical(location);
  function normalized(raw){
    if(typeof raw!=='string'||raw.length>2200)return '';
    try{
      const u=new URL(WebReader.permitted(DuiduShelf.key(raw)));
      if(u.protocol!=='https:'||u.href.length>1600||published&&u.hostname===new URL(published).hostname)return '';
      // Only ordinary article identifiers survive. Other query parameters can
      // contain private signatures, account names or sign-in invitations.
      for(const [k,v] of u.searchParams){
        if(!/^(?:p|page|year|id|article_id|post_id|story|lang|v)$/i.test(k)||!/^[\p{L}\d._-]{1,72}$/u.test(v))return '';
      }
      if(/(?:^|\/)(?:login|logout|unsubscribe|magic-link|reset-password|callback|activate|checkout|session|invite|auth)(?:\/|$)/i.test(u.pathname))return '';
      return u.href;
    }catch{return '';}
  }
  function link(article){
    if(!published)return '';
    if(article?.shared==='save-button')return published+sample;
    const u=normalized(article?.url||'');
    if(!u)return '';
    return published+(u===ian?'#ian':'#url/'+encodeURIComponent(u));
  }
  function route(hash){
    if(hash===sample)return {type:'edition'};
    if(hash==='#library')return {type:'library'};
    if(hash==='#api')return {type:'api'};
    if(hash==='#ian')return {type:'ian',url:ian};
    if(hash?.startsWith('#url/')){
      try{
        const url=normalized(decodeURIComponent(hash.slice(5)));
        if(url)return {type:url===ian?'ian':'source',url};
      }catch{}
      return {type:'invalid'};
    }
    return null;
  }
  function parse(raw){
    try{
      const u=new URL(raw);
      if(u.username||u.password||![base(),published].includes(canonical(u)))return null;
      return route(u.hash);
    }catch{return null;}
  }
  globalThis.DuiduLinks=Object.freeze({published,ian,link,parse,route,normalized});
})();
