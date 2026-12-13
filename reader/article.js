/* Text-only article extraction. Neither a downloaded node nor its attributes
   are inserted into the app. Article links are reconstructed from URL + text. */
(() => {
  'use strict';
  const clean = t => (t || '').replace(/[\s\u00a0]+/g,' ').trim();
  const eq = (a,b) => clean(a).toLowerCase()===clean(b).toLowerCase();
  const safeURL = (s,base) => {
    try {
      if (!s || !s.trim() || s.trim().startsWith('#')) return '';
      const url = new URL(s,base || undefined);
      return /^(https?):$/.test(url.protocol) && !url.username && !url.password ? url.href : '';
    } catch { return ''; }
  };
  // Preserve exact source offsets, including punctuation and inter-sentence spaces.
  const segmenter = typeof Intl.Segmenter === 'function' ?
    new Intl.Segmenter('en',{granularity:'sentence'}) : null;
  function split(t) {
    if (!t) return [];
    const raw = segmenter ? Array.from(segmenter.segment(t),p=>p.segment) :
      t.split(/(?<=[.!?])(?=\s+[A-Z“"])/);
    const out=[];
    let part='';
    for(let i=0;i<raw.length;i++) {
      part += raw[i];
      const next = (raw[i+1] || '').trim();
      const last = part.trim();
      if (next && (
        /(?:^|\s)(?:Mr|Ms|Mrs|Dr|Prof|Sr|Capt|Rev|Gen|St|No|Fig|Eq|vs|e\.g|i\.e|cf|approx|vol|pp|dept|a\.k\.a)\.$/i.test(last)
        || /(?:^|\s)[A-Z]\.$/.test(last) && /^[A-Z][a-z]/.test(next)
        || /\b(?:U\.S|U\.K|U\.N|Ph\.D)\.$/.test(last) && /^(?:[a-z]|[A-Z][a-z]+ (?:[A-Z]|of ))/.test(next)
        || /[?!.”][”"’)]$/.test(last) && /^[a-z]/.test(next)
        || /^\d{1,3}\.$/.test(last)
      )) continue;
      if (last) out.push(part);
      part='';
    }
    if (part) out.push(part);
    let from=0;
    return out.map(chunk=>{
      const text=chunk.trim(), start=from+chunk.indexOf(text);
      from+=chunk.length;
      return {text,start};
    });
  }
  function make(kind,text,links=[]) {
    text = kind==='code'?text.trimEnd():clean(text);
    let parts=['code','h','title'].includes(kind)?[{text,start:0}]:split(text);
    if (clean(parts.map(p=>p.text).join(' '))!==clean(text)) {
      // Segmenter may split without whitespace. Keep offsets if all characters survived.
      const same=parts.map(p=>p.text).join('').replace(/\s/g,'')===text.replace(/\s/g,'');
      if(!same) parts=[{text,start:0}];
    }
    return {kind, text,links,parts};
  }
  function html(source,url) {
    const doc=new DOMParser().parseFromString(source,'text/html');
    const meta=key=>clean(doc.querySelector('meta[property="'+key+'"],meta[name="'+key+'"]')?.content);
    const og=meta('og:title');
    const h1=doc.querySelector('article h1,main h1,[role="main"] h1')||doc.querySelector('h1');
    let title=clean(h1?.textContent) || og || clean(doc.title);
    let author=meta('author')||clean(doc.querySelector('[rel="author"],[itemprop="author"] [itemprop="name"],.byline .author,article .author strong,.author-name,.author.vcard .fn')?.textContent)||meta('article:author');
    if (author.length>80 || /^https?:/.test(author)) author='';
    const site=meta('og:site_name');
    const date=(meta('article:published_time')||doc.querySelector('time[datetime]')?.getAttribute('datetime')||'').match(/^\d{4}-\d\d-\d\d/)?.[0]||'';
    const declared=Number(meta('article:word_count')||doc.querySelector('[itemprop="wordCount"]')?.getAttribute('content')||
      Array.from(doc.querySelectorAll('script[type="application/ld+json"]'),n=>n.textContent.match(/"wordCount"\s*:\s*"?(\d{2,8})/i)?.[1]).find(Boolean));
    const hasGate=!!doc.querySelector('.paywall,[data-paywall],.subscription-wall,.meteredContent')||
      /(?:subscribe to (?:read|continue)|sign in to (?:read|continue)|this (?:article|post) is for (?:paid )?subscribers)/i.test(doc.body.innerText||doc.body.textContent);
    const base=safeURL(doc.querySelector('base')?.getAttribute('href'),url)||url;
    // Readability otherwise resolves relative URLs against the reader's
    // file:// origin, losing links on pages without a semantic article root.
    for(const a of doc.querySelectorAll('a[href]')) {
      const absolute=safeURL(a.getAttribute('href'),base);
      if(absolute)a.setAttribute('href',absolute);
      else a.removeAttribute('href');
    }
    const leads=[...doc.querySelectorAll('p.lede,p.lead,.article-subtitle,.article-dek,.post-subtitle,.subheadline,header .subtitle,[itemprop="description"],.article__standfirst,.layout__header .content-section > p,.article-header .description')];
    // H1 + introductory paragraph may be outside <article>, e.g. an editorial hero.
    if (h1?.nextElementSibling?.matches('p') && !h1.nextElementSibling.matches('.byline,.author,.date') &&
        clean(h1.nextElementSibling.textContent).length>=60) leads.push(h1.nextElementSibling);
    const bypass=/^(?:just a moment|access denied|attention required|403 forbidden|are you (?:a )?(?:human|robot)|error 40\d|404 (?:page )?not found|sign in to continue|enable javascript)/i;
    if(bypass.test(title)) throw Error('网站返回了验证或登录页。请用浏览器打开原文，复制可见正文再粘贴。');
    doc.querySelectorAll('script,noscript,style,link,iframe,object,embed,svg,canvas,audio,video,nav,form,dialog,button,template,footer,[hidden],[aria-hidden="true"],[inert],[role="navigation"],[role="banner"],[role="contentinfo"],[role="complementary"].sidebar,[role="dialog"],[role="button"],[data-ad-slot],.ad,.ads,.advertisement,.cookie-banner,.share-buttons,.social-share,.socials,.post-meta,.article-meta,.byline,.cover-credit,.read-more,.more-reading,.related-posts,.related-articles,.post-footer,.article-footer,.newsletter-signup,.subscribe-widget,.paywall,.comments,#comments,.sidebar,.author-bio,.author-box,aside.author,.breadcrumb,.breadcrumbs,.toc,#toc,header nav,.visually-hidden,.sr-only').forEach(e=>e.remove());
    for (const e of doc.querySelectorAll('[style]')) {
      if(/(?:^|;)\s*(?:display\s*:\s*none|visibility\s*:\s*hidden)\b/i.test(e.getAttribute('style'))) e.remove();
    }
    doc.querySelectorAll('.entry-meta,.post-categories,.wp-block-post-terms,.post-tags,.post-navigation,.article-tools,.author.vcard').forEach(e=>e.remove());
    const length=n=>clean(n?.textContent).length;
    const rank=n=>length(n)+80*n.querySelectorAll('p').length - [...n.querySelectorAll('a')].reduce((v,x)=>v+length(x)*1.5,0);
    const best=list=>Array.from(list).sort((a,b)=>rank(b)-rank(a))[0];
    let root=best(doc.querySelectorAll('article,[itemprop="articleBody"],.post-content,.article-content,.entry-content,.post-body,.article-body,[role="article"],.markdown-body'));
    const main=best(doc.querySelectorAll('main,[role="main"],#main-content'));
    // Table-based sites sometimes put the entire essay inside one <font> or
    // one <td>, with pairs of BRs taking the place of paragraph elements.
    const legacy=[...doc.querySelectorAll('td,font')].filter(n=>!n.querySelector('table') && n.querySelectorAll('br').length>=4);
    if (!root && legacy.length) {
      const candidate=best(legacy);
      if (length(candidate)>length(doc.body)*.6) root=candidate;
    }
    if (!root || length(root)<100 || main && !main.contains(root) && length(main)>2*length(root)) {
      root=main;
      try {
        const parsed=new Readability(doc.cloneNode(true), {charThreshold:100,serializer:node=>node}).parse();
        if(parsed && length(parsed.content)>0 && (!main || length(parsed.content)>=length(main)*0.7)) {
          root=parsed.content;
          if(!og && !h1 && parsed.title) title=clean(parsed.title);
          if(!author && parsed.byline?.length<80) author=clean(parsed.byline);
        }
      } catch { /* fall back to semantic main, then body */ }
      root ||= doc.body;
    }
    for(const br of root.querySelectorAll('br')){
      if(!br.parentNode||br.closest('pre'))continue;
      let next=br.nextSibling;
      while(next && (next.nodeType===8 || next.nodeType===3&&!next.data.trim()))next=next.nextSibling;
      if(next?.localName==='br') {
        next.remove();
        br.replaceWith(doc.createElement('hr'));
      }
    }
    const blocks=[];
    function textBlock(kind,nodes) {
      let raw='', anchors=[];
      function walk(n) {
        if (n.nodeType===3) {raw+=n.data;return;}
        if(n.nodeType!==1)return;
        if(n.localName==='br'){raw+=' ';return;}
        if(n.localName==='img'){
          const a=clean(n.getAttribute('alt'));
          if (a.length>8 && !/^(?:image|photo|figure|icon|logo)$/i.test(a) && !n.closest('figure')?.querySelector('figcaption')) raw+=' '+a+' ';
          return;
        }
        const href=n.localName==='a'?safeURL(n.getAttribute('href'),base):'';
        const offset=raw.length;
        const before=href ? clean(raw).length : 0;
        for(const child of n.childNodes) walk(child);
        if (href && raw.length>offset) anchors.push({label:clean(raw.slice(offset)),href,before});
      }
      for (const n of nodes) walk(n);
      const text=clean(raw);
      if(!text || eq(text,title)) return;
      let cursor=0;
      const links=[];
      for (const {label,href,before} of anchors) {
        if (!label)continue;
        const start=text.indexOf(label,Math.max(before,cursor));
        if(start>=0) { cursor=start+label.length;links.push({start,end:cursor,href}); }
      }
      blocks.push(make(kind,text,links));
    }
    const blockNames='p,div,article,section,header,h1,h2,h3,h4,h5,h6,li,ol,ul,pre,blockquote,figure,figcaption,aside,table,tr,td,th,dt,dd,hr,details,summary,main,address,dl';
    function scan(node, parentKind='text') {
      const tag=node.localName;
      if (tag==='pre') {
        if (node.textContent.trim()) blocks.push(make('code',node.textContent));
        return;
      }
      if(tag==='hr')return;
      if(tag==='tr'&&!node.querySelector('table,p,hr,pre,li,blockquote')) {
        const cells=Array.from(node.children,c=>clean(c.textContent));
        if(cells.join('').trim()) blocks.push(make('table',cells.join('  ·  ')));
        return;
      }
      if(tag==='header'&&node.querySelector('h1')) {
        for(const child of node.querySelectorAll('p, h2')) if (!child.matches('.byline,.author,.date,.meta')) textBlock('lead',[child]);
        return;
      }
      let kind=({h1:'h',h2:'h',h3:'h',h4:'h',h5:'h',h6:'h',dt:'h',blockquote:'quote',figcaption:'caption',li:'list',summary:'h'})[tag]||parentKind;
      if(leads.includes(node)) kind='lead';
      let inline=[];
      function flush(){if(inline.length) textBlock(kind,inline);inline=[];}
      for(const n of node.childNodes) {
        if(n.nodeType===1 && (n.matches(blockNames)||n.querySelector(blockNames))) {
          flush();scan(n,kind);
        } else inline.push(n);
      }
      flush();
    }
    scan(root);
    // Restore the lead only if it is visible, outside the selected subtree,
    // and not already present in the extracted copy.
    const prelude=[];
    for (const node of new Set(leads)) {
      const text=clean(node.textContent);
      if(!node.isConnected||!text||node.closest('aside,footer,nav')||eq(text,title)) continue;
      const existing=blocks.find(b=>eq(b.text,text));
      if (existing) { if(blocks.indexOf(existing)<2) existing.kind='lead'; continue; }
      if(prelude.some(b=>eq(b.text,text)) || blocks.some(b=>b.text.startsWith(text))) continue;
      if(node.closest('article') && node.closest('article')!==root && !root.contains(node)) continue;
      if (node.ownerDocument===root.ownerDocument &&
          !(node.compareDocumentPosition(root)&Node.DOCUMENT_POSITION_FOLLOWING)) continue;
      const before=blocks.length;
      textBlock('lead',[node]); if(blocks.length>before) prelude.push(blocks.pop());
    }
    blocks.unshift(...prelude);
    if(!blocks.length||blocks.every(b=>b.kind==='h'||b.kind==='caption')) throw Error('没有读到正文。请在浏览器里复制文章内容，再粘贴到这里。');
    if (blocks.length<5 && /(?:please enable javascript|subscribe to (?:read|continue)|sign in to read|verify you are human)/i.test(blocks.map(b=>b.text).join(' '))) throw Error('网页只返回了登录或加载提示。请复制浏览器里能看到的正文。');
    const words=blocks.reduce((n,b)=>n+b.text.split(/\s+/g).length,0);
    let caution='';
    if (declared>100 && words<declared*.8)
      caution='网站标注约 '+declared+' 词，本次读到 '+words+' 词，可能有段落未加载。';
    else if(hasGate && words<550)caution='页面含订阅或登录提示，可能只读到了部分正文。';
    else if(words<55)caution='这页只读到 '+words+' 词。如果原文更长，请核对网页。';
    return {title:title?make('title',title):null,author,site,url,date,blocks,caution};
  }
  function plain(source) {
    const raw=source.replace(/\r\n?/g,'\n').trim();
    if(!raw)throw Error('请粘贴文章链接或英文正文。');
    const blocks=[];
    let title=null,code=null;
    for(const line of raw.split('\n')) {
      const s=line.trim();
      if(/^(\x60{3}|~~~)/.test(s)){
        if(code===null) {code=[];continue;}
        if(code.length) blocks.push(make('code',code.join('\n')));
        code=null;continue;
      }
      if(code) {code.push(line);continue;}
      if(!s) continue;
      if(!blocks.length&&!title&&/^#\s+/.test(s)) title=make('title',s.replace(/^#\s+/,''));
      else if(/^#{1,6}\s+/.test(s)) blocks.push(make('h',s.replace(/^#{1,6}\s+/,'')));
      else if(/^>\s+/.test(s)) blocks.push(make('quote',s.slice(2)));
      else if(/^[-*•]\s+/.test(s)) blocks.push(make('list',s.slice(2)));
      else blocks.push(make('text',s));
    }
    if(code?.length) blocks.push(make('code',code.join('\n')));
    if (!blocks.length && title) {blocks.push(make('text',title.text));title=null;}
    if(!blocks.length)throw Error('没有可读文字，请再粘贴一次。');
    return {title,author:'',site:'',url:'',date:'',blocks};
  }
  globalThis.Article=Object.freeze({html,plain,split,clean,safeURL});
})();
