"""Offline full-history count and navigator test, including virtualized history."""
from pathlib import Path
from playwright.sync_api import sync_playwright
ROOT=Path(__file__).resolve().parents[1]
CHAT='11111111-1111-4111-8111-111111111111'
OTHER='22222222-2222-4222-8222-222222222222'
def msg(mid,parent,role,text,**extra):
    return {'parent':parent,'message':{'id':mid,'author':{'role':role},'content':{'parts':[text]},'status':'finished_successfully',**extra}}
payload={'title':'Example chat','current_node':'a2','mapping':{'root':{'parent':None,'message':None},'u1':msg('u1','root','user','Unloaded question'), 'a1':msg('a1','u1','assistant','Old reply'), 'u2':msg('u2','a1','user','Current question'),'a2':msg('a2','u2','assistant','Current answer'),'alternate':msg('alternate','u2','assistant','Discarded answer'),'hidden':msg('hidden','a1','assistant','Tool output',recipient='python')}}
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path='/usr/bin/chromium',args=['--no-sandbox'])
    page=browser.new_page(viewport={'width':1200,'height':850}); errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
    page.set_content(f'''<!doctype html><title>Example chat</title><header><h1 data-testid="conversation-title">Example chat</h1></header><nav><a href="/c/{CHAT}">Example chat</a><a href="/c/{OTHER}">Other chat</a></nav><main><div id="thread-scroll-container" role="region" data-app-action-timeline-scroll style="height:500px;overflow:auto;width:700px;margin:auto"><div id="gap" style="height:1000px" data-virtual-spacer></div><article data-turn="user"><div data-message-author-role="user" data-message-id="u2"><p>Current question</p></div></article><article data-turn-key="a2-turn"><div data-content-search-unit-key="unit:0:assistant" data-chatgpt-search-message-ids="a2"><div class="markdown"><p>Current answer</p></div></div></article><div style="height:600px"></div></div></main>''')
    page.evaluate('''({chat,payload})=>{window.__fixtureUrl='https://chatgpt.com/c/'+chat; window.__payload=payload; window.__gets=[]; const data={'cgw:settings':{modelLabels:false,messageTimes:false,bookmarks:false,workpoints:false,sections:false,branches:false},['cgw:resolved:'+chat]:['assistant:unit:0:assistant']},listeners=[];window.__set=(key,value)=>{const oldValue=data[key];data[key]=value;for(const f of listeners)f({[key]:{oldValue,newValue:value}},'local')};window.browser={storage:{local:{async get(k){return Object.fromEntries((Array.isArray(k)?k:[k]).map(key=>[key,data[key]]))}},onChanged:{addListener(f){listeners.push(f)}}},runtime:{onMessage:{addListener(){}},async sendMessage(m){return {ok:true,value:m.type==='diagnostics'?{version:'0.4.14',sessionStorage:true}:true}}}};window.fetch=async(url,opts)=>{if(opts.method!=='GET')throw Error('Only GET allowed');window.__gets.push(url);return {ok:true,json:async()=>url.endsWith('/api/auth/session')?{accessToken:'mock'}:window.__payload}};window.__mountOld=()=>{document.getElementById('gap')?.remove();document.querySelector('#thread-scroll-container').insertAdjacentHTML('afterbegin','<article data-turn="user" style="min-height:700px"><div data-message-author-role="user" data-message-id="u1"><p>Unloaded question</p></div></article><article data-turn="assistant" style="min-height:350px"><div data-message-author-role="assistant" data-message-id="a1"><p>Old reply</p></div></article>')};document.querySelector('#thread-scroll-container').scrollTop=1000;document.querySelector('#thread-scroll-container').addEventListener('scroll',()=>{if(document.querySelector('#thread-scroll-container').scrollTop<100&&document.getElementById('gap'))window.__mountOld()});}''',{'chat':CHAT,'payload':payload})
    for f in ('diagnostics.js','core.js','dom.js','cleanup-core.js','cleanup-ui.js','bookmark-nav.js','model-labels.js','analysis-collapse.js','handoff.js','content.js'):
        src=(ROOT/'src'/f).read_text()
        if f=='model-labels.js':src=src.replace('interval=8000','interval=900')
        if f=='content.js':src=src.replace('location.href','window.__fixtureUrl')
        page.add_script_tag(content=src)
    page.add_style_tag(path=str(ROOT/'src/content.css'))
    page.wait_for_function('document.querySelector("header [data-cgw-message-count]")?.dataset.cgwInlineLabel==="2"')
    assert page.locator(f'nav a[href="/c/{OTHER}"] [data-cgw-message-count]').count()==0
    assert page.locator('header [data-cgw-message-count]').get_attribute('title').startswith('2 exchanges')
    widget=page.locator('#cgw-widget'); badge=widget.get_by_role('button',name='2 exchanges',exact=True)
    badge.click(); assert widget.locator('.navigator-row').count()==2; assert widget.locator('.navigator-list button').count()==4
    assert widget.get_by_role('button',name='1. Prompt: Unloaded question').is_visible()
    assert widget.get_by_role('button',name='2. Reply: Current answer').is_visible()
    assert widget.get_by_text('Discarded answer',exact=True).count()==0
    print('PASS: full-history title count, active branch, correct ordered previews, absent alternate branches, no cross-chat badge')
    widget.get_by_role('button',name='2. Reply: Current answer').click()
    page.wait_for_function('document.querySelector("[data-cgw-jump-highlight]")?.textContent.includes("Current answer")',timeout=10000)
    assert page.locator('[data-turn-key="a2-turn"] .markdown').is_visible()
    assert widget.locator('.navigator-panel').is_hidden()
    print('PASS: exact backend ID navigation through DOM search-unit alias, reveal resolved target')
    badge.click();widget.get_by_role('button',name='1. Prompt: Unloaded question').click()
    page.wait_for_function('document.querySelector("[data-cgw-jump-highlight]")?.textContent.includes("Unloaded question")',timeout=12000)
    assert widget.locator('.navigator-panel').is_hidden()
    print('PASS: unloaded target navigation via native scrolling; same full count after loading')
    badge.click();page.locator('header h1').click();assert widget.locator('.navigator-panel').is_hidden()
    page.evaluate('''()=>{window.__payload.mapping.u3={parent:'a2',message:{id:'u3',author:{role:'user'},content:{parts:['Next question']}}};window.__payload.current_node='u3';document.querySelector('#thread-scroll-container').insertAdjacentHTML('beforeend','<article data-turn="user"><div data-message-author-role="user" data-message-id="u3"><p>Next question</p></div></article>')}''')
    page.wait_for_function('document.querySelector("header [data-cgw-message-count]")?.dataset.cgwInlineLabel==="2"',timeout=10000)
    # The last prompt must be visible as an unanswered exchange without
    # increasing the count. Wait for the refresh, not merely the old total.
    badge.click()
    page.wait_for_function('document.querySelector("#cgw-widget").shadowRoot.querySelectorAll(".navigator-row").length===3',timeout=10000)
    assert widget.get_by_role('button',name='3. Prompt: Next question').is_visible()
    assert widget.locator('.navigator-row').last.get_by_text('Pending',exact=True).is_visible()
    assert widget.locator('.navigator-row').last.locator('.navigator-reply').count()==0
    assert badge.is_visible()
    # Marked rows combine local message IDs, mapped DOM aliases and heading resume flags.
    page.evaluate("""chat=>{
      window.__set('cgw:resolved:'+chat,['user:u2','assistant:unit:0:assistant']);
      window.__set('cgw:bookmarks:'+chat,[{key:'assistant:a1',label:'Old reply'}]);
      window.__set('cgw:workpoint:'+chat,{resume:{key:'assistant:a1',label:'Old heading',section:'section:0123456789abcdef'},note:'Review later'});
    }""",CHAT)
    widget.locator('.navigator-row[data-exchange-key="user:u2"] [data-status="resolved"]').wait_for()
    assert widget.locator('.navigator-row[data-exchange-key="user:u1"] [data-status="bookmark"]').count()==1
    assert widget.locator('.navigator-row[data-exchange-key="user:u1"] [data-status="resume"]').count()==1
    print('PASS: resolved, bookmark and heading-resume indicators, including mounted aliases')
    # Grow the same history into a genuinely scrollable list, leaving most
    # records unmounted. The final visible prompt triggers a metadata refresh.
    page.evaluate("""()=>{
      const p=window.__payload;
      let parent='u3';
      for(let n=3;n<=36;n++){
        if(n>3){p.mapping['u'+n]={parent,message:{id:'u'+n,author:{role:'user'},content:{parts:['Question '+n]}}};parent='u'+n;}
        p.mapping['a'+n]={parent,message:{id:'a'+n,author:{role:'assistant'},content:{parts:['Answer '+n]}}};parent='a'+n;
      }
      p.current_node=parent;
      document.querySelector('#thread-scroll-container').insertAdjacentHTML('beforeend','<article data-turn="assistant"><div data-message-author-role="assistant" data-message-id="a36"><p>Answer 36</p></div></article>');
    }""")
    page.wait_for_function('document.querySelector("header [data-cgw-message-count]")?.dataset.cgwInlineLabel==="36"',timeout=10000)
    rows=widget.locator('.navigator-row'); assert rows.count()==36
    navlist=widget.locator('.navigator-list')
    assert navlist.evaluate('(e)=>e.scrollHeight>e.clientHeight+100')
    assert navlist.evaluate('(e)=>e.scrollHeight-e.clientHeight-e.scrollTop<=2')
    assert rows.last.get_by_role('button',name='36. Reply: Answer 36').count()==1
    navlist.evaluate('(e)=>e.scrollTop=100')
    # Updating marks must not reset the user's navigator scroll position.
    page.evaluate("chat=>window.__set('cgw:bookmarks:'+chat,[{key:'assistant:a1',label:'Old reply'},{key:'user:u10',label:'Question 10'}])",CHAT)
    widget.locator('.navigator-row[data-exchange-key="user:u10"] [data-status="bookmark"]').wait_for()
    assert abs(navlist.evaluate('(e)=>e.scrollTop')-100)<=2
    # Closing and reopening always starts at the latest exchange.
    widget.get_by_role('button',name='Close',exact=True).click()
    widget.get_by_role('button',name='36 exchanges',exact=True).click()
    assert navlist.evaluate('(e)=>e.scrollHeight-e.clientHeight-e.scrollTop<=2')
    print('PASS: long navigator follows the newest exchange, preserves manual scroll on mark updates, and reopens at bottom')
    page.evaluate('window.__set("cgw:settings",{messageCount:false,modelLabels:false,messageTimes:false})')
    page.wait_for_function('!document.querySelector("[data-cgw-message-count]")'); assert widget.locator('.count-badge').is_hidden()
    assert not errors,errors
    print('PASS: new prompt refresh, outside dismissal, independent setting, no page exceptions')
    browser.close()
