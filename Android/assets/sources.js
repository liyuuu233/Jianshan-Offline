'use strict';
/* Book sources (Legado/阅读 JSON) for Android.
   Imported rules are data only: JavaScript in rules is never executed. */
const SourceEngine=(()=>{
 const unsupported=msg=>{const e=new Error(msg||'书源规则包含不支持的 JavaScript');e.unsupported=true;return e};
 const cleanText=t=>String(t??'').replace(/\u00a0/g,' ').replace(/[ \t]+/g,' ').replace(/\n{3,}/g,'\n\n').trim();
 const decodeEntities=t=>String(t??'')
  .replace(/&#x([0-9a-f]+);/gi,(_,n)=>String.fromCodePoint(parseInt(n,16)))
  .replace(/&#(\d+);/g,(_,n)=>String.fromCodePoint(+n))
  .replace(/&nbsp;/gi,' ').replace(/&amp;/gi,'&').replace(/&lt;/gi,'<')
  .replace(/&gt;/gi,'>').replace(/&quot;/gi,'"').replace(/&apos;|&#39;/gi,"'");
 const stripTags=t=>cleanText(decodeEntities(String(t??'')
  .replace(/<script[\s\S]*?<\/script>/gi,'').replace(/<style[\s\S]*?<\/style>/gi,'')
  .replace(/<br\s*\/?>/gi,'\n').replace(/<\/(p|div|section|article|li|h[1-6]|tr)>/gi,'\n')
  .replace(/<[^>]+>/g,'')));
 function resolveUrl(url,base){
  url=cleanText(url);if(!url)return '';
  if(url.startsWith('//')){try{return new URL(base).protocol+url}catch(e){return 'https:'+url}}
  try{return new URL(url,base||undefined).href}catch(e){return url}
 }
 function checkUnsupported(rule){
  const r=String(rule??'');
  if(/<js>|@js:|\bjava\.|\bsource\.|\bcookie\.|\bcache\.|\beval\s*\(|function\s*\(|=>/.test(r))throw unsupported();
  for(const m of r.matchAll(/\{\{([\s\S]*?)\}\}/g)){
   if(!/^(key|page|baseUrl|bookUrl|tocUrl|chapterUrl|sourceUrl)$/.test(m[1].trim()))throw unsupported('书源规则包含不支持的模板：{{'+m[1].trim().slice(0,40)+'}}');
  }
  return r;
 }
 function splitTop(rule,ops){
  const out=[];let depth=0,quote='',start=0;
  for(let i=0;i<rule.length;i++){
   const c=rule[i];
   if(quote){if(c===quote&&rule[i-1]!=='\\')quote='';continue}
   if(c==='"'||c==="'"){quote=c;continue}
   if(c==='['||c==='(')depth++;
   if(c===']'||c===')')depth--;
   if(depth===0)for(const op of ops)if(rule.startsWith(op,i)){
    out.push({op:ops===undefined?null:out.length?out.op:null,text:rule.slice(start,i)});out.op=op;start=i+op.length;i+=op.length-1;break;
   }
  }
  out.push({text:rule.slice(start)});return out;
 }
 function splitReplace(rule){
  const i=rule.indexOf('##');if(i<0)return{rule,replacements:[]};
  const rest=rule.slice(i+2),parts=rest.split('##');
  return{rule:rule.slice(0,i),replacements:[{pattern:parts[0]||'',value:parts[1]??''}]};
 }
 function applyReplace(values,replacements){
  let out=values;
  for(const {pattern,value} of replacements){
   if(!pattern)continue;
   let re;try{re=new RegExp(pattern,'g')}catch(e){continue}
   out=out.map(v=>typeof v==='string'?v.replace(re,value):v);
  }
  return out;
 }
 /* ---------- tiny HTML DOM (shared by WebView and Node tests) ---------- */
 const voidTags=new Set('area base br col embed hr img input link meta param source track wbr'.split(' '));
 function parseHTML(html){
  const root={tag:'#root',attrs:{},children:[],parent:null};
  let cur=root;
  const token=/<!--[\s\S]*?-->|<![^>]*>|<\/?[a-zA-Z][^>]*>|[^<]+|</g;
  let m;
  while((m=token.exec(String(html??'')))){
   const t=m[0];
   if(t.startsWith('<!--')||t.startsWith('<!'))continue;
   if(t[0]!=='<'||t==='<'){cur.children.push({tag:'#text',text:decodeEntities(t),children:[],parent:cur});continue}
   const close=t.startsWith('</');
   const name=(t.match(/^<\/?\s*([a-zA-Z0-9-]+)/)||[])[1]?.toLowerCase();if(!name)continue;
   if(close){let n=cur;while(n&&n.tag!==name)n=n.parent;if(n&&n.parent)cur=n.parent;continue}
   const attrs={};
   const attrText=t.slice(t.indexOf(name)+name.length,-1);
   for(const a of attrText.matchAll(/([^\s"'<>\/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'<>=]+)))?/g))
    attrs[a[1].toLowerCase()]=decodeEntities(a[2]??a[3]??a[4]??'');
   const node={tag:name,attrs,children:[],parent:cur};
   cur.children.push(node);
   if(!voidTags.has(name)&&!/\/\s*>$/.test(t))cur=node;
  }
  return root;
 }
 const isEl=n=>n&&n.tag&&n.tag[0]!=='#';
 const childEls=n=>(n?.children||[]).filter(isEl);
 function descendants(n,out=[]){
  for(const c of n?.children||[]){if(isEl(c)){out.push(c);descendants(c,out)}}
  return out;
 }
 function nodeText(n){
  if(!n)return '';if(n.tag==='#text')return n.text||'';
  if(n.tag==='script'||n.tag==='style')return '';
  if(n.tag==='br')return '\n';
  let s=(n.children||[]).map(nodeText).join('');
  if(/^(p|div|section|article|li|h[1-6]|tr|blockquote)$/.test(n.tag))s+='\n';
  return s;
 }
 const ownText=n=>(n?.children||[]).filter(c=>c.tag==='#text').map(c=>c.text).join('');
 function innerHTML(n){
  if(!n)return '';if(n.tag==='#text')return n.text||'';
  return (n.children||[]).map(c=>{
   if(c.tag==='#text')return c.text||'';
   const attrs=Object.entries(c.attrs||{}).map(([k,v])=>' '+k+'="'+String(v).replace(/"/g,'&quot;')+'"').join('');
   return '<'+c.tag+attrs+'>'+innerHTML(c)+'</'+c.tag+'>';
  }).join('');
 }
 function matchesSimple(n,sel){
  if(!isEl(n))return false;
  let rest=sel.trim();if(!rest||rest==='*')return true;
  const tag=rest.match(/^([a-zA-Z][\w-]*|\*)/);
  if(tag){if(tag[1]!=='*'&&n.tag!==tag[1].toLowerCase())return false;rest=rest.slice(tag[0].length)}
  while(rest){
   let m;
   if((m=rest.match(/^\.([\w-]+)/))){
    if(!(n.attrs.class||'').split(/\s+/).includes(m[1]))return false;
   }else if((m=rest.match(/^#([\w-]+)/))){
    if(n.attrs.id!==m[1])return false;
   }else if((m=rest.match(/^\[\s*([\w-]+)\s*(?:([*^$~|]?=)\s*(?:"([^"]*)"|'([^']*)'|([^\]]+)))?\s*\]/))){
    const v=n.attrs[m[1].toLowerCase()];if(v===undefined)return false;
    const want=(m[3]??m[4]??m[5]??'').trim();
    if(m[2]==='='&&v!==want)return false;
    if(m[2]==='*='&&!v.includes(want))return false;
    if(m[2]==='^='&&!v.startsWith(want))return false;
    if(m[2]==='$='&&!v.endsWith(want))return false;
    if(m[2]==='~='&&!v.split(/\s+/).includes(want))return false;
   }else if((m=rest.match(/^:(first-child|last-child|nth-child\((\d+)\)|eq\((-?\d+)\))/))){
    const sibs=childEls(n.parent),idx=sibs.indexOf(n);
    if(m[1]==='first-child'&&idx!==0)return false;
    if(m[1]==='last-child'&&idx!==sibs.length-1)return false;
    if(m[2]&&idx!==+m[2]-1)return false;
    if(m[3]!==undefined&&idx!==( +m[3]<0?sibs.length+ +m[3]:+m[3]))return false;
   }else return false;
   rest=rest.slice(m[0].length);
  }
  return true;
 }
 function cssSelect(nodes,selector){
  const parts=[];let depth=0,quote='',start=0,comb=' ';
  const push=(end,next)=>{const s=selector.slice(start,end).trim();if(s)parts.push({comb,s});comb=next};
  for(let i=0;i<selector.length;i++){
   const c=selector[i];
   if(quote){if(c===quote)quote='';continue}
   if(c==='"'||c==="'")quote=c;
   else if(c==='[')depth++;else if(c===']')depth--;
   else if(depth===0&&c==='>'){push(i,'>');start=i+1}
   else if(depth===0&&/\s/.test(c)){
    let j=i;while(j<selector.length&&/\s/.test(selector[j]))j++;
    if(selector[j]==='>')continue;
    if(selector.slice(start,i).trim()){push(i,' ');start=j;i=j-1}
   }
  }
  push(selector.length,' ');
  let cur=nodes;
  for(const {comb,s} of parts){
   const next=[];
   for(const n of cur){
    const pool=comb==='>'?childEls(n):descendants(n);
    for(const c of pool)if(matchesSimple(c,s)&&!next.includes(c))next.push(c);
   }
   cur=next;
  }
  return cur;
 }
 function applyIndex(list,seg){
  let m=seg.match(/^(.*?)(?:\.(-?\d+)|\[(-?\d+)\])$/);
  if(m&&!/^(tag|class|id)\.$/.test(m[1]+'.')){
   const idx=+(m[2]??m[3]);
   return{seg:m[1],list:list[idx<0?list.length+idx:idx]?[list[idx<0?list.length+idx:idx]]:[]};
  }
  m=seg.match(/^(.*?)!([\d:]+)$/);
  if(m){
   const drop=new Set();
   for(const p of m[2].split(':')){if(p!=='')drop.add(+p)}
   return{seg:m[1],list:list.filter((_,i)=>!drop.has(i))};
  }
  return{seg,list};
 }
 function legadoSelect(nodes,seg){
  let indexed=applyIndex(nodes,seg); // placeholder, index applied after selection below
  let s=seg,indexSpec=null;
  let m=s.match(/^(.*?)!([\d:]+)$/);
  if(m){indexSpec={exclude:m[2]};s=m[1]}
  else{
   m=s.match(/^(.*)\.(-?\d+)$/);
   // tag.div.0 / class.item.0 / div.0, but not a plain class name ending in digits
   if(m&&/^(tag|class|id)\./.test(s)){indexSpec={at:+m[2]};s=m[1]}
  }
  let out=[];
  if(s==='children')out=nodes.flatMap(childEls);
  else if(s.startsWith('tag.')){const t=s.slice(4).toLowerCase();out=nodes.flatMap(n=>descendants(n).filter(c=>c.tag===t))}
  else if(s.startsWith('class.')){const c=s.slice(6);out=nodes.flatMap(n=>descendants(n).filter(x=>(x.attrs.class||'').split(/\s+/).includes(c)))}
  else if(s.startsWith('id.')){const id=s.slice(3);out=nodes.flatMap(n=>descendants(n).filter(x=>x.attrs.id===id))}
  else if(s.startsWith('text.')){const k=s.slice(5);out=nodes.flatMap(n=>descendants(n).filter(x=>nodeText(x).includes(k)&&!childEls(x).some(c=>nodeText(c).includes(k))))}
  else if(s.startsWith('ownText.')){const k=s.slice(8);out=nodes.flatMap(n=>descendants(n).filter(x=>ownText(x).includes(k)))}
  else out=cssSelect(nodes,s);
  out=[...new Set(out)];
  if(indexSpec?.at!==undefined){const i=indexSpec.at;out=out[i<0?out.length+i:i]?[out[i<0?out.length+i:i]]:[]}
  if(indexSpec?.exclude){const drop=new Set(indexSpec.exclude.split(':').filter(Boolean).map(Number));out=out.filter((_,i)=>!drop.has(i))}
  return out;
 }
 function xpathSelect(nodes,rule){
  let attr=null;
  const attrMatch=rule.match(/\/@([\w-]+)$/);
  if(attrMatch){attr=attrMatch[1].toLowerCase();rule=rule.slice(0,-attrMatch[0].length)}
  if(/\/text\(\)$/.test(rule)){attr='text';rule=rule.replace(/\/text\(\)$/,'')}
  const steps=[];let i=0;
  while(i<rule.length){
   let axis='child';
   if(rule.startsWith('//',i)){axis='desc';i+=2}
   else if(rule[i]==='/'){i++}
   else if(rule.startsWith('.//',i)){axis='desc';i+=3}
   else if(rule[i]==='.'){i++;continue}
   if(i>=rule.length)break;
   let depth=0,quote='',start=i;
   while(i<rule.length){
    const c=rule[i];
    if(quote){if(c===quote)quote=''}
    else if(c==='"'||c==="'")quote=c;
    else if(c==='[')depth++;
    else if(c===']')depth--;
    else if(c==='/'&&depth===0)break;
    i++;
   }
   const step=rule.slice(start,i).trim();if(step)steps.push({axis,step});
  }
  let cur=nodes;
  for(const {axis,step} of steps){
   const tag=(step.match(/^([\w*-]+)/)||[])[1]?.toLowerCase()||'*';
   let pool=cur.flatMap(n=>axis==='desc'?descendants(n):childEls(n)).filter(n=>tag==='*'||n.tag===tag);
   for(const pred of step.matchAll(/\[([^\]]+)\]/g)){
    const p=pred[1].trim();let m;
    if(/^\d+$/.test(p))pool=pool[+p-1]?[pool[+p-1]]:[];
    else if(p==='last()')pool=pool.length?[pool[pool.length-1]]:[];
    else if((m=p.match(/^@([\w-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')$/)))pool=pool.filter(n=>n.attrs[m[1].toLowerCase()]===(m[2]??m[3]));
    else if((m=p.match(/^contains\(\s*@([\w-]+)\s*,\s*(?:"([^"]*)"|'([^']*)')\s*\)$/)))pool=pool.filter(n=>(n.attrs[m[1].toLowerCase()]||'').includes(m[2]??m[3]));
    else if((m=p.match(/^contains\(\s*(?:text\(\)|\.)\s*,\s*(?:"([^"]*)"|'([^']*)')\s*\)$/)))pool=pool.filter(n=>nodeText(n).includes(m[1]??m[2]));
    else if((m=p.match(/^@([\w-]+)$/)))pool=pool.filter(n=>n.attrs[m[1].toLowerCase()]!==undefined);
    else throw unsupported('不支持的 XPath 条件：['+p+']');
   }
   cur=[...new Set(pool)];
  }
  if(attr==='text')return cur.map(n=>cleanText(nodeText(n)));
  if(attr)return cur.map(n=>n.attrs[attr]||'').filter(Boolean);
  return cur;
 }
 /* ---------- JSONPath ---------- */
 function jsonPath(data,rule){
  let r=rule.trim();
  if(r.startsWith('@json:'))r=r.slice(6).trim();
  if(r==='$')return[data];
  if(!r.startsWith('$'))return[];
  let cur=[data],i=1;
  while(i<r.length){
   if(r.startsWith('..',i)){
    i+=2;
    const m=r.slice(i).match(/^([\w$-]+|\*)/);if(!m)break;
    const key=m[1];i+=m[0].length;const out=[];
    const walk=v=>{
     if(Array.isArray(v))v.forEach(walk);
     else if(v&&typeof v==='object')for(const [k,val] of Object.entries(v)){if(key==='*'||k===key)out.push(val);walk(val)}
    };
    cur.forEach(walk);cur=out;continue;
   }
   if(r[i]==='.'){
    i++;const m=r.slice(i).match(/^([\w$-]+|\*)/);if(!m)break;
    const key=m[1];i+=m[0].length;const out=[];
    for(const v of cur){
     if(Array.isArray(v)){for(const item of v)if(item&&typeof item==='object'&&key in item)out.push(item[key])}
     else if(v&&typeof v==='object'){if(key==='*')out.push(...Object.values(v));else if(key in v)out.push(v[key])}
    }
    cur=out;continue;
   }
   if(r[i]==='['){
    const end=r.indexOf(']',i);if(end<0)break;
    const inside=r.slice(i+1,end).trim();i=end+1;const out=[];
    for(const v of cur){
     if(inside==='*'){if(Array.isArray(v))out.push(...v);else if(v&&typeof v==='object')out.push(...Object.values(v))}
     else if(/^-?\d+$/.test(inside)){if(Array.isArray(v)){const item=v[+inside<0?v.length+ +inside:+inside];if(item!==undefined)out.push(item)}}
     else if(/^['"].*['"]$/.test(inside)){const key=inside.slice(1,-1);if(v&&typeof v==='object'&&key in v)out.push(v[key])}
     else if(inside.startsWith('?')){
      const m=inside.match(/\?\s*\(\s*@\.([\w$-]+)\s*(==|!=|contains)\s*(?:"([^"]*)"|'([^']*)'|([\d.]+))\s*\)/);
      if(!m)throw unsupported('不支持的 JSONPath 过滤：['+inside+']');
      const want=m[3]??m[4]??m[5];
      for(const item of Array.isArray(v)?v:[v]){
       const got=item?.[m[1]];
       if(m[2]==='=='&&String(got)===String(want))out.push(item);
       if(m[2]==='!='&&String(got)!==String(want))out.push(item);
       if(m[2]==='contains'&&String(got??'').includes(want))out.push(item);
      }
     }else throw unsupported('不支持的 JSONPath：['+inside+']');
    }
    cur=out;continue;
   }
   break;
  }
  return cur;
 }
 function plainPath(data,rule){
  let cur=[data];
  for(const part of rule.split('.')){
   const m=part.match(/^([\w$-]+)(?:\[(-?\d+|\*)\])?$/);if(!m)return[];
   const out=[];
   for(const v of cur){
    let val=Array.isArray(v)?v.map(x=>x?.[m[1]]).filter(x=>x!==undefined):v?.[m[1]];
    if(m[2]==='*'){if(Array.isArray(val))out.push(...val);else if(val!==undefined)out.push(val)}
    else if(m[2]!==undefined){if(Array.isArray(val)&&val[+m[2]]!==undefined)out.push(val[+m[2]])}
    else if(val!==undefined)out.push(val);
   }
   cur=out;
  }
  return cur;
 }
 const looksJSON=t=>{const s=String(t??'').trim();return s.startsWith('{')||s.startsWith('[')};
 function tryJSON(t){try{return JSON.parse(t)}catch(e){return undefined}}
 function extractOne(input,rule){
  rule=checkUnsupported(String(rule??'').trim());
  if(!rule)return input===undefined||input===null?[]:[input];
  if(rule.startsWith('@css:'))rule=rule.slice(5).trim();
  if(rule.startsWith('@xpath:'))rule=rule.slice(7).trim();
  let data=input;
  if(typeof data==='string'&&looksJSON(data)){
   const parsed=tryJSON(data);if(parsed!==undefined)data=parsed;
  }
  if(data&&typeof data==='object'&&!isEl(data)&&data.tag!=='#root'){
   if(rule.startsWith('$')||rule.startsWith('@json:'))return jsonPath(data,rule);
   if(/^[\w$-]+(\.[\w$-]+|\[-?\d+\]|\[\*\])*$/.test(rule))return plainPath(data,rule);
   // fall through: object may carry html/text fields handled by caller
   return[];
  }
  const nodes=Array.isArray(data)?data.filter(isEl):isEl(data)||data?.tag==='#root'?[data]:[parseHTML(String(data??''))];
  if(rule.startsWith('/')||rule.startsWith('.//'))return xpathSelect(nodes,rule);
  if(/^(text|href|src|html|all|ownText)$/.test(rule)){
   if(rule==='text'||rule==='all')return nodes.map(n=>cleanText(nodeText(n))).filter(Boolean);
   if(rule==='ownText')return nodes.map(n=>cleanText(ownText(n))).filter(Boolean);
   if(rule==='html')return nodes.map(innerHTML).filter(Boolean);
   return nodes.map(n=>n.attrs[rule]||'').filter(Boolean);
  }
  const segs=rule.split('@').map(s=>s.trim()).filter(Boolean);
  let cur=nodes,attr=null;
  segs.forEach((seg,idx)=>{
   const last=idx===segs.length-1;
   if(last&&segs.length>1&&/^(text|href|src|html|all|ownText|content|data-[\w-]+|[\w-]+)$/.test(seg)&&!/^(tag|class|id|children|text\.|ownText\.)/.test(seg)){
    attr=seg;return;
   }
   cur=legadoSelect(cur,seg);
  });
  if(!attr)return cur;
  if(attr==='text'||attr==='all')return cur.map(n=>cleanText(nodeText(n))).filter(Boolean);
  if(attr==='ownText')return cur.map(n=>cleanText(ownText(n))).filter(Boolean);
  if(attr==='html'||attr==='content')return cur.map(innerHTML).filter(Boolean);
  return cur.map(n=>n.attrs[attr.toLowerCase()]||'').filter(Boolean);
 }
 function extract(input,rule){
  rule=String(rule??'').trim();if(!rule)return[];
  checkUnsupported(rule);
  const {rule:core,replacements}=splitReplace(rule);
  for(const op of ['||','&&','%%']){
   if(core.includes(op)){
    const parts=splitTop(core,[op]).map(p=>p.text.trim()).filter(Boolean);
    if(parts.length>1){
     const lists=parts.map(p=>extract(input,p));
     if(op==='||'){const first=lists.find(l=>l.length&&String(l[0]??'').trim?.()!=='');return applyReplace(first||[],replacements)}
     if(op==='&&')return applyReplace(lists.flat(),replacements);
     const out=[];const max=Math.max(...lists.map(l=>l.length));
     for(let i=0;i<max;i++)for(const l of lists)if(l[i]!==undefined)out.push(l[i]);
     return applyReplace(out,replacements);
    }
   }
  }
  return applyReplace(extractOne(input,core),replacements);
 }
 const valueText=v=>{
  if(v===undefined||v===null)return '';
  if(isEl(v)||v.tag==='#root')return cleanText(nodeText(v));
  if(typeof v==='object')return cleanText(v.name??v.title??v.text??v.url??'');
  return cleanText(decodeEntities(String(v)));
 };
 const firstText=(input,rule,base)=>{
  if(!rule)return '';
  const vals=extract(input,rule);
  return vals.length?valueText(vals[0]):'';
 };
 const firstUrl=(input,rule,base)=>{
  let v=rule?extract(input,rule)[0]:undefined;
  if(v===undefined&&isEl(input))v=input.attrs.href||input.attrs.src||descendants(input).find(n=>n.attrs.href)?.attrs.href;
  if(isEl(v))v=v.attrs.href||v.attrs.src||'';
  if(v&&typeof v==='object')v=v.url??v.href??'';
  return resolveUrl(valueText(v),base);
 };
 /* ---------- import ---------- */
 function parseImport(text,existing=[]){
  let data;
  try{data=JSON.parse(String(text??'').replace(/^\uFEFF/,''))}
  catch(e){throw Error('书源 JSON 解析失败：'+e.message)}
  const items=Array.isArray(data)?data:[data];
  const sources=existing.map(s=>({...s}));
  const byUrl=new Map(sources.map((s,i)=>[String(s.bookSourceUrl||'').trim(),i]));
  const report={added:0,updated:0,skipped:0,failed:0,messages:[]};
  for(const item of items){
   if(!item||typeof item!=='object'||Array.isArray(item)){report.failed++;report.messages.push('有一项不是书源对象');continue}
   const name=String(item.bookSourceName||'').trim(),url=String(item.bookSourceUrl||'').trim();
   if(!name||!url){report.failed++;report.messages.push('缺少 bookSourceName 或 bookSourceUrl：'+(name||url||'未命名'));continue}
   if(!/^https?:\/\//i.test(url)){report.failed++;report.messages.push(name+' 的 bookSourceUrl 不是 http/https 地址');continue}
   const source={...item,bookSourceName:name,bookSourceUrl:url,
    bookSourceGroup:String(item.bookSourceGroup||'').trim(),
    enabled:item.enabled===undefined?true:!!item.enabled};
   const at=byUrl.get(url);
   if(at===undefined){byUrl.set(url,sources.length);sources.push(source);report.added++}
   else{
    if(item.enabled===undefined)source.enabled=sources[at].enabled!==false;
    sources[at]=source;report.updated++;
   }
  }
  return{sources,report};
 }
 /* ---------- requests ---------- */
 function parseHeaders(raw){
  if(!raw)return{};
  if(typeof raw==='object')return{...raw};
  const text=String(raw).trim();if(!text)return{};
  try{const o=JSON.parse(text);return o&&typeof o==='object'?o:{}}catch(e){}
  const out={};
  for(const line of text.split(/\r?\n/)){const i=line.indexOf(':');if(i>0)out[line.slice(0,i).trim()]=line.slice(i+1).trim()}
  return out;
 }
 function fillTemplate(text,ctx,encodeKey){
  return String(text??'')
   .replace(/\{\{\s*key\s*\}\}/g,encodeKey?encodeURIComponent(ctx.key||''):ctx.key||'')
   .replace(/\{\{\s*page\s*\}\}/g,String(ctx.page||1))
   .replace(/\{\{\s*(baseUrl|bookUrl|tocUrl|chapterUrl|sourceUrl)\s*\}\}/g,(_,k)=>ctx[k]||'')
   .replace(/\{key\}/g,encodeKey?encodeURIComponent(ctx.key||''):ctx.key||'')
   .replace(/\{page\}/g,String(ctx.page||1));
 }
 function parseUrlSpec(spec,source,ctx={}){
  spec=checkUnsupported(String(spec??'').trim());
  if(!spec)throw Error('书源缺少请求地址规则');
  let urlPart=spec,option={};
  for(let i=0;i<spec.length;i++){
   if(spec[i]===','&&spec.slice(i+1).trimStart().startsWith('{')){
    try{option=JSON.parse(spec.slice(i+1).trim());urlPart=spec.slice(0,i);break}catch(e){}
   }
  }
  if(option.webView)throw unsupported('该书源需要 WebView 登录/验证，暂不支持');
  const base=ctx.baseUrl||source?.bookSourceUrl||'';
  const url=resolveUrl(fillTemplate(urlPart,{...ctx,baseUrl:base},true),base);
  const method=String(option.method||(option.body?'POST':'GET')).toUpperCase();
  let body=option.body;
  if(body&&typeof body==='object')body=new URLSearchParams(Object.entries(body).map(([k,v])=>[k,fillTemplate(v,ctx,false)])).toString();
  else if(body)body=fillTemplate(body,ctx,false);
  const headers={...parseHeaders(source?.header),...parseHeaders(option.headers)};
  if(method==='POST'&&body&&!Object.keys(headers).some(k=>k.toLowerCase()==='content-type'))
   headers['Content-Type']='application/x-www-form-urlencoded; charset='+(option.charset||'UTF-8');
  return{url,method,headers,body:body||'',charset:option.charset||''};
 }
 async function request(spec,source,ctx,fetcher){
  const req=typeof spec==='string'?parseUrlSpec(spec,source,ctx):spec;
  const res=await fetcher(req);
  const out=typeof res==='string'?{text:res,url:req.url,status:200}:res;
  if(out.status&&out.status>=400)throw Error('请求失败（HTTP '+out.status+'）：'+req.url);
  return{...out,url:out.url||req.url,text:out.text??''};
 }
 const ruleOf=(source,...names)=>{for(const n of names){const v=n.split('.').reduce((o,k)=>o?.[k],source);if(v)return v}return ''};
 async function searchSource(source,keyword,page,fetcher){
  const spec=ruleOf(source,'searchUrl','ruleSearch.url');
  if(!spec)throw unsupported(source.bookSourceName+' 没有搜索规则');
  const res=await request(spec,source,{key:keyword,page:page||1,baseUrl:source.bookSourceUrl},fetcher);
  const rule=source.ruleSearch||{};
  let list=rule.bookList?extract(res.text,rule.bookList):[];
  if(!list.length){
   const data=tryJSON(res.text);
   if(Array.isArray(data))list=data;
   else if(data&&typeof data==='object')for(const k of ['data','list','books','result','results'])if(Array.isArray(data[k])){list=data[k];break}
  }
  return list.map(item=>({
   title:firstText(item,rule.name,res.url)||valueText(item?.name??item?.title),
   author:firstText(item,rule.author,res.url)||valueText(item?.author),
   bookUrl:firstUrl(item,rule.bookUrl,res.url)||resolveUrl(item?.bookUrl||item?.url||'',res.url),
   coverUrl:firstUrl(item,rule.coverUrl,res.url)||resolveUrl(item?.coverUrl||item?.cover||'',res.url),
   intro:stripTags(firstText(item,rule.intro,res.url)||item?.intro||''),
   kind:firstText(item,rule.kind,res.url),lastChapter:firstText(item,rule.lastChapter,res.url),
   wordCount:firstText(item,rule.wordCount,res.url),
   sourceUrl:source.bookSourceUrl,sourceName:source.bookSourceName
  })).filter(b=>b.title&&b.bookUrl);
 }
 async function bookDetail(source,book,fetcher){
  const rule=source.ruleBookInfo||{};
  let detail={...book,tocUrl:book.bookUrl};
  if(Object.keys(rule).length){
   const res=await request(book.bookUrl,source,{baseUrl:source.bookSourceUrl,bookUrl:book.bookUrl},fetcher);
   let scope=res.text;
   if(rule.init){const init=extract(res.text,rule.init);if(init.length)scope=init[0]}
   detail={
    ...detail,
    title:firstText(scope,rule.name,res.url)||detail.title,
    author:firstText(scope,rule.author,res.url)||detail.author,
    intro:stripTags(firstText(scope,rule.intro,res.url)||detail.intro||''),
    coverUrl:firstUrl(scope,rule.coverUrl,res.url)||detail.coverUrl,
    kind:firstText(scope,rule.kind,res.url)||detail.kind,
    lastChapter:firstText(scope,rule.lastChapter,res.url)||detail.lastChapter,
    wordCount:firstText(scope,rule.wordCount,res.url)||detail.wordCount,
    tocUrl:firstUrl(scope,rule.tocUrl,res.url)||book.bookUrl
   };
  }
  return detail;
 }
 async function fetchToc(source,detail,fetcher){
  const rule=source.ruleToc||{};
  if(!rule.chapterList)throw unsupported(source.bookSourceName+' 没有目录规则');
  let url=detail.tocUrl||detail.bookUrl;
  const seen=new Set(),chapters=[];
  for(let page=0;page<12&&url&&!seen.has(url);page++){
   seen.add(url);
   const res=await request(url,source,{baseUrl:detail.bookUrl,bookUrl:detail.bookUrl,tocUrl:url},fetcher);
   let listRule=String(rule.chapterList),reverse=false;
   if(listRule.startsWith('-')){reverse=true;listRule=listRule.slice(1)}
   let items=extract(res.text,listRule);
   if(reverse)items=items.reverse();
   for(const item of items){
    const title=firstText(item,rule.chapterName,res.url)||valueText(item?.title??item?.name);
    const chapterUrl=firstUrl(item,rule.chapterUrl,res.url)||resolveUrl(item?.url||'',res.url);
    if(title&&chapterUrl&&!chapters.some(c=>c.url===chapterUrl))chapters.push({title,url:chapterUrl,text:''});
   }
   url=rule.nextTocUrl?firstUrl(res.text,rule.nextTocUrl,res.url):'';
   if(url===res.url)break;
  }
  if(!chapters.length)throw Error('未从书源解析到章节目录');
  return chapters;
 }
 async function fetchChapter(source,book,chapter,fetcher){
  const rule=source.ruleContent||{};
  if(!rule.content)throw unsupported(source.bookSourceName+' 没有正文规则');
  let url=chapter.url;const seen=new Set(),parts=[];
  for(let page=0;page<12&&url&&!seen.has(url);page++){
   seen.add(url);
   const res=await request(url,source,{baseUrl:book.bookUrl,bookUrl:book.bookUrl,chapterUrl:url},fetcher);
   const vals=extract(res.text,rule.content);
   let text=vals.map(v=>isEl(v)||v?.tag==='#root'?cleanText(nodeText(v)):stripTags(String(v))).filter(Boolean).join('\n');
   if(rule.replaceRegex){
    const {replacements}=splitReplace('x##'+String(rule.replaceRegex).replace(/^##/,''));
    text=applyReplace([text],replacements)[0];
   }
   if(text)parts.push(text);
   url=rule.nextContentUrl?firstUrl(res.text,rule.nextContentUrl,res.url):'';
   if(url===res.url)break;
  }
  const text=cleanText(parts.join('\n'));
  if(!text)throw Error('未从书源解析到正文');
  return text;
 }
 return{parseImport,parseUrlSpec,extract,firstText,firstUrl,searchSource,bookDetail,fetchToc,fetchChapter,
  parseHTML,stripTags,resolveUrl,unsupported};
})();
if(typeof module!=='undefined'&&module.exports)module.exports=SourceEngine;

/* ---------- Android UI (skipped under Node tests) ---------- */
if(typeof document!=='undefined'&&typeof actions!=='undefined'){
let bookSources=[],sourcesLoading=null,sourceQuery='';
let onlineKeyword='',onlinePage=1,onlineResults=[],onlineNotes=[],onlineBusy=false,detailState=null,downloading=false;
const sourceFetcher=async req=>JSON.parse(await host('fetch',req));
async function loadSources(){
 if(sourcesLoading)return sourcesLoading;
 sourcesLoading=(async()=>{
  try{
   const text=await readLocal('sources.json');
   bookSources=text?JSON.parse(text):[];
   if(!Array.isArray(bookSources))bookSources=[];
  }catch(e){bookSources=[]}
  if(Array.isArray(db.sources)&&db.sources.length&&!bookSources.length){
   bookSources=db.sources;delete db.sources;persist();await persistSources();
  }
  return bookSources;
 })();
 return sourcesLoading;
}
const persistSources=()=>save('sources.json',JSON.stringify(bookSources));
const enabledSources=()=>bookSources.filter(s=>s.enabled!==false);
const sourceReport=r=>'新增 '+r.added+' · 更新 '+r.updated+' · 跳过 '+r.skipped+' · 失败 '+r.failed+(r.messages.length?'\n'+r.messages.slice(0,6).join('\n'):'');
async function importSourceText(text){
 await loadSources();
 const {sources,report}=SourceEngine.parseImport(text,bookSources);
 bookSources=sources;await persistSources();
 popup('sourceReport','导入完成','<p class="intro">'+esc(sourceReport(report))+'</p><div class="actions">'+btn('sourceManager','查看书源','primary')+'</div>');
}
function sourceListHTML(){
 const q=sourceQuery.trim().toLowerCase();
 const rows=bookSources.map((s,i)=>({s,i})).filter(({s})=>!q||(s.bookSourceName+' '+(s.bookSourceGroup||'')+' '+s.bookSourceUrl).toLowerCase().includes(q));
 if(!rows.length)return empty(bookSources.length?'没有匹配的书源':'还没有书源，先导入 Legado / 阅读 JSON 书源');
 return rows.map(({s,i})=>'<div class="sourceRow"><div class="grow"><h3 class="cut">'+esc(s.bookSourceName)+'</h3>'+
  '<div class="sub cut">'+esc(s.bookSourceGroup||'未分组')+' · '+esc(s.bookSourceUrl)+'</div></div>'+
  btn('sourceToggle:'+i,s.enabled===false?'已停用':'已启用','chip '+(s.enabled===false?'':'on'))+
  ico('sourceDelete:'+i,'bin','删除书源')+'</div>').join('');
}
async function showSourceManager(){
 await loadSources();
 const on=enabledSources().length;
 popup('sources','书源管理',
  '<p class="sub">共 '+bookSources.length+' 个书源 · 已启用 '+on+' 个 · 已停用 '+(bookSources.length-on)+' 个。书源保存在本机，不执行其中的 JavaScript。</p>'+
  '<div class="wrap sourceTools">'+btn('onlineSearch','在线搜索','primary')+btn('sourceImport','导入书源','secondary')+
  btn('sourceExport','导出','secondary')+btn('sourceDeleteDisabled','删除停用','secondary')+btn('sourceDeleteAll','删除全部','secondary')+'</div>'+
  '<div class="inputs">'+ic('search')+'<input type="search" id="sourceQuery" placeholder="搜索名称、分组或地址" value="'+esc(sourceQuery)+'"></div>'+
  '<div id="sourceList">'+sourceListHTML()+'</div>');
 const input=$('sourceQuery');
 input.oninput=()=>{sourceQuery=input.value;$('sourceList').innerHTML=sourceListHTML()};
}
actions.sourceManager=showSourceManager;
actions.sourceToggle=async i=>{
 const s=bookSources[+i];if(!s)return;
 s.enabled=s.enabled===false;await persistSources();showSourceManager();
};
actions.sourceDelete=i=>{
 const s=bookSources[+i];if(!s)return;
 popup('sourceDelete','删除书源？','<p class="sub">删除「'+esc(s.bookSourceName)+'」？已加入书架的在线书籍不会被删除，但之后无法更新目录或补抓章节。</p><div class="actions">'+btn('sourceManager','取消','secondary')+btn('sourceDeleteYes:'+i,'删除','primary')+'</div>');
};
actions.sourceDeleteYes=async i=>{bookSources.splice(+i,1);await persistSources();showSourceManager()};
actions.sourceDeleteDisabled=async()=>{
 await loadSources();const n=bookSources.length-enabledSources().length;
 if(!n)return toast('没有已停用的书源');
 popup('sourceDeleteDisabled','删除停用书源？','<p class="sub">将删除 '+n+' 个已停用书源。</p><div class="actions">'+btn('sourceManager','取消','secondary')+btn('sourceDeleteDisabledYes','删除','primary')+'</div>');
};
actions.sourceDeleteDisabledYes=async()=>{bookSources=enabledSources();await persistSources();showSourceManager()};
actions.sourceDeleteAll=async()=>{
 await loadSources();if(!bookSources.length)return toast('还没有书源');
 popup('sourceDeleteAll','删除全部书源？','<p class="sub">将删除全部 '+bookSources.length+' 个书源。已加入书架的在线书籍保留。</p><div class="actions">'+btn('sourceManager','取消','secondary')+btn('sourceDeleteAllYes','全部删除','primary')+'</div>');
};
actions.sourceDeleteAllYes=async()=>{bookSources=[];await persistSources();showSourceManager()};
actions.sourceImport=()=>popup('sourceImport','导入书源',
 '<p class="sub">支持 Legado / 阅读的单个书源对象或书源数组 JSON，按 bookSourceUrl 去重覆盖。</p>'+
 row('sourceImportFile','从 JSON / 文本文件导入','file')+
 '<label class="sourceField">粘贴 JSON<textarea id="sourcePaste" rows="7" placeholder="[{&quot;bookSourceName&quot;:&quot;…&quot;,&quot;bookSourceUrl&quot;:&quot;…&quot;}]"></textarea></label>'+
 btn('sourceImportPaste','导入粘贴内容','primary wide')+
 '<label class="sourceField">从网络地址导入<input type="text" id="sourceUrl" placeholder="https://example.com/sources.json"></label>'+
 btn('sourceImportUrl','下载并导入','secondary wide'));
actions.sourceImportFile=async()=>{
 const f=JSON.parse(await host('pick',{kind:'source'}));
 await importSourceText(f.text);
};
actions.sourceImportPaste=async()=>{
 const text=$('sourcePaste').value.trim();
 if(!text)return toast('请先粘贴书源 JSON');
 await importSourceText(text);
};
actions.sourceImportUrl=async()=>{
 const url=$('sourceUrl').value.trim();
 if(!/^https?:\/\//i.test(url))return toast('请输入 http/https 书源地址');
 toast('正在下载书源…');
 const res=await sourceFetcher({url,method:'GET',headers:{},body:'',charset:''});
 await importSourceText(res.text);
};
actions.sourceExport=async()=>{
 await loadSources();
 popup('sourceExport','导出书源','<p class="sub">长按全选复制。导出保留导入时的完整字段。</p><textarea id="sourceExportText" rows="14" readonly>'+esc(JSON.stringify(bookSources,null,2))+'</textarea><div class="actions">'+btn('sourceCopyExport','复制全部','primary')+btn('sourceManager','返回','secondary')+'</div>');
};
actions.sourceCopyExport=async()=>{
 const el=$('sourceExportText');el.select();
 try{await navigator.clipboard.writeText(el.value);toast('已复制')}catch(e){document.execCommand?.('copy');toast('已选中，可手动复制')}
};
function onlineResultsHTML(){
 const notes=onlineNotes.length?'<p class="sub">'+onlineNotes.map(esc).join('<br>')+'</p>':'';
 if(onlineBusy&&!onlineResults.length)return '<p class="sub">正在搜索已启用书源…</p>'+notes;
 if(!onlineResults.length)return notes+empty(onlineKeyword?'没有搜到结果':'输入书名或作者，跨已启用书源搜索');
 return notes+onlineResults.map((b,i)=>'<div class="resultCard">'+
  btn('onlineDetail:'+i,'<h3>'+esc(b.title)+'</h3><div class="sub">'+esc(b.author||'未知作者')+' · '+esc(b.sourceName)+(b.lastChapter?' · '+esc(b.lastChapter):'')+'</div>'+
  (b.intro?'<p class="clamp sub">'+esc(b.intro)+'</p>':'') ,'wide')+'</div>').join('')+
  btn('onlineMore','加载下一页','secondary wide');
}
async function showOnlineSearch(){
 await loadSources();
 popup('onlineSearch','在线搜索',
  '<p class="sub">已启用 '+enabledSources().length+' 个书源。含 JavaScript 的规则会被跳过并说明。</p>'+
  '<div class="inputs">'+ic('search')+'<input type="search" id="onlineQuery" placeholder="书名或作者" value="'+esc(onlineKeyword)+'">'+btn('onlineGo','搜索')+'</div>'+
  '<div id="onlineResults">'+onlineResultsHTML()+'</div>');
 const input=$('onlineQuery');
 input.onkeydown=e=>{if(e.key==='Enter')actions.onlineGo()};
 if(!enabledSources().length)$('onlineResults').innerHTML=empty('还没有已启用的书源')+btn('sourceImport','导入书源','primary wide');
}
actions.onlineSearch=showOnlineSearch;
async function runOnlineSearch(page){
 if(onlineBusy)return;
 await loadSources();
 const sources=enabledSources();
 if(!sources.length)return showOnlineSearch();
 onlineBusy=true;onlinePage=page;
 if(page===1){onlineResults=[];onlineNotes=[]}
 const box=$('onlineResults');if(box)box.innerHTML=onlineResultsHTML();
 let cursor=0;const notes=[];
 async function worker(){
  while(cursor<sources.length){
   const source=sources[cursor++];
   try{
    const found=await SourceEngine.searchSource(source,onlineKeyword,page,sourceFetcher);
    for(const b of found)if(!onlineResults.some(x=>x.sourceUrl===b.sourceUrl&&x.bookUrl===b.bookUrl))onlineResults.push(b);
   }catch(e){notes.push(source.bookSourceName+'：'+(e.message||e))}
   const el=$('onlineResults');if(el&&dialog==='onlineSearch')el.innerHTML=onlineResultsHTML();
  }
 }
 await Promise.all(Array.from({length:Math.min(5,sources.length)},worker));
 onlineNotes=notes;onlineBusy=false;
 const el=$('onlineResults');if(el&&dialog==='onlineSearch')el.innerHTML=onlineResultsHTML();
}
actions.onlineGo=async()=>{
 onlineKeyword=$('onlineQuery').value.trim();
 if(!onlineKeyword)return toast('请输入书名或作者');
 await runOnlineSearch(1);
};
actions.onlineMore=()=>runOnlineSearch(onlinePage+1);
actions.onlineDetail=async i=>{
 const book=onlineResults[+i];if(!book)return;
 await loadSources();
 const source=bookSources.find(s=>s.bookSourceUrl===book.sourceUrl);
 if(!source)return toast('该书源已被删除');
 popup('onlineDetail','正在打开','<p class="sub">正在读取详情和目录…</p>');
 const detail=await SourceEngine.bookDetail(source,book,sourceFetcher);
 const chapters=await SourceEngine.fetchToc(source,detail,sourceFetcher);
 detailState={source,detail,chapters};
 const saved=db.books.find(b=>b.kind==='online'&&b.sourceUrl===detail.sourceUrl&&b.bookUrl===detail.bookUrl);
 popup('onlineDetail',esc(detail.title),
  '<p class="sub">'+esc(detail.author||'未知作者')+' · '+esc(detail.sourceName)+' · 共 '+chapters.length+' 章'+(detail.lastChapter?'<br>最新：'+esc(detail.lastChapter):'')+'</p>'+
  (detail.intro?'<p class="intro">'+esc(detail.intro)+'</p>':'')+
  '<h3>目录预览</h3><p class="sub">'+chapters.slice(0,8).map(c=>esc(c.title)).join('<br>')+(chapters.length>8?'<br>…':'')+'</p>'+
  '<div class="actions">'+btn('onlineAdd','加入书架','secondary')+btn('onlineRead','开始阅读','primary')+'</div>'+
  btn('onlineDownload','下载全部章节并加入书架','secondary wide')+
  (saved?'<p class="sub">已在书架中，加入会更新目录并保留已下载章节与进度。</p>':''));
};
function hash32(text){
 let h1=0xdeadbeef,h2=0x41c6ce57,h3=0x9e3779b9,h4=0x85ebca6b;
 for(let i=0;i<text.length;i++){
  const c=text.charCodeAt(i);
  h1=Math.imul(h1^c,2654435761);h2=Math.imul(h2^c,1597334677);
  h3=Math.imul(h3^c,2246822507);h4=Math.imul(h4^c,3266489909);
 }
 return[h1,h2,h3,h4].map(h=>(h>>>0).toString(16).padStart(8,'0')).join('');
}
async function addOnlineBook(){
 if(!detailState)throw Error('请先打开书籍详情');
 const {detail,chapters}=detailState;
 const id=hash32(detail.sourceUrl+'\n'+detail.bookUrl);
 let book=db.books.find(b=>b.id===id);
 const oldToc=book?JSON.parse(await readLocal(linkFile(book,'toc.json'))||'[]'):[];
 const merged=chapters.map(c=>{
  const old=oldToc.find(o=>o.url===c.url);
  return old?{...c,text:old.text||'',start:old.start,length:old.length}:c;
 });
 if(!book){
  book={id,title:detail.title,author:detail.author||'未知作者',art:2,kind:'online',
   sourceUrl:detail.sourceUrl,sourceName:detail.sourceName,bookUrl:detail.bookUrl,
   tocUrl:detail.tocUrl,coverUrl:detail.coverUrl||'',intro:detail.intro||''};
  db.books.unshift(book);
 }else{
  Object.assign(book,{title:detail.title,author:detail.author||book.author,tocUrl:detail.tocUrl,
   coverUrl:detail.coverUrl||book.coverUrl,intro:detail.intro||book.intro,sourceName:detail.sourceName});
  db.books=[book,...db.books.filter(b=>b.id!==id)];
 }
 await save(linkFile(book,'toc.json'),JSON.stringify(merged));
 if(detail.coverUrl&&!book.autoPhoto){
  try{book.autoPhoto=await host('fetchImage',{url:detail.coverUrl,headers:{},key:'book'+id+'.jpg'})}catch(e){}
 }
 persist();
 return{book,chapters:merged};
}
actions.onlineAdd=async()=>{const {book}=await addOnlineBook();closeSheet();hero=0;navigate(0);toast('已加入书架：'+book.title)};
actions.onlineRead=async()=>{const {book}=await addOnlineBook();await openBook(book)};
actions.onlineDownload=async()=>{
 const {book,chapters}=await addOnlineBook();
 await downloadOnline(book,chapters);
};
async function downloadOnline(book,chapters){
 if(downloading)return toast('正在下载');
 downloading=true;let done=0,failed=0;
 try{
  popup('onlineDownload','下载章节','<p class="sub" id="downloadStatus">准备下载…</p><div class="actions">'+btn('onlineDownloadStop','停止','secondary')+'</div>');
  for(const chapter of chapters){
   if(!downloading)break;
   if(!chapter.text&&chapter.start==null){
    try{
     const cache=linkFile(book,'c'+done+'.txt');
     chapter.text=await readLocal(cache)||await fetchOnlineChapter(book,chapter);
     await save(cache,chapter.text);
    }catch(e){failed++}
   }
   done++;
   const el=$('downloadStatus');
   if(el)el.textContent='已处理 '+done+' / '+chapters.length+' 章 · 失败 '+failed+' 章';
  }
  await save(linkFile(book,'toc.json'),JSON.stringify(chapters));
  toast(downloading?'下载完成：'+(chapters.length-failed)+' 章，失败 '+failed+' 章':'已停止下载，已保存完成部分');
  closeSheet();hero=0;navigate(0);
 }finally{downloading=false}
}
actions.onlineDownloadStop=()=>{downloading=false};
async function fetchOnlineChapter(book,chapter){
 await loadSources();
 const source=bookSources.find(s=>s.bookSourceUrl===book.sourceUrl);
 if(!source)throw Error('书源已被删除，无法补抓章节');
 return SourceEngine.fetchChapter(source,book,chapter,sourceFetcher);
}
actions.onlineUpdate=async id=>{
 const book=bookBy(id);if(!book)return;
 await loadSources();
 const source=bookSources.find(s=>s.bookSourceUrl===book.sourceUrl);
 if(!source)return toast('书源已被删除');
 toast('正在更新目录…');
 const detail=await SourceEngine.bookDetail(source,book,sourceFetcher);
 const chapters=await SourceEngine.fetchToc(source,detail,sourceFetcher);
 detailState={source,detail:{...detail,sourceUrl:book.sourceUrl,sourceName:source.bookSourceName},chapters};
 const {chapters:merged}=await addOnlineBook();
 toast('目录已更新，共 '+merged.length+' 章');closeSheet();navigate(0);
};
actions.onlineDownloadSaved=async id=>{
 const book=bookBy(id);if(!book)return;
 const chapters=JSON.parse(await readLocal(linkFile(book,'toc.json'))||'[]');
 await downloadOnline(book,chapters);
};
loadSources();
}
