"""Offline regression for newer app-shell sidebar and early native navigation.
No network, account, or real browser extension APIs are used.
"""
from pathlib import Path
from playwright.sync_api import sync_playwright
ROOT=Path(__file__).resolve().parents[1]
SCRIPTS=('diagnostics.js','core.js','dom.js','bookmark-nav.js','model-labels.js','analysis-collapse.js','handoff.js','content.js')
BODY='''<!doctype html><html><body><main>
<div data-app-shell-sidebar-layout="" style="width:260px;display:flex;flex-direction:column;gap:8px">
  <div id="codex" data-test-id="sidebar-item-codex" style="cursor:pointer"><svg width="14" height="14"><rect width="14" height="14"/></svg><span>Codex</span></div>
  <button id="projects" data-test-id="sidebar-projects-button"><span>Projects</span></button>
  <div id="work" role="link" tabindex="0" data-navigation-href="/work?mode=work"><span>Work</span></div>
  <div id="images" role="button" tabindex="0">Images</div>
  <div id="plugins" data-test-id="sidebar-plugins-button">Plugins</div>
  <div id="library" data-route="/library">Library</div>
  <div id="project" role="link" data-project-id="g-p-private-project">Project X</div>
  <div id="chat" role="link" data-conversation-id="private-chat-123">Chat X</div>
  <a id="real" href="/codex/tasks/abc?x=1">Codex<svg width="14" height="14"><rect width="14" height="14"/></svg></a>
  <a id="other" href="/new-surface/one?tab=2">Other destination</a>
  <div id="toggle" role="button" aria-expanded="false"><div>Projects</div></div>
  <a id="row" href="/c/keep"><span>Retained chat</span><span id="more" data-test-id="conversation-more-button">More</span></a>
  <div id="newProject" role="button">New project</div>
  <button id="search" aria-haspopup="dialog">Search chats</button>
  <a id="unsafe" href="/backend-api/conversation/id">Unsafe</a>
  <a id="external" href="https://example.org/">External</a>
  <div id="disabled" role="link" aria-disabled="true" data-url="/codex">Disabled</div>
  <button id="noop" aria-label="Codex (opens in a new tab)">Open</button>
  <a id="download" href="/library" download="file">Download</a>
</div>
<div id="unknown-shell"><a id="unscoped" href="/new-surface/three">Other link</a><div id="unscopedCodex" data-test-id="nav-item-codex">Codex</div></div>
<article data-turn="assistant" data-turn-id="t"><div data-message-author-role="assistant" data-message-id="m"><div class="markdown"><button id="inside" data-test-id="codex-button">Codex</button></div></div></article>
</main><div id="outside" style="position:fixed;top:300px;left:500px;width:200px;height:100px">Outside</div></body></html>'''
MOCK='''(()=>{
 window.__log=[];window.__native=[];window.__store={'cgw:settings':{}};const listeners=[];const incoming=[];
 window.__set=(k,v)=>{let oldValue=__store[k];__store[k]=v;for(const f of listeners)f({[k]:{oldValue,newValue:v}},'local');};
 window.browser={storage:{local:{async get(k){return Object.fromEntries((Array.isArray(k)?k:[k]).map(x=>[x,__store[x]]));}},onChanged:{addListener(f){listeners.push(f);}}},runtime:{onMessage:{addListener(f){incoming.push(f);}},async sendMessage(m){__log.push(m);return {ok:true,value:m.type==='take-handoff'?null:m.type==='diagnostics'?{version:'0.4.12',sessionStorage:true}:true};}}};
 // Simulate native SPA handlers that navigate before click, including
 // document-level capture and pointer/mouse events. Record all, not just click.
 for(const name of ['pointerdown','mousedown','pointerup','mouseup','click','auxclick']) document.addEventListener(name,e=>{
   if(e.target.closest('#cgw-widget,[data-cgw-ui]'))return;const node=e.target.closest('[id]');if(node)__native.push([name,node.id]);
   if(e.type==='click'||e.type==='auxclick')e.preventDefault();
 },true);
})();'''

def setup(browser):
    page=browser.new_page(viewport={'width':1200,'height':950});page.set_default_timeout(6000)
    page.route('**/*',lambda r:r.abort())
    errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
    page.set_content(BODY)
    page.evaluate("window.__fixtureUrl='https://chatgpt.com/c/source'")
    page.evaluate(MOCK)
    for f in SCRIPTS:
        text=(ROOT/'src'/f).read_text();page.add_script_tag(content=text.replace('location.href','window.__fixtureUrl') if f=='content.js' else text)
    page.add_style_tag(path=str(ROOT/'src/content.css'))
    page.wait_for_function('__log.some(m=>m.type==="take-handoff")')
    return page,errors

def opened(page):return page.evaluate('__log.filter(m=>m.type==="open").map(m=>[m.url,m.active])')

def no_native(page,id):assert not page.evaluate('(id)=>__native.some(x=>x[1]===id)',id),page.evaluate('__native')

with sync_playwright() as p:
    browser=p.chromium.launch(executable_path='/usr/bin/chromium',args=['--no-sandbox'])
    page,errors=setup(browser)
    for sel,mod,button,path,active in [
        ('#codex svg rect',['Meta'],'left','/codex',False),
        ('#projects span',['Meta'],'left','/projects',False),
        ('#work span',['Meta','Shift'],'left','/work?mode=work',True),
        ('#images',[],'middle','/images',False),
        ('#plugins',['Control'],'left','/plugins?plugins_landing=1',False),
        ('#library',['Meta'],'left','/library',False),
        ('#project',[],'middle','/g/g-p-private-project/project',False),
        ('#chat',['Meta'],'left','/c/private-chat-123',False),
        ('#real svg rect',['Meta'],'left','/codex/tasks/abc?x=1',False),
        ('#other',['Meta'],'left','/new-surface/one?tab=2',False),
        ('#unscoped',['Meta'],'left','/new-surface/three',False),
        ('#unscopedCodex',['Meta'],'left','/codex',False),
        ('#noop',['Meta'],'left','/codex',False)]:
        before=len(opened(page));page.locator(sel).click(modifiers=mod,button=button)
        assert opened(page)[before:]==[['https://chatgpt.com'+path,active]],(sel,opened(page)[before:])
        no_native(page,sel.split()[0][1:])
    print('PASS: 13 modern and legacy navigation variants open exactly once, preserve actual URLs, and block all native press/release/click handlers')
    before=len(opened(page))
    for sel in ['#toggle div','#more','#newProject','#search','#unsafe','#external','#disabled','#inside','#download']:
        # Playwright's semantic disabled check needs force for aria-disabled.
        page.locator(sel).click(modifiers=['Meta'],force=True)
    assert len(opened(page))==before,opened(page)[before:]
    for id in ['toggle','more','newProject','search','unsafe','external','disabled','inside','download']:
        assert page.evaluate('(id)=>__native.some(x=>x[1]===id)',id),id
    page.locator('#codex').click()
    assert page.evaluate('__native.some(x=>x[0]==="click"&&x[1]==="codex")')
    assert len(opened(page))==before
    print('PASS: normal navigation, nested menus, expansion, project creation, search, disabled, download, message actions and unsafe/external URLs remain native')
    # Drag off before release: do not open the pressed element or let the page
    # process the suppressed press. A released modifier remains intentional.
    b=page.locator('#codex').bounding_box();page.mouse.move(b['x']+5,b['y']+5)
    page.keyboard.down('Meta');page.mouse.down();page.mouse.move(550,350);page.mouse.up();page.keyboard.up('Meta')
    assert len(opened(page))==before
    page.mouse.move(b['x']+5,b['y']+5);page.keyboard.down('Meta');page.mouse.down();page.keyboard.up('Meta');page.mouse.up()
    assert opened(page)[before:]==[['https://chatgpt.com/codex',False]],opened(page)[before:]
    before=len(opened(page));page.evaluate('__set("cgw:settings",{newTabs:false})');page.locator('#codex').click(modifiers=['Meta']);assert len(opened(page))==before
    print('PASS: release/drag cancellation, released modifier, and independent setting')
    # The new report should include structural outcomes but not URL/ID/title values.
    page.evaluate('__set("cgw:settings",{newTabs:true})')
    page.locator('#chat').click(modifiers=['Meta'])
    page.locator('#search').click(modifiers=['Meta'])
    widget=page.locator('#cgw-widget');widget.get_by_role('button',name='Workflow',exact=True).click();widget.get_by_text('More',exact=True).click();widget.get_by_text('Diagnostics',exact=True).click()
    widget.get_by_role('button',name='Copy sidebar report').click()
    report=widget.locator('textarea').last.input_value()
    import json
    data=json.loads(report)
    assert data['version']==json.loads((ROOT/'manifest.json').read_text())['version'] and any(x['status']=='opened' for x in data['attempts']) and any(x['status']=='unrecognized' for x in data['attempts']),data
    assert 'private-chat-123' not in report and 'https://' not in report and 'Chat X' not in report and 'sidebar-item-codex' not in report,report
    print('PASS: sidebar report records navigation outcome without URLs, labels or IDs')
    assert not errors,errors
    browser.close()
