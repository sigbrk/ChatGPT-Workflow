"""Offline regression fixtures for navigation geometry and delayed virtualization.
No live ChatGPT requests; only the UI and local storage adapter are exercised.
"""
import json
from pathlib import Path
from playwright.sync_api import sync_playwright
ROOT=Path(__file__).resolve().parents[1]
MOCK='''(() => {
  const data=window.__store={'cgw:settings':{modelLabels:false,messageTimes:false,branches:false,collapseAnalyzed:false}}, listeners=[];
  window.__fixtureUrl='https://chatgpt.com/c/navigation-chat';
  window.__set=(key,value)=>{const oldValue=data[key];data[key]=value;for(const f of listeners)f({[key]:{oldValue,newValue:value}},'local');};
  window.browser={storage:{local:{async get(k){return Object.fromEntries((Array.isArray(k)?k:[k]).map(key=>[key,data[key]]));}},onChanged:{addListener(f){listeners.push(f);}}},runtime:{onMessage:{addListener(){}},async sendMessage(msg){
    if(msg.type==='diagnostics')return {ok:true,value:{version:'0.4.10',sessionStorage:true}};
    if(msg.type==='bookmark'||msg.type==='workpoint'){
      const k=msg.type==='bookmark'?CGW.bookmarksKey('navigation-chat'):CGW.workpointKey('navigation-chat');
      const next=msg.type==='bookmark'?CGW.updateBookmarks(data[k],msg.mode,msg.record):CGW.updateWorkpoint(data[k],msg.mode,msg.value,msg.expected);
      __set(k,next);return {ok:true,value:next};
    }
    return {ok:true,value:true};
  }}};
})();'''

def setup(browser, html):
    page=browser.new_page(viewport={'width':1200,'height':900});page.set_default_timeout(12000)
    errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
    page.route('**/*',lambda r:r.abort());page.set_content('<!doctype html><html><body>'+html+'</body></html>')
    page.evaluate(MOCK)
    for f in json.loads((ROOT/'manifest.json').read_text())['content_scripts'][0]['js']:
        src=(ROOT/f).read_text()
        page.add_script_tag(content=src.replace('location.href','window.__fixtureUrl') if f=='src/content.js' else src)
    page.add_style_tag(path=str(ROOT/'src/content.css'))
    return page,errors

def wait(page,expr,timeout=12000):page.wait_for_function(expr,timeout=timeout)
def launch(page):page.locator('#cgw-widget .launcher').click()
def panel(page):return page.locator('#cgw-widget .panel')
def finish(page,errors):assert not errors,errors;page.close()

def assert_position(page, selector):
    b=page.locator(selector).bounding_box();v=page.locator('#timeline').bounding_box()
    assert b is not None and v is not None
    assert v['y']-3 <= b['y'] <= v['y']+125,(b,v)

with sync_playwright() as p:
    browser=p.chromium.launch(executable_path='/usr/bin/chromium',args=['--no-sandbox'])
    page,errors=setup(browser,'''<header style="height:64px">Sticky header</header><main><div id="timeline" data-app-action-timeline-scroll role="region" style="height:620px;width:740px;margin:auto;overflow:auto;overflow-anchor:none">
      <article hidden data-turn="assistant" data-turn-id="old"><div data-message-author-role="assistant" data-message-id="target"><div class="markdown"><p>Hidden stale copy</p></div></div></article>
      <article data-turn="user" data-turn-id="before"><div data-message-author-role="user" data-message-id="before" style="height:950px"><p>Before</p></div></article>
      <article id="right-turn" data-turn="assistant" data-turn-id="right"><div id="prelude" style="height:1100px" data-message-author-role="tool"><div class="markdown">Pre-answer tool output</div></div><div data-message-author-role="assistant" data-message-id="target"><div id="real-answer" class="markdown"><h2>Desired answer</h2><p>Exactly here.</p><div style="height:850px"></div></div></div></article>
      <article data-turn="user" data-turn-id="after"><div data-message-author-role="user" data-message-id="after" style="height:1400px"><p>After</p></div></article></div></main>''')
    wait(page,'document.querySelector("#right-turn [data-cgw-bookmark]:not(:disabled)")')
    # Old-format records remain valid. Hide a stale duplicate copy and simulate
    # an asynchronous native scroll restoration plus a height recalculation.
    page.evaluate('''()=>{const s=document.querySelector('#timeline');s.scrollTop=s.scrollHeight;
      __set('cgw:bookmarks:navigation-chat',[{key:'assistant:target',label:'Saved answer',fraction:.3,anchor:{attr:'data-turn-id',value:'right'}}]);
      let fired=false;s.addEventListener('scroll',()=>{const b=document.querySelector('#real-answer').getBoundingClientRect();const v=s.getBoundingClientRect();
        if(!fired&&b.top>=v.top&&b.top<v.bottom){fired=true;setTimeout(()=>{document.querySelector('#prelude').style.height='1550px';s.scrollTop=s.scrollHeight;window.__lateReset=true;},180);}}); }''')
    launch(page);panel(page).get_by_role('button',name='Saved answer',exact=True).click()
    wait(page,'window.__lateReset && document.querySelector("#right-turn").closest("[data-cgw-jump-highlight]")')
    assert panel(page).is_hidden();assert_position(page,'#real-answer')
    assert page.evaluate('window.scrollY')==0
    page.wait_for_timeout(300);assert_position(page,'#real-answer')
    print('PASS: old bookmark record, hidden duplicate rejected, actual response not preamble, nested scroller and delayed native scroll/height reset corrected')
    finish(page,errors)

    page,errors=setup(browser,'''<main><div id="timeline" data-app-action-timeline-scroll role="region" style="height:620px;width:740px;margin:auto;overflow:auto;overflow-anchor:none">
      <article data-turn="user" data-turn-id="u"><div data-message-author-role="user" data-message-id="u" style="height:400px"><p>Prompt</p></div></article>
      <article data-turn="assistant" data-turn-id="a"><div data-message-author-role="assistant" data-message-id="a"><div id="markdown" class="markdown"><h2>Parent</h2><div style="height:1100px">Long first section</div><h3 id="target-heading">Exact nested task</h3><p>Target body</p><div style="height:800px"></div><h2>Other task</h2><p>Unrelated</p></div></div></article>
      <article data-turn="user" data-turn-id="end"><div data-message-author-role="user" data-message-id="end" style="height:1200px"><p>Later</p></div></article></div></main>''')
    wait(page,'document.querySelector("#target-heading [data-cgw-section-resume]:not(:disabled)")')
    page.locator('#target-heading [data-cgw-section-resume]').click()
    wait(page,'__store["cgw:workpoint:navigation-chat"]?.resume?.section')
    page.evaluate('''()=>{const s=document.querySelector('#timeline');s.scrollTop=s.scrollHeight;
      let fired=false;s.addEventListener('scroll',()=>{const h=document.querySelector('#target-heading');const b=h.getBoundingClientRect();const v=s.getBoundingClientRect();
        if(!fired&&b.top>=v.top&&b.top<v.bottom){fired=true;setTimeout(()=>{const newHeading=h.cloneNode(true);newHeading.querySelectorAll('[data-cgw-ui]').forEach(n=>n.remove());h.replaceWith(newHeading);s.scrollTop=s.scrollHeight;window.__remounted=true;},180);}}); }''')
    launch(page);panel(page).locator('.resume-link').click()
    wait(page,'window.__remounted && document.querySelector("#target-heading[data-cgw-jump-highlight]")')
    assert panel(page).is_hidden();assert_position(page,'#target-heading')
    assert page.evaluate('__store["cgw:workpoint:navigation-chat"].resume.label')=='Exact nested task'
    print('PASS: exact deep-heading resume re-resolves replaced node after native scroll reset, keeps persisted flag')
    finish(page,errors)

    page,errors=setup(browser,'''<main><div id="timeline" data-app-action-timeline-scroll role="region" style="height:600px;width:720px;margin:auto;overflow:auto;overflow-anchor:none"></div></main>''')
    page.evaluate('''()=>{const sc=document.querySelector('#timeline');
      const make=i=>{const n=document.createElement('article');n.dataset.turn='assistant';n.dataset.turnId='t'+i;n.innerHTML=`<div data-message-author-role="assistant" data-message-id="m${i}" style="height:300px"><p>Message ${i}</p></div>`;return n;};
      for(let i=30;i<85;i++)sc.append(make(i));sc.scrollTop=sc.scrollHeight;let pending=false;
      sc.addEventListener('scroll',()=>{if(sc.scrollTop<2&&!pending){pending=true;setTimeout(()=>{const frag=document.createDocumentFragment();for(let i=0;i<30;i++)frag.append(make(i));sc.prepend(frag);sc.scrollTop=9000;window.__prepended=true;},650);}});
      __set('cgw:bookmarks:navigation-chat',[{key:'assistant:m2',label:'Older saved message',fraction:.95,anchor:null}]); }''')
    wait(page,'document.querySelectorAll("[data-cgw-bookmark]").length===55')
    launch(page);panel(page).get_by_role('button',name='Older saved message',exact=True).click()
    wait(page,'window.__prepended && document.querySelector("[data-turn-id=t2]").closest("[data-cgw-jump-highlight]")')
    assert_position(page,'[data-message-id=m2]');assert panel(page).is_hidden()
    print('PASS: stale relative-position hint; delayed lazy-prepend at history boundary finds exact older message')
    finish(page,errors)

    page,errors=setup(browser,'''<main><div id="timeline" data-app-action-timeline-scroll role="region" style="height:600px;width:720px;margin:auto;overflow:auto;overflow-anchor:none"></div></main>''')
    page.evaluate('''()=>{const sc=document.querySelector('#timeline');for(let i=0;i<12;i++){const n=document.createElement('article');n.dataset.turn='assistant';n.dataset.turnId='t'+i;n.innerHTML=`<div data-message-author-role="assistant" data-message-id="m${i}" style="height:300px"><p>Message ${i}</p></div>`;sc.append(n);}
      __set('cgw:bookmarks:navigation-chat',[{key:'assistant:missing',label:'Missing target',fraction:.8,anchor:null}]);}''')
    wait(page,'document.querySelectorAll("[data-cgw-bookmark]").length===12')
    page.evaluate('document.querySelector("#timeline").scrollTop=850');page.wait_for_timeout(250)
    original=page.evaluate('document.querySelector("#timeline").scrollTop')
    launch(page);panel(page).get_by_role('button',name='Missing target',exact=True).click()
    panel(page).get_by_text('Message not found in the available history.',exact=False).wait_for(timeout=14000)
    wait(page,'document.querySelector("#cgw-widget").shadowRoot.querySelector(".seek").hidden',timeout=14000)
    assert abs(page.evaluate('document.querySelector("#timeline").scrollTop')-original)<5
    assert page.locator('[data-cgw-jump-highlight]').count()==0 and panel(page).is_visible()
    assert page.evaluate('__store["cgw:bookmarks:navigation-chat"].length')==1
    # Diagnostics expose counts/status, not identity, excerpt, or credentials.
    panel(page).get_by_text('More',exact=True).click();panel(page).get_by_text('Diagnostics',exact=True).click()
    panel(page).get_by_role('button',name='Copy navigation report',exact=True).click()
    report=json.loads(panel(page).get_by_role('textbox',name='Layout report (no conversation contents)').input_value())
    assert report['status']=='message-not-found' and report['readingPositionRestored'] is True and report['probes']>0,report
    assert 'assistant:missing' not in json.dumps(report) and 'Missing target' not in json.dumps(report)
    print('PASS: absent target never highlights an approximation, restores original scroll and preserves mark, anonymous navigation report')
    finish(page,errors)
    browser.close()
