/* This dedicated worker never transmits text. Only the fixed model URLs and
   byte ranges from weights.json are requested. Verify every assembled file. */
'use strict';
importScripts('./bergamot-translator.js');
let start;
async function checksum(bytes){
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),x=>x.toString(16).padStart(2,'0')).join('');
}
async function download() {
  const spec=await (await fetch('./weights.json?v=2.3')).json();
  const results={},jobs=[],finished=new Set();
  const total=Object.values(spec).reduce((sum,item)=>sum+item.bytes,0);
  const fileSize=3000000,chunk=250000;
  const smallFiles=/\.(?:github\.io|vercel\.app|pages\.dev|netlify\.app)$/.test(new URL(location.href).hostname)||new URL(location.href).searchParams.has('blocks');
  let loaded=0,cache;
  let onWire=0,windowSize=1,quick=0;
  const report=()=>postMessage({type:'loading',loaded:Math.min(total-1,loaded+onWire),total});
  const advance=n=>{loaded+=n;if(loaded===total)postMessage({type:'loading',loaded,total});else report();};
  // Start with one small transfer. A slow or lossy network makes eight
  // simultaneous downloads fight for bandwidth and waste partial results.
  const tune=(elapsed,failed=false)=>{
    if(failed||elapsed>2400){windowSize=1;quick=0;}
    else if(elapsed>1200){windowSize=Math.max(1,windowSize-1);quick=0;}
    else if(elapsed<480){
      if(++quick>=windowSize){windowSize=Math.min(windowSize+1,5);quick=0;}
    }else{windowSize=Math.max(1,Math.min(2,windowSize));if(++quick>=2)windowSize=2;}
  };
  async function take(response,limit,restart,track){
    if(!response.body?.getReader)return new Uint8Array(await response.arrayBuffer());
    const reader=response.body.getReader(),buf=new Uint8Array(limit);
    let count=0;
    try{
      for(;;){
        const {value,done}=await reader.read();
        if(done)break;
        if(count+value.byteLength>limit){await reader.cancel();throw Error('large');}
        buf.set(value,count);count+=value.byteLength;restart();track(count);
      }
      return buf.subarray(0,count);
    }finally{reader.releaseLock();}
  }
  const key=(hash,start)=>new URL('./data/'+hash+(start===undefined?'':'/part-'+start),location.href).href;
  const load=async(path,size,hash)=>{
    try{
      const bytes=await (await cache?.match(path))?.arrayBuffer();
      if(bytes?.byteLength===size&&(!hash||await checksum(bytes)===hash))return new Uint8Array(bytes);
      if(bytes)await cache.delete(path);
    }catch{}
  };
  try{cache=await self.caches?.open('duidu-en-zh-2');}catch{}
  advance(0);
  for(const [name,info] of Object.entries(spec)) {
    const previous=await load(key(info.hash),info.bytes,info.hash);
    if(previous){results[name]=previous;finished.add(name);advance(info.bytes);continue;}
    const bytes=results[name]=new Uint8Array(info.bytes);
    for(let pos=0;pos<info.bytes;pos+=chunk) {
      const end=Math.min(info.bytes,pos+chunk),len=end-pos;
      const path=key(info.hash,pos),digest=info.parts?.[pos/chunk];
      const i=Math.floor(pos/fileSize),offset=i*fileSize;
      const partSize=Math.min(fileSize,info.bytes-offset);
      const source=smallFiles?'./blocks/'+digest.slice(0,20)+'.bin':'./packs/'+name+'-'+info.hash.slice(0,12)+'-'+i+'.bin';
      jobs.push(async(lastTry=false)=>{
        const stored=await load(path,len,digest);
        if(stored){bytes.set(stored,pos);advance(len);return;}
        for(let attempt=lastTry?3:0;attempt<4;attempt++){
          const ctrl=new AbortController();
          let timer,partial=0;
          const restart=()=>{clearTimeout(timer);timer=setTimeout(()=>ctrl.abort(),[15000,19000,30000,45000][attempt]);};
          const track=n=>{n=Math.min(n,len);onWire+=n-partial;partial=n;if(n&&n<len)report();};
          const began=Date.now();
          restart();
          try {
            const upstream=attempt===1;
            const full=smallFiles&&!upstream;
            const start=upstream?pos:pos-offset;
            const response=await fetch(upstream?info.url:source,{
              credentials:'omit',referrerPolicy:'no-referrer',redirect:'error',
              signal:ctrl.signal,cache:full&&attempt===0?'default':'no-store',headers:full?{}:{Range:'bytes='+start+'-'+(start+len-1)}
            });
            if(!response.ok||response.status===200&&upstream&&info.bytes>fileSize){
              await response.body?.cancel();throw Error('range');
            }
            const max=!full&&response.status===200?(upstream?info.bytes:partSize):len;
            let data=await take(response,max,restart,track);
            if(!full&&response.status===200&&data.length===(upstream?info.bytes:partSize))data=data.slice(start,start+len);
            if(data.length!==len||digest&&await checksum(data)!==digest)throw Error('invalid');
            track(0);tune(Date.now()-began);bytes.set(data,pos);
            if(cache)try{await cache.put(path,new Response(data));}catch{}
            advance(len);return;
          }catch{
            track(0);tune(0,true);if(attempt===3)throw Error('语言包连接中断。点「继续翻译」接着下载，或使用「AI 精译」。');
          }finally{clearTimeout(timer);}
        }
      });
    }
  }
  // Do not throw away unrelated downloads when one connection is slow.
  const failed=[];
  await new Promise(resolve=>{
    let active=0;
    function schedule(){
      while(active<windowSize&&jobs.length&&failed.length<5){
        const task=jobs.shift();active++;
        task().catch(()=>{failed.push(task);}).finally(()=>{active--;schedule();});
      }
      if(!active)resolve();
    }
    schedule();
  });
  if(failed.length>=5)throw Error('语言包连接中断。点「继续翻译」接着下载，也可导入离线语言包。');
  // Retry a few isolated misses after the rest has arrived. Never restart a full pack.
  for(const task of failed)await task(true);
  for(const [name,info] of Object.entries(spec)){
    if(finished.has(name))continue;
    if(await checksum(results[name])!==info.hash)throw Error('语言包校验失败，请刷新后重试。');
    if(cache)try{
      await cache.put(key(info.hash),new Response(results[name]));
      for(let pos=0;pos<info.bytes;pos+=chunk)await cache.delete(key(info.hash,pos));
    }catch{}
  }
  return results;
}
async function initialize() {
  const files=self.navigator?.locks?.request?await self.navigator.locks.request('duidu-language-2',download):await download();
  const core=await new Promise((resolve,reject)=>{
    const module=loadBergamot({wasmBinary:files.engine,INITIAL_MEMORY:41943040,print:()=>{},printErr:()=>{},
      onAbort(){reject(Error('这个浏览器暂时无法加载翻译引擎。'));},
      onRuntimeInitialized(){queueMicrotask(()=>resolve(module));}});
  });
  const align=name=>{
    const data=files[name],mem=new core.AlignedMemory(data.length,name==='model'?256:64);
    mem.getByteArrayView().set(data);delete files[name];return mem;
  };
  const vocab=new core.AlignedMemoryList();
  vocab.push_back(align('srcvocab'));vocab.push_back(align('trgvocab'));
  const params=['beam-size: 1','normalize: 1.0','word-penalty: 0','max-length-break: 128','mini-batch-words: 1024','workspace: 128','max-length-factor: 2.0','skip-cost: true','cpu-threads: 0','quiet: true','quiet-translation: true','gemm-precision: int8shiftAlphaAll','alignment: soft'];
  const config='\n  '+params.join('\n  ')+'\n';
  const model=new core.TranslationModel('en','zh-Hans',config,align('model'),align('lex'),vocab,null);
  const service=new core.BlockingService({cacheSize:0});
  postMessage({type:'ready'});
  return texts=>{
    const messages=new core.VectorString(),options=new core.VectorResponseOptions();
    let outputs;
    try{
      for(const s of texts){messages.push_back(s);options.push_back({qualityScores:false,alignment:true,html:false});}
      outputs=service.translate(model,messages,options);
      return texts.map((_,i)=>{const value=outputs.get(i);try{return value.getTranslatedText();} finally {value.delete?.();}});
    }finally{outputs?.delete();options.delete();messages.delete();}
  };
}
self.onmessage=async({data})=>{
  try {
    start??=initialize();
    const translate=await start;
    const translations=data.texts.length?translate(data.texts):[];
    postMessage({type:'result',id:data.id,translations});
  }catch(error){
    const message=String(error?.message||'');
    postMessage({type:'failure',id:data.id,message:/^[\u4e00-\u9faa]/.test(message)?message:'语言包启动失败，请刷新，或改用「AI 精译」。'});
  }
};
