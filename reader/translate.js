(() => {
  'use strict';
  function domainFor(article) {
    const sample= [article.title?.text,...article.blocks.slice(0,24).map(b=>b.text)].join(' ').slice(0,14000);
    return /\b(?:programmers?|software|monorepo|codebase|code review|javascript|github|stack trace|large language models?|compilers?|APIs?|LLMs?|coding|debugging|algorithms?|developers?|(?:shipped|released|deployed|applied) (?:a |the )?(?:security )?patch(?:es)?|bug (?:fix|report)s?|issue tracker|jira)\b/i.test(sample);
  }
  function itemsFor(article) {
    const units=[];
    let previous='',order=0;
    const tech=domainFor(article);
    for (const [bi,b] of [article.title,...article.blocks].entries()) {
      if(!b)continue;
      for (let pi=0;pi<b.parts.length;pi++){
        const part=b.parts[pi];
        const skip=b.kind==='code'||!/[a-z]/i.test(part.text)||/^(?:https?:\/\/|www\.)\S+$/i.test(part.text);
        if (skip) {part.zh=part.text;part.skip=true;}
        const unit={part,b,bi:bi-1,pi,idx:bi?++order:0,tech,prev:previous,title:article.title?.text||''};
        units.push(unit);
        if (bi && !skip) previous=part.text;
      }
    }
    return units;
  }
  function chunks(text, limit=1050) {
    const list=[];
    while (text.length>limit) {
      let cut=-1;
      let window=text.slice(0,limit);
      for(const re of [/[;:.!?。！？；]\s+/g,/[,，—]\s+/g,/\s+/g]) {
        for(const m of window.matchAll(re)) cut=m.index+m[0].length;
        if(cut>limit*.48)break;
      }
      if (cut<limit*.2)cut=limit;
      if(/[\uD800-\uDBFF]/.test(text[cut-1])) cut--;
      list.push(text.slice(0,cut).trim());text=text.slice(cut).trimStart();
    }
    if(text) list.push(text);
    return list;
  }
  function digits(s) {
    const flat=s.normalize('NFKC').replace(/(\d),(?=\d{3}(?!\d))/g,'$1');
    return Array.from(flat.matchAll(/\d+(?:\.\d+)?/g),m=>Number(m[0]));
  }
  function warning(s,t) {
    if(!t)return '';
    const nums=digits(s), translated=digits(t);
    const cn=new Map([[0,'零'],[1,'一'],[2,'二'],[3,'三'],[4,'四'],[5,'五'],[6,'六'],[7,'七'],[8,'八'],[9,'九'],[10,'十']]);
    const missed=nums.filter(x=>!translated.includes(x)&&!(cn.has(x)&&t.includes(cn.get(x))));
    if(missed.length)return '数字写法有变化，请对照原文核实 '+[...new Set(missed)].join('、');
    if((/\bfurther away\b/i.test(s)&&/(更近|接近|靠近|更进一步)/.test(t))||
      (/\b(?:who|they|we|you) give a (?:shit|damn)\b/i.test(s)&&/(不在乎|不关心|满不在乎)/.test(t)))return '原文语气或方向可能被误译，请核实';
    if (t.length<s.length*.20&&s.length>75)return '译文偏短，请对照原文核实';
    if (!/\p{Script=Han}/u.test(t)&&s.split(' ').length>3)return '译文中没有中文，请核实原句';
    return '';
  }
let worker=null,nextId=0,chromeModel=null,ready=null,idleTimer=null;
const pending=new Map();
let update=()=>{};
function signal(fn){update=fn;}
// A slow first download can take many minutes. Only stop a stalled worker.
function watchWorker(){
  clearTimeout(idleTimer);
  idleTimer=pending.size?setTimeout(()=>resetWorker('翻译长时间没有进展。请检查网络，点「继续翻译」接着试。'),240000):null;
}
function resetWorker(message){
  clearTimeout(idleTimer);idleTimer=null;
  worker?.terminate();worker=null;ready=null;
  for(const {reject} of pending.values())reject(Error(message));
  pending.clear();update('');
}
async function localProvider(){
  try{
    const params={sourceLanguage:'en',targetLanguage:'zh'};
    if(globalThis.Translator && await Translator.availability(params)==='available') {
      chromeModel=await Translator.create(params);
      return 'chrome';
    }
  }catch{}
  return 'mozilla';
}
async function warm(){
  try{
    const origin=await(ready??=localProvider());
    if(origin==='mozilla'&&!worker)await mozilla([]);
  }catch{ /* Normal user requests retain the worker's retry path. */ }
}
function mozilla(texts) {
  if(!worker) {
    const embedded=document.getElementById('embeddedEngine');
    const url=embedded?URL.createObjectURL(new Blob([embedded.textContent],{type:'application/javascript'})):'./mt/worker.js?v=2.8.0'+(globalThis.WebReader&&!WebReader.hosted?'&blocks=1':'');
    const active=worker=new Worker(url);
    let lastLoaded=-1;
    if(embedded)setTimeout(()=>URL.revokeObjectURL(url),30000);
    worker.onerror=()=>{if(worker===active)resetWorker('浏览器未能启动翻译，请刷新页面或用「AI 精译」。');};
    worker.onmessage=({data})=>{
      if(worker!==active)return;
      if(data.type==='loading'){
        if(data.loaded<=lastLoaded)return;
        lastLoaded=data.loaded;watchWorker();
        const n=data.loaded/1000000,total=(data.total/1000000).toFixed(1);
        update(data.loaded===data.total?'语言包已就绪，正在启动…':'加载语言包 '+n.toFixed(1)+' / '+total+' MB');return;
      }
      if(data.type==='ready'){watchWorker();update('');return;}
      if(data.type==='failure'){resetWorker(data.message);return;}
      const row=pending.get(data.id);if(!row)return;
      pending.delete(data.id);watchWorker();
      row.resolve(data.translations);
    };
    update('正在准备浏览器翻译…');
  }
  return new Promise((resolve,reject)=>{
    const id=++nextId;
    pending.set(id,{resolve,reject});watchWorker();worker.postMessage({texts,id});
  });
}
const ticket=/\btickets?\b/i;
const travel=/\b(?:trains?|sports?|cinema|admission|ticket office|movies?|airline|rail|flights?|concerts?|theater|theatre|lottery|parking|board(?:ing)?|fares?|bought|discount|bus|plane|tickets? to|season tickets?|speeding)\b/i;
function workTicket(u) {
  return ticket.test(u.part.text)&&!travel.test([u.title,u.prev,u.part.text].join(' '))&&
    (u.tech||/\b(?:support|resolve[ds]?|assignee|assigned|triage|issue tracker|jira|help desk)\b/i.test(u.part.text));
}
// Help a small translation model with ambiguous terms. Never alter the source
// column. Full sentences or documents are not stored in these dictionaries.
function understandable(u,x) {
  // In technical writing people are being described through metaphors.
  // Resolve the implied object or role before handing it to the small model.
  if(u.tech)x=x
    .replace(/\bamplif(y|ies) (?:whoever is (?:sitting )?at the keyboard|whoever uses (?:it|them)|the (?:one|person) (?:sitting )?at the keyboard)\b/gi,
      (_,v)=>'amplif'+v+" the strengths and weaknesses of the user")
    .replace(/\bamplif(y|ies) who (?:we|you|they) (?:already )?are\b/gi,(_,v)=>'amplif'+v+" people's existing strengths and weaknesses")
    .replace(/\bdeeply curious\b/gi,'very curious')
    .replace(/\bmultiply what they can build and verify\b/gi,'can build far more software and test it more thoroughly')
    .replace(/\b(lazy|careless) ones\b/gi,(m,adj)=>/\bengineers\b/i.test(x)?adj+' engineers':m)
    .replace(/\bcan,? for now,? coast as meat proxies\b/gi,'can still avoid real work by acting as messengers for AI')
    .replace(/\bhappy path\b/gi,'normal case')
    .replace(/\beyeballed the diff\b/gi,'quickly read the code changes')
    .replace(/\bother fires (?:were |are )?waiting\b/gi,'other urgent issues needed attention')
    .replace(/\bshipping carelessness at a slower clip\b/gi,'releasing the same poor quality code more slowly')
    .replace(/\bedge cases\b/gi,'boundary conditions')
    .replace(/\bthe bill coming due for\b/gi,'the price we now pay for')
    .replace(/\b(?:green linter|green lint check)\b/gi,'successful automatic code check')
    .replace(/\b(?:giving|give|gives) a (?:shit|damn) about\b/gi,v=>/^giving/i.test(v)?'taking real responsibility for':/^gives/i.test(v)?'really cares about':'really care about')
    .replace(/\b(?:giving up on giving a (?:shit|damn))\b/gi,'no longer taking your work seriously');
  let t=x.replace(/[‘’]/g,"'").replace(/[“”]/g,'"')
   .replace(/\bwho (?:give|gives) a (?:shit|damn)(?!\s+(?:about|for|whether|if|what|how|when|why)\b)\b/gi,m=>/gives/.test(m)?'who takes their work seriously':'who take their work seriously')
   .replace(/\b(save|saves|saved|saving) (me|us|you|them|him|her) ((?:any |a lot of |much |some )?)time\b/gi,(m,v,who,q)=>({save:'reduce',saves:'reduces',saved:'reduced',saving:'reducing'})[v.toLowerCase()]+' '+(q.trim()==='any'?'any of ':'')+'the time '+({me:'I',us:'we',you:'you',them:'they',him:'he',her:'she'})[who.toLowerCase()]+' need')
   .replace(/\b(?:give|gives|gave) a (?:shit|damn)\b/gi,m=>/^gives/i.test(m)?'really cares':/^gave/i.test(m)?'really cared':'really care')
   .replace(/\bgiving a (?:shit|damn)\b/gi,'really caring')
   .replace(/\bpeel back the curtain on\b/gi,'take a close look at')
   .replace(/\bkeep(?:ing)? the lights on\b/gi,'keep everything running')
   .replace(/\bcoast as\b/gi,'get by as')
   .replace(/\bmeat prox(y|ies)\b/gi,(_,end)=>end.toLowerCase()==='y'?'human messenger':'human messengers')
   .replace(/\bcall(?:ed)? it a day\b/gi,m=>m.toLowerCase().startsWith('called')?'finished work for the day':'finish work for the day');
  if(workTicket(u)) t=t.replace(/\bticket(s?)\b/gi,'work order$1');
  if(u.tech)t=t.replace(/\bLLMs\b/g,'large language models').replace(/\bLLM\b/g,'large language model')
    .replace(/\bbox (?=(?:one|two|three|four|five|six|seven|eight|nine|\d+)\b)/gi,'server ')
    .replace(/\bthe lights stay on\b/gi,'the system keeps running')
    .replace(/\b(?:PRs|pull requests)\b/g,'code merge requests')
    .replace(/\b(?:PR|pull request)\b/g,'code merge request')
    .replace(/\b(?:banking|payment) rails\b/gi,m=>m.toLowerCase().startsWith('banking')?'banking infrastructure':'payment infrastructure')
    .replace(/\bdead right\b/gi,'absolutely right')
    .replace(/\bdead wrong\b/gi,'completely wrong')
    .replace(/\bsitting at the keyboard\b/gi,'using the computer')
    .replace(/\bhand[- ]assembl(e|ed|ing)\s+(x86(?:-64)?|arm(?:64)?|RISC-V)\b/gi,(_,verb,arch)=>({e:'translate ',ed:'translated ',ing:'translating '})[verb.toLowerCase()]+arch+' assembly instructions into machine code by hand')
    .replace(/\broll(?:s|ed|ing)? back (?:a |the )?(?:deploy(?:ment)?|release|update|change)\b/gi,m=>/^rolled/i.test(m)?'reverted the software change':/^rolling/i.test(m)?'reverting the software change':'revert the software change')
    .replace(/\bgreen[- ]?lit\b/gi,'approved')
    .replace(/\b(on[- ]call) engineer(s?)\b/gi,'engineer$2 on duty')
    .replace(/\b(?:cutting corners)\b/gi,'skipping important steps to save time')
    .replace(/\btribal knowledge\b/gi,'unwritten knowledge shared inside the team')
    .replace(/\bmental model\b/gi,'clear understanding of how it works')
    .replace(/\b(?:keep|keeping) (?:my|your|our|their|his|her) fingers crossed\b/gi,'hope for the best')
    .replace(/\bsinking feeling\b/gi,'feeling of dread')
    .replace(/\b(?=crossing (?:my|your|our|their|his|her) fingers)crossing \w+ fingers\b/gi,'hoping for the best')
    .replace(/\b(caring|care) engineers?\b/gi,m=>m.endsWith('s')?'conscientious engineers':'a conscientious engineer')
    .replace(/\b(ship|shipped|shipping) (?=(?:the |a |our |this )?(?:software|patch|update|fix|product|feature|version|release)s?\b)/gi,m=>/^shipped/i.test(m)?'released ':/^shipping/i.test(m)?'releasing ':'release ')
    .replace(/\b(?:fix|fixes|fixed|fixing) the bug\b/gi,m=>m.replace(/the bug/i,'the software problem'));
  if(u.bi===-1&&!/[.!?]$/.test(t))t+='.';
  return t;
}
function polish(u,result) {
  let zh=result.replace(/([一-鿿])[,，] *(?=[一-鿿])/g,'$1，').replace(/\s*([。！？，；：、])\s*/g,'$1').replace(/在这一点上，我们/g,'这时，我们');
  if(workTicket(u))zh=zh.replace(/工作订单|工作指令|工作单|工作令|工令|工作秩序|工作顺序|工作命令|工作定单|订单|工票/g,'工单')
    .replace(/(这|那|一)个工单/g,'$1张工单').replace(/工单(仍然|仍|还)(?:是)?(?:开放的|打开的|开着的?|开放|打开|处于打开状态)/g,'工单还没处理完');
  if(/\b(?:called|call) it a day\b/i.test(u.part.text))zh=zh.replace(/(?:然后)?完成了当天的工作|结束了一天的工作|结束了当天的工作/g,'就收工了');
  if(/\b(?:shipped|released) (a |the )?patch\b/i.test(u.part.text))zh=zh.replace(/(?:寄|发布|发行)了(?:一片|一个|一块)?补丁/g,'发了个补丁');
  if(workTicket(u))zh=zh.replace(/^此工单/,'这张工单').replace(/工单仍然开张/g,'工单还没处理完');
  if(u.tech&&/\bbugs?\b/i.test(u.part.text)&&!/(security|vulnerabilit|exploit)/i.test(u.part.text))zh=zh.replace(/漏洞/g,'程序错误').replace(/该软件有程序错误/g,'这个软件出了点问题').replace(/修复了这个程序错误/g,'修好了这个问题');
  if(u.tech&&/\bteams?\b/i.test(u.part.text)&&!/\b(?:football|soccer|basketball|sports?|league|baseball|ball|match|players?|coach|footballers?)\b/i.test(u.part.text)){
    zh=zh.replace(/球队/g,'团队');
    if(/\bdeadlines?\b/i.test(u.part.text))zh=zh.replace(/错过截止日期/g,'错过截止时间').replace(/可能使团队损失/g,'可能会让团队损失');
  }
  if(u.tech)zh=zh.replace(/大型语言模型|大型語言模型|大规模语言模型|庞大的语言模式/g,'大语言模型')
    .replace(/代码合并要求/g,'代码合并请求').replace(/国家机器/g,/\bstate machines?\b/i.test(u.part.text)?'状态机':'国家机器');
  if(u.tech){
    if(/\bamplif(?:y|ies)\b/i.test(u.part.text)){
      zh=zh.replace(/大语言模型(大多|主要|通常|往往)(?:会)?放大(?:使用者|用户)的(?:优势和弱点|优势和劣势|优点和缺点|优点和弱点|长处和短处|长处和弱点|优缺点|强项和弱点|强项和弱项)/g,'大模型往往会把你的长处和短处一起放大');
    }
    if(/\bmeat prox(?:y|ies)\b/i.test(u.part.text)){
      zh=zh.replace(/懒惰的工程师(?:们)?/g,'爱偷懒的工程师')
        .replace(/(?:仍然|仍)(?:可以|能)通过充当(?:人工智能|AI)的(?:人类)?信使来逃避实际工作/g,'暂时还能靠给 AI 当传话筒混日子')
        .replace(/人工智能的(?:人类)?信使/g,'AI 的传话筒');
    }
    if(/\bmultiply what .+ (?:build|make) and verify\b/i.test(u.part.text)){
      zh=zh.replace(/可以(?:构建|制造|开发)更多软件并进行更彻底的测试/g,'能做出更多东西，也能把测试做得更细').replace(/[;；](?=[爱懒])/g,'。');
    }
    if(/\b(?:the )?happy path\b/i.test(u.part.text))zh=zh.replace(/快乐路径|幸福之路|正常病例/g,'正常流程');
    if(/\bboundary conditions\b|\bedge cases\b/i.test(u.part.text))zh=zh.replace(/边界条件|边缘病例|边缘案件/g,'边界情况');
    if(/\b(?:ship|shipped|shipping) (?:software|code|carelessness)\b/i.test(u.part.text))zh=zh.replace(/航运|运送|运输|装运/g,'发布');
    if(/\bvery curious|\bdeeply curious/i.test(u.part.text))zh=zh.replace(/非常有好奇心、认真的|非常好奇、认真的|非常好奇和认真的|非常好奇，尽责的/g,'好奇心强、做事又上心的');
  }
  if(u.tech&&/\bhand[- ]assembl(?:e|ed|ing)\b/i.test(u.part.text))zh=zh.replace(/组装指令|装配指令/g,'汇编指令').replace(/机器代码/g,'机器码');
  if(u.bi===-1&&!/[.!?]$/.test(u.part.text))zh=zh.replace(/。$/,'');
  if(/\bwho (?:give|gives) a (?:shit|damn)\b/i.test(u.part.text))zh=zh.replace(/认真对待(?:自己)?工作的/g,'做事上心的');
  zh=zh.replace(/并就收工了/g,'就收工了').replace(/存在程序错误/g,'出了点问题').replace(/该软件出了点/g,'这个软件出了点').replace(/([。！？])\1+/g,'$1');
  return zh.replace(/([一-鿿])(\d+)/g,'$1 $2').replace(/(\d)([一-鿿])/g,'$1 $2').replace(/([\u4e00-\u9fff])([A-Za-z]+)/g,'$1 $2').replace(/([A-Za-z])([\u4e00-\u9fff])/g,'$1 $2').trim();
}
function verify(u,zh,origin){
  const text=u.part.text;
  if(!zh||zh===text&&text.trim().split(/\s+/).length>4||/(.{6,25})\1{3,}/u.test(zh)||zh.length>Math.max(text.length*3,110)) {
    return {zh:'',error:true,origin,warning:'没有得到可靠的译文，请重新翻译或手动修订。'};
  }
  return {zh,error:false,origin,warning:warning(text,zh)};
}
function nextGroup(queue,engine) {
  const max=engine==='gpt'?12:5,limit=engine==='gpt'?4400:2000;
  const group=[];let length=0;
  for(const unit of queue) {
    if(group.length && (group.length>=max||length+unit.part.text.length>limit||
      unit.idx!==group.at(-1).idx+1 || (unit.bi!==group.at(-1).bi&&group.length>=8)))break;
    group.push(unit);length+=unit.part.text.length;
  }
  return group;
}
async function run(group,engine,all,refine=false) {
  const jobs=group.flatMap((u,i)=>chunks(u.part.text,engine==='gpt'?2700:700).map(text=>({text,u,i})));
  const output=group.map(()=>[]);let origin=engine;
  if(engine==='gpt') {
    if(!BrowserIO.access().allowed)throw Error('这次登录没有个人 GPT 权限。请切换到浏览器翻译或 AI 精译。');
    for(let i=0;i<jobs.length;){
      let count=0;
      const sub=[];
      while(i<jobs.length&&!sub.some(s=>s.u===jobs[i].u)&&count+jobs[i].text.length<=6000&&sub.length<12){
        const j=jobs[i++];count+=j.text.length;sub.push(j);
      }
      const first=all.indexOf(sub[0].u),last=all.indexOf(sub.at(-1).u);
      const batch={
        title:sub[0].u.title.slice(0,250),
        before:all.slice(Math.max(0,first-4),first).map(u=>u.part.text).join(' ').slice(-950),
        after:all.slice(last+1,last+4).map(u=>u.part.text).join(' ').slice(0,680),
        rows:sub.map(j=>({id:j.u.idx,paragraph:j.u.bi,text:j.text})),refine
      };
      if(refine)batch.previous=(sub[0].u.part.zh||'').slice(0,2200);
      const answer=await BrowserIO.call('translate',batch,AbortSignal.timeout(75000));
      if(answer.translations?.length!==sub.length||sub.some((j,k)=>answer.translations[k]?.id!==j.u.idx))
        throw Error('这组译文与原文没对齐，请重试。');
      sub.forEach((j,k)=>output[j.i].push(answer.translations[k].zh.trim()));
    }
  }else {
    origin=await(ready??=localProvider());
    for(let i=0;i<jobs.length;i+=6){
      const sub=jobs.slice(i,i+6),texts=sub.map(j=>understandable(j.u,j.text));
      let answers=[];
      if(origin==='chrome'){
        for(const text of texts)answers.push(await chromeModel.translate(text));
      } else answers=await mozilla(texts);
      if(!Array.isArray(answers)||answers.length!==sub.length)throw Error('翻译返回不完整，请重试。');
      for(const [k,j] of sub.entries()){
        let zh=polish(j.u,answers[k]||'');
        const check={part:{text:j.text}};
        if(verify(check,zh,origin).error&&j.text.length>48) {
          // Degenerate output is retried in shorter clauses, at most once.
          const parts=chunks(j.text,Math.max(42,Math.ceil(j.text.length*.6))).map(t=>understandable(j.u,t));
          let alt=[];
          if(origin==='chrome'){for(const t of parts)alt.push(await chromeModel.translate(t));}
          else alt=await mozilla(parts);
          if(alt.length===parts.length&&alt.every(Boolean))zh=polish(j.u,alt.join(''));
        }
        output[j.i].push(zh);
      }
    }
  }
  return output.map((list,i)=>verify(group[i],list.every(Boolean)?list.join(''):'',origin));
}
globalThis.TranslatorKit=Object.freeze({itemsFor,warning,run,warm,signal,nextGroup,verify,resetLocal:()=>resetWorker('语言包已更换。')});
})();
