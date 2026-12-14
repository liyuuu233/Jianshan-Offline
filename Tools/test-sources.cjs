// Focused tests for Android book-source import and the safe Legado rule subset.
const assert=require('node:assert/strict');
const engine=require('../Android/assets/sources.js');

// Import: single object, array, dedupe/overwrite by bookSourceUrl, validation.
let imported=engine.parseImport(JSON.stringify({
  bookSourceName:'示例源',bookSourceUrl:'https://example.com',bookSourceGroup:'测试',
  searchUrl:'/search?q={{key}}',customField:{keep:true}
}),[]);
assert.equal(imported.report.added,1);
assert.equal(imported.sources[0].customField.keep,true);
imported=engine.parseImport(JSON.stringify([
  {bookSourceName:'示例源新版',bookSourceUrl:'https://example.com',enabled:false},
  {bookSourceName:'第二源',bookSourceUrl:'http://two.example.com'},
  {bookSourceName:'缺地址'},
  {bookSourceUrl:'https://noname.example.com'},
  'bad'
]),imported.sources);
assert.deepEqual(
  [imported.report.added,imported.report.updated,imported.report.failed],
  [1,1,3]);
assert.equal(imported.sources.length,2);
assert.equal(imported.sources[0].bookSourceName,'示例源新版');
assert.equal(imported.sources[0].enabled,false);
assert.throws(()=>engine.parseImport('{bad json',[]),/解析失败/);

// URL specs: templates, relative URLs, POST option JSON, headers, charset.
const source={
  bookSourceName:'HTML源',bookSourceUrl:'https://example.com/base/',
  header:JSON.stringify({'User-Agent':'TestAgent','X-Base':'1'}),
  searchUrl:'/search/{{key}}/{{page}}, {"method":"POST","body":"q={{key}}&page={{page}}","charset":"GBK","headers":{"X-Test":"yes"}}',
  ruleSearch:{
    bookList:'class.book@tag.li',
    name:'tag.a@text',author:'class.author@text',bookUrl:'tag.a@href',
    coverUrl:'tag.img@src',intro:'class.intro@text',lastChapter:'class.last@text'
  },
  ruleBookInfo:{name:'tag.h1@text',author:'class.writer@text',intro:'id.intro@text',tocUrl:'class.toc@tag.a@href'},
  ruleToc:{chapterList:'id.chapters@tag.a',chapterName:'text',chapterUrl:'href',nextTocUrl:'class.next@href'},
  ruleContent:{content:'id.content@html##广告.*$##',nextContentUrl:'class.next@href'}
};
const spec=engine.parseUrlSpec(source.searchUrl,source,{key:'三 体',page:2});
assert.equal(spec.url,'https://example.com/search/%E4%B8%89%20%E4%BD%93/2');
assert.equal(spec.method,'POST');
assert.equal(spec.body,'q=三 体&page=2');
assert.equal(spec.charset,'GBK');
assert.equal(spec.headers['X-Test'],'yes');
assert.equal(spec.headers['User-Agent'],'TestAgent');

// HTML search -> detail -> toc pagination -> content pagination.
const pages=new Map([
  ['https://example.com/search/%E4%B8%89%20%E4%BD%93/1',
   '<ul class="book"><li><a href="/book/1">三体</a><span class="author">刘慈欣</span><img src="/c.jpg"><p class="intro">地球往事</p><span class="last">尾声</span></li></ul>'],
  ['https://example.com/book/1',
   '<h1>三体</h1><div class="writer">刘慈欣</div><div id="intro">简介正文</div><div class="toc"><a href="/book/1/toc">目录</a></div>'],
  ['https://example.com/book/1/toc',
   '<div id="chapters"><a href="/c/1">第一章</a><a href="/c/2">第二章</a></div><a class="next" href="/book/1/toc2">下一页</a>'],
  ['https://example.com/book/1/toc2',
   '<div id="chapters"><a href="/c/3">第三章</a></div>'],
  ['https://example.com/c/1',
   '<div id="content"><p>第一段。</p><p>广告不要。</p></div><a class="next" href="/c/1-2">下一页</a>'],
  ['https://example.com/c/1-2','<div id="content"><p>第二段。</p></div>']
]);
const fetcher=async req=>{
  assert(pages.has(req.url),'unexpected fetch '+req.url);
  return {status:200,url:req.url,contentType:'text/html',text:pages.get(req.url)};
};
(async()=>{
  const found=await engine.searchSource(source,'三 体',1,fetcher);
  assert.equal(found.length,1);
  assert.equal(found[0].title,'三体');
  assert.equal(found[0].author,'刘慈欣');
  assert.equal(found[0].bookUrl,'https://example.com/book/1');
  assert.equal(found[0].coverUrl,'https://example.com/c.jpg');
  const detail=await engine.bookDetail(source,found[0],fetcher);
  assert.equal(detail.tocUrl,'https://example.com/book/1/toc');
  const toc=await engine.fetchToc(source,detail,fetcher);
  assert.deepEqual(toc.map(c=>c.title),['第一章','第二章','第三章']);
  const text=await engine.fetchChapter(source,detail,toc[0],fetcher);
  assert(text.includes('第一段'));
  assert(text.includes('第二段'));
  assert(!text.includes('广告'));

  // JSONPath source.
  const jsonSource={
    bookSourceName:'JSON源',bookSourceUrl:'https://api.example.com',
    searchUrl:'/search?key={{key}}',
    ruleSearch:{bookList:'$.data.books[*]',name:'$.name',author:'$.author',bookUrl:'$.url'},
    ruleToc:{chapterList:'$.chapters[*]',chapterName:'$.title',chapterUrl:'$.url'},
    ruleContent:{content:'$.content'}
  };
  const jsonFetch=async req=>({status:200,url:req.url,text:JSON.stringify(
    req.url.includes('/search')
      ?{data:{books:[{name:'JSON书',author:'作者',url:'/b/1'}]}}
      :req.url.endsWith('/b/1')
        ?{chapters:[{title:'一',url:'/c/1'}]}
        :{content:'JSON正文'})});
  const jsonFound=await engine.searchSource(jsonSource,'JSON书',1,jsonFetch);
  assert.equal(jsonFound[0].bookUrl,'https://api.example.com/b/1');
  const jsonToc=await engine.fetchToc(jsonSource,{...jsonFound[0],tocUrl:jsonFound[0].bookUrl},jsonFetch);
  assert.equal(await engine.fetchChapter(jsonSource,jsonFound[0],jsonToc[0],jsonFetch),'JSON正文');

  // CSS and XPath basics, alternatives, regex replace.
  const html='<div class="wrap"><p class="x">甲</p><p class="x">乙</p><a href="/a">链接</a></div>';
  assert.deepEqual(engine.extract(html,'div.wrap > p.x@text'),['甲','乙']);
  assert.deepEqual(engine.extract(html,'//div[@class="wrap"]/a/@href'),['/a']);
  assert.deepEqual(engine.extract(html,'class.missing@text||class.x@text'),['甲','乙']);
  assert.deepEqual(engine.extract(html,'class.x.1@text##乙##丙'),['丙']);
  assert.deepEqual(engine.extract({a:{b:[{c:'值'}]}},'$.a.b[0].c'),['值']);
  assert.deepEqual(engine.extract({items:[{name:'甲',ok:1},{name:'乙',ok:0}]},'$.items[?(@.ok==1)].name'),['甲']);

  // JavaScript rules are reported, never executed.
  assert.throws(()=>engine.extract(html,'<js>java.getString("x")</js>'),/JavaScript/);
  assert.throws(()=>engine.parseUrlSpec('/s, {"webView":true}',source,{}),/WebView/);
  await assert.rejects(
    engine.searchSource({bookSourceName:'JS源',bookSourceUrl:'https://js.example.com',searchUrl:'<js>1</js>'},'x',1,fetcher),
    /JavaScript/);

  console.log('PASS book-source import, HTML/JSON search, detail, toc, content, CSS/XPath/JSONPath and JS refusal');
})().catch(e=>{console.error(e);process.exit(1)});
