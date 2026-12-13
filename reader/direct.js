(() => {
'use strict';
const siteMode=document.querySelector('meta[name="duidu-mode"]')?.content||'hosted';
const standalone=siteMode==='standalone',hosted=siteMode==='hosted';
function permitted(value) {
  const u=new URL(value);
  const host=u.hostname.toLowerCase().replace(/\.$/,'');
  if(!/^https?:$/.test(u.protocol)||u.port||u.username||u.password||host===location.hostname||
    !/^(?:[\da-z][\da-z-]*\.)+[a-z][\da-z-]*$/i.test(host)||/(^|\.)(?:localhost|local|localdomain|internal|private|intranet|corp|svc|cluster|example|invalid|onion|home|lan|test|arpa|nip\.io|sslip\.io|localtest\.me)$/i.test(host))
    throw Error('只支持公开文章链接，请直接粘贴你看到的正文。');
  if(u.href.length>6000)throw Error('网址过长。请只粘贴文章的公开链接。');
  for(const name of u.searchParams.keys()){
    if(/^(?:access_token|auth(?:orization)?|api_?key|token|key|password|session|sig(?:nature)?|x-amz-(?:credential|signature)|jwt|secret|sso|code_verifier)$/i.test(name))
      throw Error('这个链接可能包含个人授权信息。请改为粘贴英文正文。');
  }
  u.hash='';
  return u.href;
}
// A detached template does not play media, run scripts or request images.
// All user-visible nodes will later be rebuilt from text and validated URLs.
function cleanHTML(text) {
  const fragment=document.createElement('template');
  fragment.innerHTML=text;
  const root=fragment.content;
  root.querySelectorAll('script,style,noscript,object,embed,iframe,frame,link,video,audio,source,track,svg,canvas,template,picture,form,input,dialog,portal,button,meta[http-equiv],applet').forEach(el=>el.remove());
  for(const element of root.querySelectorAll('*')){
    if(/(?:display\s*:\s*none|visibility\s*:\s*hidden)/i.test(element.getAttribute('style')||'')){element.remove();continue;}
    for(const attr of Array.from(element.attributes)){
      if(/^(class|id|role|hidden|inert|aria-hidden|alt|title|itemprop|datetime|lang|dir|data-paywall|data-ad-slot|rel)$/i.test(attr.name)||
        attr.name==='href'&&element.matches('a,base')||element.matches('meta')&&/^(name|content|property)$/.test(attr.name))continue;
      element.removeAttribute(attr.name);
    }
  }
  return fragment.innerHTML;
}
async function readBytes(response,max) {
  if(Number(response.headers.get('content-length'))>max){await response.body?.cancel();throw Error('网页太长，请只粘贴需要的部分。');}
  const reader=response.body?.getReader(),parts=[];
  if(!reader)throw Error('没有找到网页正文。');
  let size=0;
  try{
    for(;;){
      const {value,done}=await reader.read();if(done)break;
      if((size+=value.byteLength)>max){await reader.cancel();throw Error('网页太长，请只粘贴需要的部分。');}
      parts.push(value);
    }
  }finally{reader.releaseLock();}
  const data=new Uint8Array(size);
  let offset=0;for(const part of parts){data.set(part,offset);offset+=part.length;}
  return data;
}
function decode(bytes,type){
  for(const part of [type,new TextDecoder().decode(bytes.subarray(0,2500))]){
    const match=part.match(/charset\s*=\s*["']?\s*([a-z0-9._-]{2,28})/i);
    if(match)try{return new TextDecoder(match[1]).decode(bytes);}catch{}
  }
  try{return new TextDecoder('utf-8',{fatal:true}).decode(bytes);}catch{return new TextDecoder('windows-1252').decode(bytes);}
}
async function direct(input,signal,timeout=14000) {
  const url=permitted(input);
  if(!url.startsWith('https:'))throw Error('请用 https 开头的网址，或直接粘贴正文。');
  const abort=new AbortController();
  const stop=()=>abort.abort();
  if(signal.aborted)stop();
  signal.addEventListener('abort',stop,{once:true});
  const timer=setTimeout(stop,timeout);
  try{
    const res=await fetch(url,{credentials:'omit',mode:'cors',redirect:'error',
      referrerPolicy:'no-referrer',signal:abort.signal});
    const type=res.headers.get('content-type')||'';
    if(res.status!==200||!/^(?:text\/(?:html|plain)|application\/xhtml\+xml)(?:;|$)/i.test(type)){
      await res.body?.cancel();throw Error('网站没有返回可读的公开文章。');
    }
    const bytes=await readBytes(res,5*1024*1024);
    const plain=/^text\/plain/i.test(type),text=decode(bytes,type);
    return {kind:plain?'text':'html',html:plain?text:cleanHTML(text),url};
  } finally{
    clearTimeout(timer);signal.removeEventListener('abort',stop);
  }
}
const helpText='原网站不允许直接读，或连接暂时中断。请打开原文复制正文，也可以在原网站点「对读这页」书签。';
async function read(value,signal,server){
  const url=permitted(value);
  if(hosted){
    if(new URL(url).hostname==='www.iankduncan.com')try{return await direct(url,signal,12500);}catch{}
    if(signal.aborted)throw Error('已取消。');
    return server(url,signal);
  }
  try{return await direct(url,signal,15500);}
  catch(e){
    if(signal.aborted)throw e;
    if(e.name==='AbortError'||new URL(url).hostname==='www.iankduncan.com'){
      try{return await direct(url,signal,24000);}catch{}
    }
    throw Error(helpText);
  }
}
// This self-contained function is the bookmark. It sends *only* visible text
// to a dedicated reader tab. Never send markup, cookies or the original URL.
function collect(target){
  const site=new URL(target);
  const selection=String(window.getSelection()||'').trim();
  let output=selection;
  if(!output){
    const ignore='nav,footer,form,button,dialog,textarea,input,select,[contenteditable],[aria-hidden=true],[hidden],[inert],[role=navigation],[role=dialog],[role=button],.ad,.ads,.byline,.post-meta,.cover-credit,.comments,.more-reading,.related-posts,.newsletter-signup,.author-bio,aside.author,.sidebar,script,style,noscript';
    const shown=n=>n&&!n.closest(ignore)&&n.getClientRects().length&&getComputedStyle(n).visibility==='visible';
    const words=n=>shown(n)?n.innerText.trim():'';
    const largest=q=>[...document.querySelectorAll(q)].filter(shown).map(n=>[n,words(n).length]).filter(a=>a[1]>90).sort((a,b)=>b[1]-a[1])[0]?.[0];
    const root=largest('article,[role=article]')||largest('[itemprop=articleBody],.post-content,.entry-content,.article-body')||largest('main,[role=main]')||document.body;
    const h=root.querySelector('h1')||document.querySelector('main h1,h1');
    const title=(words(h)||document.title.trim()).replace(/\s+/g,' ');
    const lines=[];
    const lead=[...document.querySelectorAll('p.lede,p.lead,.post-subtitle,.article-dek,.article-subtitle,.subheadline,header .subtitle,h1+p')];
    for(const n of lead)if(!root.contains(n)&&n.compareDocumentPosition(root)&4&&words(n).length>=45&&!lines.includes(words(n)))lines.push(words(n));
    const block='p,h1,h2,h3,h4,h5,h6,pre,blockquote,li,figcaption,dt,dd,tr';
    const walk=n=>{
      if(!shown(n))return;
      if(n===h)return;
      if(n.matches(block)&&!n.querySelector(ignore)&&!n.querySelector('p,li,pre,tr')){
        const t=words(n);
        if(!t||t===title)return;
        lines.push(n.matches('pre')?'~~~\n'+t+'\n~~~':(n.matches('h1,h2,h3,h4,h5,h6')?'## ':n.matches('li')?'- ':n.matches('blockquote')?'> ':'')+t);
        return;
      }
      if(!n.querySelector(block+','+ignore)&&!n.matches('body,main,article')){
        const t=words(n);
        if(t&&t!==title&&(t.length>40||n.matches('div,section')))lines.push(t);
        return;
      }
      let line='';
      const flush=()=>{if(line.trim()&&line.trim()!==title)lines.push(line.trim());line='';};
      for(const c of n.childNodes){
        if(c.nodeType===3){line+=c.nodeValue;continue;}
        if(c.nodeType!==1)continue;
        if(c.tagName==='BR'){flush();continue;}
        if(!shown(c))continue;
        if(c.matches(block+',div,section,article,main,header,ul,ol,table,figure')||c.querySelector(block+','+ignore)){
          flush();walk(c);
        }else line+=words(c);
      }
      flush();
    };
    walk(root);
    if(lines.length)output=(title?'# '+title+'\n\n':'')+lines.join('\n\n');
  }
  if(!output||output.length>200000){alert('请选中想读的英文，再点「对读这页」。一次最多 20 万个字符。');return;}
  const tab=window.open(site.href,'_blank');
  if(!tab){alert('浏览器没有打开新标签页。请允许弹窗，或把正文粘贴到对读。');return;}
  const accept=e=>{
    if(e.source!==tab||e.origin!==site.origin||e.data!=='duidu-reader-ready-v1')return;
    tab.postMessage({kind:'duidu-capture-v1',text:output,selected:!!selection},site.origin);
    window.removeEventListener('message',accept);
  };
  window.addEventListener('message',accept);
  setTimeout(()=>window.removeEventListener('message',accept),45000);
}
function bookmark(useCurrent=false){
  if(standalone)return '';
  const url=new URL(useCurrent?location.href:globalThis.DuiduLinks?.published||location.href);url.search='';url.hash='#capture';
  const action='('+collect.toString().replace(/\n\s*/g,' ')+')('+JSON.stringify(url.href)+');void 0';
  return 'javascript:'+encodeURIComponent(action).replace(/'/g,'%27');
}
function receive(onText,failed=()=>{}){
  if(location.hash!=='#capture')return;
  const from=window.opener;
  const reset=()=>{
    if(window.opener===from)window.opener=null;
    if(location.hash==='#capture')history.replaceState(null,'',location.pathname);
  };
  if(!from){reset();failed();return;}
  let timer;
  const accept=e=>{
    if(e.source!==from||e.data?.kind!=='duidu-capture-v1'||!/^https?:\/\//i.test(e.origin))return;
    const text=e.data.text;
    if(typeof text!=='string'||text.length>200000||!text.trim())return;
    clearTimeout(timer);window.removeEventListener('message',accept);
    const current=location.hash==='#capture';
    reset();if(current)onText(text,e.data.selected===true,e.origin);
  };
  window.addEventListener('message',accept);
  timer=setTimeout(()=>{window.removeEventListener('message',accept);const current=location.hash==='#capture';reset();if(current)failed();},7000);
  from.postMessage('duidu-reader-ready-v1','*');
}
// Read data, never code, from an existing standalone copy. File contents stay
// on the device. Pin all digests here as well, so this path can work offline.
const languageAssets={"model":"4e5accc141373565ddc8fa1565bceaa8d0c3482a82cab8131c719ebcc6c2157c","srcvocab":"bd9b65504acc6d9726dd281f7defc2adb7c2c22d0688fe2f84697de25197c8c5","trgvocab":"aded6993c36e440284d11cec3f6b8aef9c0e43188a772d80be342a713adf223d","lex":"4a5e5827788060f1d718a8132b69440929387514a045796e9b77f935db68c055","engine":"a3a89d9ad0a4ed8f27bf3e403701b23f5709816f6376438503f2fa5b0182c2dc"};
async function importPack(file) {
  if(!file||file.size<70000000||file.size>84000000)throw Error('请选择完整的「对读离线版.html」。');
  if(!self.caches)throw Error('这个浏览器无法保存语言包。可以直接双击离线版阅读。');
  const startMark='\nconst documentData=',endMark=';</scr'+'ipt>';
  const contents=await file.text();
  const at=contents.indexOf(startMark),end=contents.indexOf(endMark,at);
  if(at<0||end<=at)throw Error('找不到语言包，请选择「对读离线版.html」。');
  let json;
  try{json=JSON.parse(JSON.parse(contents.slice(at+startMark.length,end)));}catch{}
  if(!json||typeof json!=='object')throw Error('没有找到有效的离线语言包。');
  const weights=[];
  for(const [key,hash] of Object.entries(languageAssets)){
    let data;
    try{
      const bin=atob(json[key]);
      data=new Uint8Array(bin.length);
      for(let i=0;i<data.length;i++)data[i]=bin.charCodeAt(i);
    }catch{throw Error('语言包不完整。请重新选择文件。');}
    const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',data)),x=>x.toString(16).padStart(2,'0')).join('');
    if(digest!==hash)throw Error('语言包版本不匹配，保留原有翻译。');
    weights.push([hash,data]);
  }
  try {
    const cache=await caches.open('duidu-en-zh-2');
    for(const [hash,bytes] of weights)await cache.put(new URL('./mt/data/'+hash,location.href).href,new Response(bytes));
  }catch{throw Error('浏览器存储空间不足，请直接打开离线版。');}
}

globalThis.WebReader=Object.freeze({importPack,hosted,standalone,permitted,cleanHTML,read,bookmark,receive});
})();
