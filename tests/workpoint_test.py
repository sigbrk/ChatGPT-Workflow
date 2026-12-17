"""Offline browser tests for per-chat resume points, notes and light dismissal."""
import json
from pathlib import Path
from playwright.sync_api import sync_playwright
ROOT = Path(__file__).resolve().parents[1]
MOCK = '''(() => {
 const data=window.__store={'cgw:settings':{modelLabels:false,messageTimes:false}}, listeners=[];
 window.__fixtureUrl='https://chatgpt.com/c/workpoint-chat'; window.__calls=[];
 window.__set=(key,value)=>{const oldValue=data[key];data[key]=value;for(const f of listeners)f({[key]:{oldValue,newValue:value}},'local');};
 window.browser={storage:{local:{async get(k){return Object.fromEntries((Array.isArray(k)?k:[k]).map(key=>[key,data[key]]));}},onChanged:{addListener(f){listeners.push(f);}}},runtime:{onMessage:{addListener(){}},async sendMessage(msg){
   window.__calls.push(msg);
   if(msg.type==='diagnostics')return {ok:true,value:{version:'0.4.8',sessionStorage:true}};
   if(msg.type==='resolve'||msg.type==='complete-section') {
     const id=new URL(msg.url).pathname.split('/').pop(), key=msg.type==='resolve'?CGW.resolvedKey(id):CGW.completedKey(id), wp=CGW.workpointKey(id);
     const next=CGW.updateResolved(data[key],msg.mode,msg.keys);window.__set(key,next);
     if(msg.mode==='add')window.__set(wp,CGW.clearCompletedResume(data[wp],data[CGW.resolvedKey(id)]||[],data[CGW.completedKey(id)]||[]));
     return {ok:true,value:next};
   }
   if(msg.type==='workpoint') {try {const key=CGW.workpointKey(new URL(msg.url).pathname.split('/').pop());const next=CGW.updateWorkpoint(data[key],msg.mode,msg.value,msg.expected);window.__set(key,next);return {ok:true,value:next};}catch(e){return {ok:false,error:e.message};}}
   return {ok:true,value:true};
 }}};
})();'''

def setup(page):
    page.evaluate(MOCK)
    for f in json.loads((ROOT/'manifest.json').read_text())['content_scripts'][0]['js']:
        source=(ROOT/f).read_text()
        if f=='src/content.js':source=source.replace('location.href','window.__fixtureUrl')
        page.add_script_tag(content=source)
    page.add_style_tag(path=str(ROOT/'src/content.css'))

def wait(page,expr,timeout=8000):page.wait_for_function(expr,timeout=timeout)
def launcher(page):return page.locator('#cgw-widget .launcher')
def panel(page):return page.locator('#cgw-widget .panel')

with sync_playwright() as p:
    browser=p.chromium.launch(executable_path='/usr/bin/chromium',args=['--no-sandbox'])
    page=browser.new_page(viewport={'width':1200,'height':900}); errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
    page.set_content('''<!doctype html><body><button id="outside" onclick="window.__outside=(window.__outside||0)+1">Native page action</button><form id="composer" onsubmit="window.__submitted=true;return false"><textarea></textarea><button type="submit">Send</button></form><main><div data-app-action-timeline-scroll role="region" style="height:690px;overflow:auto;margin:auto;width:730px;overflow-anchor:none">
    <article data-turn="user" data-turn-id="u"><div data-message-author-role="user" data-message-id="a">Prompt</div></article>
    <article data-turn="assistant" data-turn-id="a"><details id="paused" open><summary>Analysis paused</summary><pre>code execution</pre></details><details id="pending" open><summary><span>Analyzing</span></summary><pre>pending</pre></details><button id="formguard" form="composer" aria-expanded="true">Analysis paused</button><div data-message-author-role="assistant" data-message-id="b"><div class="markdown"><p>First answer</p><details id="answer-details" open><summary>Analysis paused</summary><pre>Example</pre></details></div></div></article>
    <article data-turn="assistant" data-turn-id="c" style="min-height:700px"><div data-message-author-role="assistant" data-message-id="c"><p>Next step</p></div></article>
    </div></main></body>''')
    setup(page)
    wait(page,'document.querySelectorAll("[data-cgw-resume]:not(:disabled)").length===3 && !document.querySelector("#paused").open')
    assert page.locator('#answer-details').evaluate('n=>n.open')
    assert page.locator('#formguard').get_attribute('aria-expanded')=='true'
    assert not page.evaluate('!!window.__submitted')
    launcher(page).click()
    # Synthetic execution toggles must not dismiss the popup.
    page.evaluate('document.querySelector("#pending span").firstChild.nodeValue="Analysis paused"')
    wait(page,'!document.querySelector("#pending").open')
    assert panel(page).is_visible()
    page.locator('#paused summary').click(); assert panel(page).is_hidden()
    page.wait_for_timeout(200);assert page.locator('#paused').evaluate('n=>n.open')
    print('PASS: Analysis paused collapses once, handles text-only transitions, respects manual reopen, ignores answer and form controls, does not dismiss popup on synthetic click')
    page.locator('[data-turn-id="a"] [data-cgw-resume]').click()
    wait(page,'window.__store["cgw:workpoint:workpoint-chat"]?.resume?.key==="assistant:b"')
    assert page.locator('[data-cgw-resume][aria-pressed=true]').count()==1
    page.locator('[data-turn-id="c"] [data-cgw-resume]').click()
    wait(page,'window.__store["cgw:workpoint:workpoint-chat"]?.resume?.key==="assistant:c"')
    assert page.locator('[data-cgw-resume][aria-pressed=true]').count()==1
    launcher(page).click(); assert panel(page).is_visible()
    assert panel(page).locator('.resume-link').inner_text()=='Next step'
    panel(page).get_by_role('button',name='Add next action',exact=True).click()
    note=panel(page).get_by_role('textbox',name='Next action note')
    note.fill('Check the QC report');note.press('End');note.press('Enter');note.type('Then run the next step')
    assert panel(page).is_visible()
    assert not page.evaluate('!!window.__submitted')
    assert page.evaluate('window.__store["cgw:workpoint:workpoint-chat"].note')==''
    page.locator('#outside').click()
    assert panel(page).is_hidden() and page.evaluate('window.__outside')==1
    launcher(page).click(); assert note.input_value()=='Check the QC report\nThen run the next step'
    panel(page).get_by_role('button',name='Save',exact=True).click()
    wait(page,'window.__store["cgw:workpoint:workpoint-chat"].note.includes("Then run")')
    assert panel(page).locator('.note-view').is_visible()
    assert page.evaluate('window.__store["cgw:workpoint:workpoint-chat"].resume.key')=='assistant:c'
    print('PASS: one resume mark per chat, note editing remains local, outside click closes without consuming native click, unsaved draft survives popup dismissal, explicit save preserves resume')
    panel(page).get_by_role('button',name='Edit',exact=True).click();note.fill('Stale local draft')
    page.evaluate('''()=>{const k='cgw:workpoint:workpoint-chat';window.__set(k,{...window.__store[k],note:'Note from another tab'});}''')
    panel(page).get_by_role('button',name='Save',exact=True).click()
    panel(page).get_by_text('Next action changed in another tab.',exact=False).wait_for()
    assert note.input_value()=='Stale local draft'
    assert page.evaluate('window.__store["cgw:workpoint:workpoint-chat"].note')=='Note from another tab'
    panel(page).locator('.note-editor').get_by_role('button',name='Cancel',exact=True).click()
    assert panel(page).locator('.note-view').inner_text()=='Note from another tab'
    page.evaluate('window.__fixtureUrl="https://chatgpt.com/c/other"')
    wait(page,'document.querySelector("#cgw-widget").shadowRoot.querySelector(".note-view").textContent==="Add next action" && !document.querySelector("[data-cgw-resume][aria-pressed=true]")')
    page.evaluate('window.__fixtureUrl="https://chatgpt.com/c/workpoint-chat"')
    wait(page,'document.querySelector("#cgw-widget").shadowRoot.querySelector(".note-view").textContent==="Note from another tab" && !!document.querySelector("[data-cgw-resume][aria-pressed=true]")')
    page.evaluate('window.__set("cgw:resolved:workpoint-chat",["assistant:c"])')
    wait(page,'!!document.querySelector("[data-cgw-collapsed=head]")')
    panel(page).locator('.resume-link').click()
    wait(page,'!!document.querySelector("[data-cgw-jump-highlight]")')
    assert panel(page).is_hidden()
    assert page.evaluate('window.__store["cgw:resolved:workpoint-chat"][0]')=='assistant:c'
    launcher(page).click();panel(page).get_by_role('button',name='Clear saved resume point').click()
    wait(page,'!window.__store["cgw:workpoint:workpoint-chat"].resume')
    assert page.evaluate('window.__store["cgw:workpoint:workpoint-chat"].note')=='Note from another tab'
    assert not errors,errors
    print('PASS: stale note conflict preserves newer note and draft, route isolation/restoration, jump reveals resolved target without changing mark, clear resume leaves note intact')
    # Virtualized timeline: navigate to unmounted target even with bookmarks disabled.
    v=browser.new_page(viewport={'width':1200,'height':800});v.set_content('''<!doctype html><body><main><div id="scroller" data-app-action-timeline-scroll role="region" style="height:600px;width:730px;margin:auto;overflow:auto;overflow-anchor:none"></div></main></body>''')
    v.evaluate('''()=>{const sc=document.querySelector('#scroller');window.__scroll=sc;
      for(let i=0;i<70;i++){const n=document.createElement('div');n.dataset.slot=i;n.style.height='320px';n.style.overflow='hidden';sc.append(n);}
      window.__render=()=>{const first=Math.floor(sc.scrollTop/320);for(const n of sc.children){const i=+n.dataset.slot;const show=Math.abs(i-first)<=4;
        if(show&&!n.firstElementChild){n.removeAttribute('data-virtualized-spacer');n.innerHTML=`<article data-turn-key="turn-${i}"><div data-message-author-role="${i%2?'assistant':'user'}" data-message-id="id-${i}"><div class="markdown"><h2>Heading ${i}</h2><p>Message ${i}</p></div></div></article>`;}
        else if(!show&&n.firstElementChild){n.replaceChildren();n.setAttribute('data-virtualized-spacer','');}
      }};sc.addEventListener('scroll',window.__render);window.__render();}''')
    setup(v)
    v.evaluate('window.__set("cgw:settings",{bookmarks:false,messages:false,sections:false,branches:false,modelLabels:false,messageTimes:false,workpoints:true});window.__scroll.scrollTop=16*320;window.__render()')
    wait(v,'!!document.querySelector(`[data-slot="16"] [data-cgw-resume]:not(:disabled)`)')
    v.locator('[data-slot="16"] [data-cgw-resume]').click()
    wait(v,'window.__store["cgw:workpoint:workpoint-chat"]?.resume?.key==="user:id-16"')
    v.evaluate('window.__scroll.scrollTop=64*320;window.__render()')
    wait(v,'!document.querySelector("[data-turn-key=turn-16]")')
    launcher(v).click();panel(v).locator('.resume-link').click()
    wait(v,'!!document.querySelector("[data-cgw-jump-highlight]")',timeout=12000)
    assert v.locator('[data-turn-key=turn-16]').bounding_box()['y']<220
    assert panel(v).is_hidden()
    print('PASS: unloaded resume target remounts and jumps by exact identity with bookmarks and resolution disabled')
    # Section flags work even if section completion is turned off.
    v.evaluate('window.__scroll.scrollTop=17*320;window.__render()')
    wait(v,'!!document.querySelector(`[data-slot="17"] [data-cgw-section-resume]:not(:disabled)`)')
    v.locator('[data-slot="17"] [data-cgw-section-resume]').click()
    wait(v,'window.__store["cgw:workpoint:workpoint-chat"]?.resume?.section && window.__store["cgw:workpoint:workpoint-chat"].resume.key==="assistant:id-17"')
    v.evaluate('window.__scroll.scrollTop=64*320;window.__render()')
    wait(v,'!document.querySelector("[data-turn-key=turn-17]")')
    launcher(v).click();panel(v).locator('.resume-link').click()
    wait(v,'!!document.querySelector("[data-turn-key=turn-17] h2[data-cgw-jump-highlight]")',timeout=12000)
    assert panel(v).is_hidden()
    print('PASS: unloaded heading resumes to exact header even with section completion and bookmarks disabled')
    # Real controls exercise flag replacement, exact heading highlight, and clearing on completion.
    h=browser.new_page(viewport={'width':1200,'height':900});h.set_content('''<!doctype html><body><main><article data-turn="user" data-turn-id="u"><div data-message-author-role="user" data-message-id="u"><p>Prompt</p></div></article><article id="answer" data-turn="assistant" data-turn-id="a"><div data-message-author-role="assistant" data-message-id="a"><div class="markdown"><h2 id="parent">Main task</h2><p>Intro</p><h3 id="child">Nested task</h3><p>Body</p><h2 id="other">Other task</h2><p>Other body</p><h2 id="empty">Final heading</h2></div></div></article></main></body>''')
    setup(h)
    wait(h,'document.querySelectorAll("[data-cgw-section-resume]:not(:disabled)").length===4')
    h.evaluate('window.__set("cgw:workpoint:workpoint-chat",{resume:null,note:"Keep my note"})')
    h.locator('#child [data-cgw-section-resume]').click()
    wait(h,'window.__store["cgw:workpoint:workpoint-chat"]?.resume?.label==="Nested task"')
    assert h.locator('[data-cgw-resume][aria-pressed=true]').count()==1
    launcher(h).click();assert panel(h).locator('.resume-link').inner_text()=='Nested task';panel(h).locator('.resume-link').click()
    wait(h,'!!document.querySelector("#child[data-cgw-jump-highlight]")')
    h.locator('#other').get_by_role('button',name='Complete',exact=True).click()
    assert h.evaluate('window.__store["cgw:workpoint:workpoint-chat"].resume.label')=='Nested task'
    h.locator('#parent').get_by_role('button',name='Complete',exact=True).click()
    wait(h,'!window.__store["cgw:workpoint:workpoint-chat"].resume && document.querySelector("#parent").hasAttribute("data-cgw-section-done")')
    assert h.evaluate('window.__store["cgw:workpoint:workpoint-chat"].note')=='Keep my note'
    h.locator('#parent').get_by_role('button',name='Reopen',exact=True).click()
    h.locator('#child [data-cgw-section-resume]').click()
    wait(h,'!!window.__store["cgw:workpoint:workpoint-chat"].resume')
    h.locator('#child').get_by_role('button',name='Complete',exact=True).click()
    wait(h,'!window.__store["cgw:workpoint:workpoint-chat"].resume')
    h.locator('#empty [data-cgw-section-resume]').click()
    wait(h,'window.__store["cgw:workpoint:workpoint-chat"].resume?.label==="Final heading"')
    assert h.locator('#empty').get_by_role('button',name='Complete',exact=True).count()==0
    h.locator('#answer [data-cgw-bar]').get_by_role('button',name='Resolve',exact=True).click()
    wait(h,'!window.__store["cgw:workpoint:workpoint-chat"].resume')
    assert h.evaluate('window.__store["cgw:workpoint:workpoint-chat"].note')=='Keep my note'
    assert h.locator('[data-cgw-resume][aria-pressed=true]').count()==0
    print('PASS: heading flag and highlight, independent sibling, automatic parent/exact-section/paired-message clearing, empty heading flag, preserved note')
    browser.close()
