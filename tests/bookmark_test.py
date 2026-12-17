"""Offline synthetic browser tests: mounted and virtualized bookmarks, UI, storage and cancellation."""
from pathlib import Path
from playwright.sync_api import sync_playwright
ROOT=Path(__file__).resolve().parents[1]
MOCK='''(() => {
  const data=window.__store={}, listeners=[];
  window.__set=(key,value)=>{const oldValue=data[key];data[key]=value;for(const f of listeners)f({[key]:{oldValue,newValue:value}},'local');};
  window.__fixtureUrl='https://chatgpt.com/c/bookmark-chat';
  window.browser={storage:{local:{async get(k){return Object.fromEntries((Array.isArray(k)?k:[k]).map(key=>[key,data[key]]));}},onChanged:{addListener(f){listeners.push(f);}}},runtime:{onMessage:{addListener(){}},async sendMessage(msg){
    if(msg.type==='diagnostics')return {ok:true,value:{version:'0.4.0',sessionStorage:true}};
    const id=new URL(msg.url).pathname.split('/').pop();
    if(msg.type==='bookmark') {const key='cgw:bookmarks:'+id;const next=CGW.updateBookmarks(data[key],msg.mode,msg.record);window.__set(key,next);return {ok:true,value:next};}
    if(msg.type==='resolve'){const key='cgw:resolved:'+id;const next=CGW.updateResolved(data[key],msg.mode,msg.keys);window.__set(key,next);return {ok:true,value:next};}
    return {ok:true,value:true};
  }}};
})();'''

def setup(page):
    page.evaluate(MOCK)
    for f in ('diagnostics.js','core.js','dom.js','bookmark-nav.js','model-labels.js','analysis-collapse.js','handoff.js','content.js'):
        src=(ROOT/'src'/f).read_text()
        page.add_script_tag(content=src.replace('location.href','window.__fixtureUrl') if f=='content.js' else src)
    page.add_style_tag(path=str(ROOT/'src/content.css'))

def wait(page,expr,timeout=6000):page.wait_for_function(expr,timeout=timeout)

def launcher(page):return page.locator('#cgw-widget').get_by_role('button',name='Workflow',exact=True)

with sync_playwright() as p:
    browser=p.chromium.launch(executable_path='/usr/bin/chromium',args=['--no-sandbox'])
    page=browser.new_page(viewport={'width':1200,'height':800});errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
    page.set_content('''<!doctype html><body><main><div id="scroll" data-app-action-timeline-scroll role="region" style="height:620px;width:740px;overflow:auto;margin:auto;">
      <article data-turn="user" data-turn-id="turn-u"><div data-message-author-role="user" data-message-id="user-a"><p>Task A</p></div></article>
      <article data-turn="assistant" data-turn-id="turn-a" style="min-height:900px"><div data-message-author-role="assistant" data-message-id="answer-b"><div class="markdown"><h2>Important checkpoint</h2><p>Keep this result for later.</p></div></div><button>Copy</button></article>
      <article data-turn="user" data-turn-id="turn-c" style="min-height:500px"><div data-message-author-role="user" data-message-id="user-c"><p>Follow-up</p></div></article>
      </div></main></body>''')
    setup(page)
    wait(page,'document.querySelectorAll("[data-cgw-bookmark]:not(:disabled)").length===3')
    page.locator('[data-turn-id="turn-a"]').get_by_role('button',name='Bookmark message').click()
    wait(page,'window.__store["cgw:bookmarks:bookmark-chat"]?.length===1')
    rec=page.evaluate('window.__store["cgw:bookmarks:bookmark-chat"][0]')
    assert rec['key']=='assistant:answer-b' and rec['label']=='Important checkpoint Keep this result for later.',rec
    assert 'Complete' not in rec['label'] and 'Copy' not in rec['label']
    page.locator('[data-turn-id="turn-u"]').get_by_role('button',name='Bookmark message').click()
    wait(page,'window.__store["cgw:bookmarks:bookmark-chat"].length===2')
    launcher(page).click()
    assert page.get_by_text('Bookmarks',exact=True).is_visible()
    assert page.locator('#cgw-widget .bookmark-row').count()==2
    assert page.get_by_role('button',name='Bulk cleanup').is_hidden()
    assert page.get_by_role('button',name='Copy layout report').is_hidden()
    assert page.get_by_text('Content script active',exact=False).is_hidden()
    assert page.get_by_role('button',name='Show resolved').is_hidden()
    print('PASS: compact default dropdown, user and assistant bookmarks, sanitized text preview, secondary tools hidden')
    page.get_by_role('button',name='Important checkpoint Keep this result for later.',exact=True).click()
    wait(page,'document.querySelector("[data-turn-id=turn-a]").hasAttribute("data-cgw-jump-highlight")')
    assert page.locator('#cgw-widget .panel').is_hidden()
    assert page.locator('[data-turn-id=turn-a]').bounding_box()['y'] < 200
    # Persisted bookmark is restored from storage on a route transition.
    page.evaluate('window.__fixtureUrl="https://chatgpt.com/c/other"')
    wait(page,'document.querySelectorAll("[data-cgw-bookmark][aria-pressed=true]").length===0')
    launcher(page).click()
    assert page.get_by_text('Use the bookmark icon on a message.').is_visible()
    page.evaluate('window.__fixtureUrl="https://chatgpt.com/c/bookmark-chat"')
    wait(page,'document.querySelectorAll("[data-cgw-bookmark][aria-pressed=true]").length===2')
    assert page.locator('#cgw-widget .bookmark-row').count()==2
    # Another tab resolves both. Jump reveals ONLY the requested message,
    # and the stored resolution state survives.
    page.evaluate('window.__set("cgw:resolved:bookmark-chat",["user:user-a","assistant:answer-b"])')
    wait(page,'document.querySelectorAll("[data-cgw-collapsed]").length===2')
    page.get_by_role('button',name=rec['label'],exact=True).click()
    wait(page,'document.querySelector("[data-turn-id=turn-a]").hasAttribute("data-cgw-jump-highlight")')
    assert page.locator('[data-turn-id=turn-a]').is_visible()
    assert page.locator('[data-turn-id=turn-a] .markdown').is_visible()
    assert page.locator('[data-turn-id=turn-u] [data-message-author-role]').is_hidden()
    assert page.evaluate('window.__store["cgw:resolved:bookmark-chat"].length')==2
    launcher(page).click()
    page.get_by_role('button',name='Collapse resolved',exact=True).click()
    wait(page,'document.querySelectorAll("[data-cgw-collapsed]").length===2')
    page.get_by_role('button',name='Remove bookmark: Task A',exact=True).click()
    wait(page,'window.__store["cgw:bookmarks:bookmark-chat"].length===1')
    assert page.evaluate('window.__store["cgw:resolved:bookmark-chat"].length')==2
    page.evaluate('window.__set("cgw:settings",{messages:false,bookmarks:true,sections:false,branches:false})')
    wait(page,'document.querySelectorAll("[data-cgw-bar]").length===3 && document.querySelector("[data-cgw-bar] button").hidden')
    assert page.locator('[data-cgw-bookmark]').count()==3
    assert not errors,errors
    print('PASS: click-to-jump, highlight, route isolation, cross-tab state, reveal one resolved target, collapse again, remove bookmark and independent toggle')
    v=browser.new_page(viewport={'width':1200,'height':800});v_errors=[];v.on('pageerror',lambda e:v_errors.append(str(e)))
    v.set_content('''<!doctype html><body><main><div id="scroller" data-app-action-timeline-scroll role="region" style="height:600px;width:730px;margin:auto;overflow:auto;overflow-anchor:none"></div></main></body>''')
    v.evaluate('''()=>{
      const sc=document.querySelector('#scroller');window.__scroll=sc;
      for(let i=0;i<70;i++){const n=document.createElement('div');n.dataset.slot=i;n.style.height='320px';n.style.overflow='hidden';sc.append(n);}
      window.__render=()=>{const first=Math.floor(sc.scrollTop/320);for(const n of sc.children){const i=+n.dataset.slot;const show=Math.abs(i-first)<=4;
        if(show&&!n.firstElementChild){n.removeAttribute('data-virtualized-spacer');n.innerHTML=`<article data-turn-key="turn-${i}"><div data-message-author-role="${i%2?'assistant':'user'}" data-message-id="id-${i}"><p>Message ${i}</p></div></article>`;}
        else if(!show&&n.firstElementChild){n.replaceChildren();n.setAttribute('data-virtualized-spacer','');}
      }};sc.addEventListener('scroll',window.__render);window.__render();
    }''')
    setup(v)
    v.evaluate('window.__scroll.scrollTop=16*320;window.__render()')
    wait(v,'document.querySelector(`[data-slot="16"] [data-cgw-bookmark]:not(:disabled)`)')
    v.locator('[data-slot="16"]').get_by_role('button',name='Bookmark message').click()
    wait(v,'window.__store["cgw:bookmarks:bookmark-chat"]?.length===1')
    v.evaluate('window.__scroll.scrollTop=64*320;window.__render()')
    wait(v,'!document.querySelector("[data-turn-key=turn-16]")')
    launcher(v).click()
    v.get_by_role('button',name='Message 16',exact=True).click()
    wait(v,'document.querySelector("[data-turn-key=turn-16]")?.closest("[data-cgw-jump-highlight]" ) || document.querySelector("[data-cgw-jump-highlight]")?.querySelector("[data-turn-key=turn-16]")',timeout=10000)
    assert v.locator('[data-turn-key=turn-16]').bounding_box()['y']<220
    assert v.locator('#cgw-widget .panel').is_hidden()
    print('PASS: virtualized history remounts an unloaded target from a saved position hint and matches its exact message ID')
    # No false match on similarly named messages. A bounded seek can fail.
    no=v.evaluate('''async()=>{const record={key:'assistant:missing',label:'Message 16',fraction:.5,anchor:null};return !!(await CGWBookmarkNav.seek(record,{timeout:800,settle:30}));}''')
    assert no is False
    v.evaluate('window.__set("cgw:bookmarks:bookmark-chat",[{key:"assistant:missing",label:"Missing message",fraction:0,anchor:null}])')
    launcher(v).click()
    v.get_by_role('button',name='Missing message',exact=True).click()
    v.get_by_text('Finding message…',exact=True).wait_for()
    v.get_by_role('button',name='Cancel',exact=True).click()
    assert v.get_by_text('Finding message…',exact=True).is_hidden()
    pos=v.evaluate('window.__scroll.scrollTop')
    v.wait_for_timeout(650)
    assert abs(v.evaluate('window.__scroll.scrollTop')-pos)<2
    assert v.locator('[data-cgw-jump-highlight]').count()==0
    assert not v_errors,v_errors
    print('PASS: missing identity cannot jump to a matching label; cancellation stops scrolling without clearing the bookmark')
    browser.close()
