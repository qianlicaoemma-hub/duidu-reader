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
    const query=async(range)=>{
      const headers={Accept:'text/html,application/xhtml+xml,text/plain;q=0.8'};
      if(range)headers.Range=range;
      const res=await fetch(url,{headers,credentials:'omit',mode:'cors',redirect:'error',referrerPolicy:'no-referrer',signal:abort.signal});
      const type=res.headers.get('content-type')||'';
      if(!res.ok||!/^text\/(html|plain)|^application\/xhtml\+xml/i.test(type)){
        await res.body?.cancel();throw Error('网站没有返回可读的公开文章。');
      }
      return {type,res};
    };
    const limit=5*1024*1024;
    let bytes,type;
    // Start small on the example site's static server. Some networks interrupt
    // long responses. A full 200 is also accepted if ranges are unsupported.
    const step=8192;
    const rangeable=new URL(url).hostname==='www.iankduncan.com';
    const first=await query(rangeable?'bytes=0-'+(step-1):null);
    type=first.type;
    if(rangeable&&first.res.status===206){
      const parts=[await readBytes(first.res,step)];
      const etag=first.res.headers.get('etag');
      let length=parts[0].length;
      while(parts.at(-1).length===step){
        if(length>=limit||parts.length>50)throw Error('本次没有读完，请粘贴网页正文。');
        const range=await query('bytes='+length+'-'+(length+step-1));
        if(range.res.status===200){parts.length=0;parts.push(await readBytes(range.res,limit));length=parts[0].length;break;}
        const part=await readBytes(range.res,step);
        if(etag&&etag!==range.res.headers.get('etag'))throw Error('网页内容已更新，请重试。');
        if(part.length===step&&part.every((b,i)=>b===parts[0][i]))throw Error('未能读取下一段，请重试。');
        parts.push(part);length+=part.length;
      }
      bytes=new Uint8Array(length);
      let at=0;for(const p of parts){bytes.set(p,at);at+=p.length;}
    }else bytes=await readBytes(first.res,limit);
    const plain=/^text\/plain/i.test(type),text=decode(bytes,type);
    return {kind:plain?'text':'html',html:plain?text:cleanHTML(text),url};
  } finally{
    clearTimeout(timer);signal.removeEventListener('abort',stop);
  }
}
const helpText='原网站不允许直接读，或连接暂时中断。请打开原文复制正文，也可以用「收取网页」书签。';
async function read(value,signal,server){
  const url=permitted(value);
  if(hosted){
    if(new URL(url).hostname==='www.iankduncan.com')try{return await direct(url,signal,12500);}catch{}
    if(signal.aborted)throw Error('已取消。');
    return server(url,signal);
  }
  try{return await direct(url,signal,27000);}
  catch(e){if(signal.aborted)throw e;throw Error(helpText);}
}
// Runs only when the reader deliberately clicks the saved bookmark on a page.
// The visible selection or article travels between two local tabs. The reader
// always shows the text for review before translation.
function collect(target){
  const u=new URL(target);
  const selection=String(window.getSelection()||'').trim();
  const article=[...document.querySelectorAll('article,[itemprop="articleBody"],[role="article"],main,[role="main"],.post-content,.article-body,.entry-content')].filter(n=>n.innerText?.trim().length>90).sort((a,b)=>b.innerText.length-a.innerText.length)[0];
  const pageText=selection||article?.innerText?.trim();
  if(!pageText||pageText.length>200000){alert('请选中要读的英文，再点一下书签。每次最多 20 万个字符。');return;}
  const output=selection||pageText.startsWith(document.title.trim())?pageText:'# '+document.title.trim()+'\n\n'+pageText;
  const tab=window.open(u.href,'_blank');
  if(!tab){alert('未打开对读。请允许打开新标签页，或直接复制英文。');return;}
  const accept=e=>{
    if(e.source!==tab||e.origin!==u.origin||e.data!=='duidu-reader-ready-v1')return;
    tab.postMessage({kind:'duidu-capture-v1',text:output},u.origin);
    window.removeEventListener('message',accept);
  };
  window.addEventListener('message',accept);
  setTimeout(()=>window.removeEventListener('message',accept),45000);
}
function bookmark(){
  if(standalone)return '';
  const url=new URL(location.href);url.search='';url.hash='#capture';
  const action='('+collect.toString()+')('+JSON.stringify(url.href)+');void 0';
  return 'javascript:'+encodeURIComponent(action).replace(/'/g,'%27');
}
function receive(onText){
  if(!window.opener||location.hash!=='#capture')return;
  const from=window.opener;
  const accept=e=>{
    if(e.source!==from||e.data?.kind!=='duidu-capture-v1'||!/^https?:\/\//i.test(e.origin))return;
    const text=e.data.text;
    if(typeof text!=='string'||text.length>200000||!text.trim())return;
    window.removeEventListener('message',accept);
    window.opener=null;
    history.replaceState(null,'',location.pathname);
    onText(text);
  };
  window.addEventListener('message',accept);
  from.postMessage('duidu-reader-ready-v1','*');
  setTimeout(()=>{window.removeEventListener('message',accept);if(window.opener===from)window.opener=null;},45000);
}
globalThis.WebReader=Object.freeze({hosted,standalone,permitted,cleanHTML,read,bookmark,receive});
})();
