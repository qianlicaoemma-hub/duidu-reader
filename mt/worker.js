/* This dedicated worker never transmits text. Only the fixed model URLs and
   byte ranges from weights.json are requested. Verify every assembled file. */
'use strict';
importScripts('./bergamot-translator.js');
let start;
async function checksum(bytes){
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),x=>x.toString(16).padStart(2,'0')).join('');
}
async function download() {
  const spec=await (await fetch('./weights.json')).json();
  const results={},jobs=[];
  const total=Object.values(spec).reduce((sum,item)=>sum+item.bytes,0);
  let loaded=0;
  const advance=n=>{loaded+=n;postMessage({type:'loading',loaded,total});};
  let cache;
  try{cache=await self.caches?.open('duidu-en-zh-2');}catch{}
  for(const [name,info] of Object.entries(spec)) {
    const path=new URL('./data/'+info.hash,location.href).href;
    let previous;
    try{previous=await (await cache?.match(path))?.arrayBuffer();}catch{}
    if(previous&&previous.byteLength===info.bytes&&await checksum(previous)===info.hash) {
      results[name]=new Uint8Array(previous);advance(info.bytes);continue;
    }
    if(previous)try{await cache.delete(path);}catch{}
    const bytes=results[name]=new Uint8Array(info.bytes);
    const block=3000000;
    for(let pos=0;pos<info.bytes;pos+=block) {
      const end=Math.min(info.bytes,pos+block);
      jobs.push(async()=>{
        for(let attempt=0;attempt<3;attempt++){
          const ctrl=new AbortController();
          const timer=setTimeout(()=>ctrl.abort(),attempt===0?26000:55000);
          try{
            const onsite=attempt!==2;
            const endpoint=onsite?'./packs/'+name+'-'+info.hash.slice(0,12)+'-'+(pos/block)+'.bin':info.url;
            const r=await fetch(endpoint,{credentials:'omit',referrerPolicy:'no-referrer',redirect:'error',
              signal:ctrl.signal,cache:attempt===1?'reload':'default',headers:onsite?{}:{Range:'bytes='+pos+'-'+(end-1)}});
            if(!r.ok || (!onsite && r.status!==206 && info.bytes>block)) {await r.body?.cancel();throw Error();}
            const data=new Uint8Array(await r.arrayBuffer());
            if(data.length!==end-pos)throw Error();
            bytes.set(data,pos);advance(data.length);return;
          } catch {if(attempt===2)throw Error('语言包下载中断，请检查网络后点「继续翻译」。');}
          finally {clearTimeout(timer);}
        }
      });
    }
  }
  await Promise.all(Array.from({length:6},async()=>{while(jobs.length)await jobs.shift()();}));
  for(const [name,info] of Object.entries(spec)) {
    if(await checksum(results[name])!==info.hash)throw Error('语言包校验失败，请刷新后重试。');
    if(cache)try {
      const path=new URL('./data/'+info.hash,location.href).href;
      if(!await cache.match(path))await cache.put(path,new Response(results[name]));
    } catch{}
  }
  return results;
}
async function initialize() {
  const files=await download();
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
    const translations=translate(data.texts);
    postMessage({type:'result',id:data.id,translations});
  }catch(error){
    const message=String(error?.message||'');
    postMessage({type:'failure',id:data.id,message:/^[\u4e00-\u9faa]/.test(message)?message:'语言包启动失败，请刷新，或改用「AI 精译」。'});
  }
};
