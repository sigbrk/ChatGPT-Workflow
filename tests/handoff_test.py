"""Offline native navigation, branch replay and prompt removal fixtures.
No ChatGPT requests are made; the runtime background is mocked.
"""
from pathlib import Path
from playwright.sync_api import sync_playwright
ROOT = Path(__file__).resolve().parents[1]
SCRIPTS = ('diagnostics.js','core.js','dom.js','bookmark-nav.js','model-labels.js','analysis-collapse.js','handoff.js','content.js')
MOCK = '''(() => {
  window.__log=[]; window.__native=[]; window.__store={'cgw:settings':window.__settings||{}};
  const listeners=[]; const incoming=[];
  window.__set=(key,value)=>{const oldValue=__store[key];__store[key]=value;for(const f of listeners)f({[key]:{oldValue,newValue:value}},'local');};
  window.browser={storage:{local:{async get(k){return Object.fromEntries((Array.isArray(k)?k:[k]).map(key=>[key,__store[key]]));}},onChanged:{addListener(f){listeners.push(f);}}},runtime:{onMessage:{addListener(f){incoming.push(f);}},async sendMessage(msg){
    __log.push(msg);
    if(msg.type==='diagnostics')return {ok:true,value:{version:'0.4.9',sessionStorage:true}};
    if(msg.type==='take-handoff'){const value=window.__job;window.__job=null;return {ok:true,value};}
    if(msg.type==='branch-new-tab')return {ok:true,value:{tabId:9}};
    return {ok:true,value:true};
  }}};
  document.addEventListener('click',e=>{const node=e.target.closest('a,button');if(node?.id){__native.push(node.id);if(node.closest('a'))e.preventDefault();}});
})();'''
BODY = '''<nav><button id="new">New chat</button><a id="codex" href="/codex">Codex</a><a id="project" href="/g/g-my-project/project?x=1">Project</a><button id="library" data-href="/library">Library</button><a id="future" href="/new-feature/subpage">Feature</a><button id="codexButton">Codex</button><a id="unsafe" href="/backend-api/conversation/1">Backend</a><a id="nested" href="/c/other">Other <button id="delete">Delete</button></a><button id="projectsToggle" aria-expanded="false">Projects</button></nav>
<main><article data-turn="assistant" data-turn-id="t1"><div data-message-author-role="assistant" data-message-id="m1"><div class="markdown"><p id="sel">Some useful selected text.</p></div></div><button id="more1" data-testid="more-actions-button" aria-label="More actions" aria-controls="menu1">More</button></article>
<article data-turn="assistant" data-turn-id="t2"><div data-message-author-role="assistant" data-message-id="m2"><p>Unrelated answer.</p></div><button id="more2" aria-label="More actions" aria-controls="menu2">More</button></article></main>
<div id="menu1" role="menu" aria-labelledby="more1" hidden><button role="menuitem" id="branchChat">Branch in new chat</button><button role="menuitem" id="branchWork">Branch in new Work</button></div>
<div id="menu2" role="menu" aria-labelledby="more2" hidden><button role="menuitem" id="otherBranch">Branch in new chat</button></div>
<button id="nativeAsk" style="position:fixed;top:280px;left:200px">Ask ChatGPT</button>
<script>for (let i=1;i<=2;i++)document.querySelector('#more'+i).addEventListener('click',()=>document.querySelector('#menu'+i).hidden=false);for(const id of ['branchChat','branchWork','otherBranch'])document.getElementById(id).addEventListener('pointerup',()=>window.__native.push('pointerup-'+id));</script>'''
COMPOSER = '''<main><form id="composer"><div id="prompt-textarea" contenteditable="true" style="min-height:50px;width:400px;border:1px solid">{draft}</div><button type="submit" data-testid="send-button" aria-label="Send prompt" id="send" {disabled}>Send</button></form></main><script>window.__submissions=[];document.querySelector('form').addEventListener('submit',e=>{{e.preventDefault();__submissions.push(document.querySelector('#prompt-textarea').innerText);}});</script>'''

def wait(page, expr, timeout=7000):
    page.wait_for_function(expr,timeout=timeout)

def setup(browser, body, url='https://chatgpt.com/c/parent', job=None, settings=None):
    page=browser.new_page(viewport={'width':1150,'height':850})
    page.set_default_timeout(5000)
    page.route('**/*', lambda r:r.abort())
    errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
    page.set_content('<!doctype html><html><head><title>Fixture</title></head><body>'+body+'</body></html>')
    page.evaluate('({url,job,settings})=>{window.__fixtureUrl=url;window.__job=job?{...job,expires:Date.now()+30000}:null;window.__settings=settings;}',{'url':url,'job':job,'settings':settings})
    page.evaluate(MOCK)
    for f in SCRIPTS:
        s=(ROOT/'src'/f).read_text();page.add_script_tag(content=s.replace('location.href','window.__fixtureUrl') if f=='content.js' else s)
    page.add_style_tag(path=str(ROOT/'src/content.css'))
    wait(page,'__log.some(m=>m.type==="take-handoff")')
    return page,errors

def finish(page,errors):
    assert not errors,errors
    page.close()

with sync_playwright() as p:
    browser=p.chromium.launch(executable_path='/usr/bin/chromium',args=['--no-sandbox'])
    page,errors=setup(browser,BODY)
    for name,mod,button in [('new',['Meta'],'left'),('codex',[],'middle'),('project',['Control','Shift'],'left'),('library',['Meta'],'left'),('future',['Meta'],'left'),('codexButton',['Control'],'left')]:
        page.locator('#'+name).click(modifiers=mod,button=button)
    for name in ['unsafe','delete','projectsToggle']:
        page.locator('#'+name).click(modifiers=['Meta'])
    opens=page.evaluate('__log.filter(x=>x.type==="open").map(x=>[x.url,x.active])')
    assert opens==[['https://chatgpt.com/',False],['https://chatgpt.com/codex',False],['https://chatgpt.com/g/g-my-project/project?x=1',True],['https://chatgpt.com/library',False],['https://chatgpt.com/new-feature/subpage',False],['https://chatgpt.com/codex',False]],opens
    assert page.evaluate('__native.includes("unsafe") && __native.includes("delete") && __native.includes("projectsToggle")')
    print('PASS: modified sidebar links, projects, Codex, explicit new routes and nested action safety')
    page.locator('#more1').click();page.locator('#branchChat').click(modifiers=['Meta']);
    page.locator('#branchWork').click(button='middle');
    branches=page.evaluate('__log.filter(x=>x.type==="branch-new-tab")')
    assert [(x['record']['key'],x['branch'],x['active']) for x in branches]==[('assistant:m1','chat',False),('assistant:m1','work',False)],branches
    assert not page.evaluate('__native.some(x=>x.includes("branchChat")||x.includes("branchWork"))'),page.evaluate('__native')
    page.locator('#branchChat').click();assert page.evaluate('__native.includes("branchChat")')
    assert page.evaluate('__log.some(x=>x.type==="branch-intent"&&x.point==="assistant:m1")')
    print('PASS: modified Chat/Work branch gestures replay only once; normal native branch preserved')
    page.evaluate('document.querySelector("#menu1").hidden=true')
    page.evaluate('''()=>{const r=document.createRange();r.selectNodeContents(document.querySelector('#sel'));const s=getSelection();s.removeAllRanges();s.addRange(r);}''')
    page.wait_for_timeout(700)
    assert page.locator('[data-cgw-ask-new]').count()==0
    assert page.locator('#nativeAsk').is_visible()
    assert not page.evaluate('__log.some(m=>m.type==="ask-new-session")')
    print('PASS: native text selection remains untouched and removed Ask in new session never appears')
    finish(page,errors)
    page,errors=setup(browser,BODY,job={'kind':'branch','parent':{'id':'parent','url':'https://chatgpt.com/c/parent'},'record':{'key':'assistant:m2','label':'Branch'},'branch':'chat'})
    wait(page,'__native.includes("otherBranch")');assert not page.evaluate('__native.includes("branchChat")||__native.includes("branchWork")')
    assert page.evaluate('__log.some(m=>m.type==="branch-intent"&&m.point==="assistant:m2")')
    print('PASS: branch replay finds exact target, opens its More menu, invokes correct native action')
    finish(page,errors)
    page,errors=setup(browser,BODY,job={'kind':'branch','parent':{'id':'parent','url':'https://chatgpt.com/c/parent'},'record':{'key':'assistant:m1','label':'Branch'},'branch':'work'})
    wait(page,'__native.includes("branchWork")');assert not page.evaluate('__native.includes("branchChat")||__native.includes("otherBranch")')
    print('PASS: Work branch invokes Work, not Chat')
    finish(page,errors)
    for draft in ['', 'Existing draft']:
        page,errors=setup(browser,COMPOSER.format(draft=draft,disabled=''),url='https://chatgpt.com/',job={'kind':'prompt','text':'Do not send','autoSend':True},settings={'askNewSession':True,'autoSendSelection':True})
        page.wait_for_timeout(700)
        assert page.locator('#prompt-textarea').inner_text()==draft
        assert page.evaluate('__submissions.length')==0
        finish(page,errors)
    print('PASS: legacy prompt jobs cannot prefill or submit empty or nonempty composers')
    browser.close()
