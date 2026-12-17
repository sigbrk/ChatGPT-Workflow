"""Offline fixture: labels sit beside native message actions and survive remounts."""
from pathlib import Path
from inline_labels import install, label, labels
from playwright.sync_api import sync_playwright
ROOT=Path(__file__).resolve().parents[1]
CHAT='11111111-1111-4111-8111-111111111111'
HTML='''<!doctype html><html><head><style>:root{--text-primary:#f4f4f5;color-scheme:dark}body{background:#101010;color:#999}#plain-actions button{width:32px;height:32px;flex-shrink:0}</style></head><body><header><div id="global"><button aria-label="Copy"></button><button aria-label="Share"></button></div></header><main><div id="turns">
<article data-turn="user" data-turn-id="u"><div data-message-id="u" data-message-author-role="user"><p>Prompt</p></div><div id="prompt-actions" style="display:flex"><button aria-label="Copy message"></button><button aria-label="Share prompt"></button><button aria-label="Edit message"></button></div></article>
<article data-turn="assistant" data-turn-id="a"><div data-message-author-role="assistant" data-message-id="a" data-message-model-slug="gpt-6-2-thinking"><div class="markdown"><p>Response A</p><div id="code-actions"><button aria-label="Copy"></button><button aria-label="Share"></button></div><pre><code>Example</code></pre></div></div><div id="legacy-actions" style="display:flex;align-items:center;gap:4px"><span><button data-testid="copy-turn-action-button">Copy</button></span><span><button aria-label="Share">Share</button></span><span><button aria-label="More actions">More</button></span></div></article>
<div data-measured-turn><div data-turn-key="prompt-b"><div class="prompt"><div data-content-search-unit-key="b:0:user"><p>Prompt B</p></div><div><button aria-label="Copy message"></button><button aria-label="Share prompt"></button></div></div><div class="answer"><div class="reasoning"><button>Worked for 22s</button></div><div data-content-search-unit-key="b:1:assistant" data-message-model-slug="gpt-6-2-instant"><div data-response-body><p>Answer B</p></div></div><div class="native-answer-actions"><div id="modern-actions" role="group" style="display:flex"><span><button><svg width="16" height="16"></svg></button></span><span><button><svg width="16" height="16"></svg></button></span><span><button><svg width="16" height="16"></svg></button></span></div></div></div></div></div>
<div id="flat" data-content-search-unit-key="c:0:assistant" data-message-model-slug="gpt-5-6-thinking"><p>Answer C</p></div><div id="flat-actions" style="display:flex"><button aria-label="Copy"></button><button aria-label="Share"></button><button aria-label="More actions"></button></div>
<article data-turn="assistant" data-turn-id="d"><div data-message-author-role="assistant" data-message-id="d" data-message-model-slug="gpt-4o"><p>No native action strip yet</p></div></article>
<article data-turn="assistant" data-turn-id="plain"><div data-message-author-role="assistant" data-message-id="plain" data-message-model-slug="gpt-6-2-thinking" data-thinking-effort="high"><div class="markdown"><p>New plain icon-only toolbar</p></div></div><div id="plain-actions" style="display:flex;align-items:center;gap:4px;flex-wrap:wrap"><span><button><svg width="16" height="16"></svg></button></span><span><button><svg width="16" height="16"></svg></button></span><span><button><svg width="16" height="16"></svg></button></span><span><button><svg width="16" height="16"></svg></button></span></div></article>
<article data-turn="assistant" data-turn-id="column"><div data-message-author-role="assistant" data-message-id="column" data-message-model-slug="gpt-4o"><p>Answer with a vertical toolbar</p></div><div id="column-actions" role="group" style="display:flex;flex-direction:column"><button aria-label="Copy">Copy</button><button aria-label="Share">Share</button><button aria-label="More actions">More</button></div></article>
</div></main></body></html>'''
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path='/usr/bin/chromium',args=['--no-sandbox']);page=browser.new_page();page.set_content(HTML);errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
 page.evaluate('''chat=>{window.__url='https://chatgpt.com/c/'+chat;window.__store={'cgw:settings':{messageTimes:false}};const listeners=[];window.__set=(key,value)=>{const oldValue=window.__store[key];window.__store[key]=value;for(const f of listeners)f({[key]:{oldValue,newValue:value}},'local');};window.fetch=async()=>({ok:false,status:403});window.browser={storage:{local:{async get(keys){return Object.fromEntries((Array.isArray(keys)?keys:[keys]).map(k=>[k,window.__store[k]]));}},onChanged:{addListener(f){listeners.push(f);}}},runtime:{onMessage:{addListener(){}},async sendMessage(msg){return {ok:true,value:msg.type==='diagnostics'?{version:'0.4.4',sessionStorage:true}:true};}}};}''',CHAT)
 for f in ('diagnostics.js','core.js','dom.js','cleanup-core.js','cleanup-ui.js','bookmark-nav.js','model-labels.js','analysis-collapse.js','handoff.js','content.js'):
  source=(ROOT/'src'/f).read_text()
  if f=='content.js':source=source.replace('location.href','window.__url')
  page.add_script_tag(content=source)
 page.add_style_tag(path=str(ROOT/'src/content.css'))
 install(page)
 page.wait_for_function('document.querySelectorAll("[data-cgw-model-placement=native]").length===4')
 for selector,expected in [('#legacy-actions','GPT-6.2 Thinking'),('#modern-actions','GPT-6.2 Instant'),('#flat-actions','GPT-5.6 Thinking'),('#plain-actions','GPT-6.2 Thinking')]:
  loc=page.locator(selector+' > [data-cgw-model-label]'); assert loc.is_visible(),selector; assert label(loc).startswith(expected),label(loc)
 assert page.locator('#global [data-cgw-model-label],#prompt-actions [data-cgw-model-label],#code-actions [data-cgw-model-label]').count()==0
 assert page.locator('[data-turn-id=d] > [data-cgw-model-placement=footer]').is_visible()
 assert page.locator('[data-cgw-bar] [data-cgw-model-label]:not([hidden])').count()==0
 assert page.locator('[data-turn-id=column] > [data-cgw-model-placement=footer]').is_visible()
 assert page.locator('#column-actions [data-cgw-model-label]').count()==0
 print('PASS: legacy, measured icon-only, plain unlabeled flex and detached action strips; footer fallback; no prompt, global or code toolbar labels')
 # Test rendered styling and geometry, rather than merely presence of the span.
 for selector in ('#plain-actions','#legacy-actions','#modern-actions','#flat-actions'):
  metrics=page.locator(selector).evaluate('''host=>{const label=host.querySelector('[data-cgw-model-label]'),s=getComputedStyle(label.querySelector('[data-cgw-meta-pill=model]')),b=label.getBoundingClientRect(),buttons=[...host.querySelectorAll('button')].map(n=>n.getBoundingClientRect());return {x:b.left,y:b.top,h:b.height,right:Math.max(...buttons.map(r=>r.right)),center:buttons[0].top+buttons[0].height/2,font:s.fontSize,weight:s.fontWeight,opacity:s.opacity,color:s.color,border:s.borderInlineStartWidth,radius:s.borderTopLeftRadius,borders:[s.borderTopWidth,s.borderRightWidth,s.borderBottomWidth,s.borderLeftWidth]};}''')
  assert metrics['x']>=metrics['right'],(selector,metrics)
  assert abs(metrics['y']+metrics['h']/2-metrics['center'])<15,(selector,metrics)
  assert (metrics['font'],metrics['weight'],metrics['opacity'],metrics['color'],metrics['border'])==('14px','600','1','rgb(244, 244, 245)','1px'),metrics
  assert metrics['radius']=='7px' and metrics['borders']==['1px']*4,metrics
 footer=page.locator('[data-turn-id=d] > [data-cgw-model-placement=footer]')
 metrics=footer.evaluate('''n=>{const s=getComputedStyle(n.querySelector("[data-cgw-meta-pill=model]")),group=getComputedStyle(n);return {border:s.borderBlockStartWidth,margin:group.marginBlockStart,padding:s.paddingBlockStart,radius:s.borderTopLeftRadius,borders:[s.borderTopWidth,s.borderRightWidth,s.borderBottomWidth,s.borderLeftWidth],compact:n.getBoundingClientRect().width<n.parentElement.getBoundingClientRect().width,opacity:s.opacity,font:s.fontSize,weight:s.fontWeight,color:s.color};}''')
 assert metrics=={'border':'1px','margin':'10px','padding':'3px','radius':'7px','borders':['1px']*4,'compact':True,'opacity':'1','font':'14px','weight':'600','color':'rgb(244, 244, 245)'},metrics
 page.evaluate("document.documentElement.style.setProperty('--text-primary','#171717')")
 assert footer.evaluate('n=>getComputedStyle(n.querySelector("[data-cgw-meta-pill=model]")).color')=='rgb(23, 23, 23)'
 page.evaluate("document.documentElement.style.setProperty('--text-primary','#f4f4f5');document.querySelector('#plain-actions').style.width='220px'")
 assert page.locator('#plain-actions').evaluate('n=>n.scrollWidth <= n.clientWidth + 1')
 print('PASS: right-of-buttons geometry, 14px semibold full-opacity labels, primary theme color, rounded outlined labels, compact footer and narrow wrapping')
 # Delete our own span, and replace the entire native toolbar as React would.
 page.evaluate('document.querySelector("#legacy-actions [data-cgw-model-label]").remove()')
 page.wait_for_function('!!document.querySelector("#legacy-actions > [data-cgw-model-label]")')
 page.evaluate('''()=>{const old=document.querySelector('#modern-actions');const fresh=old.cloneNode(true);fresh.querySelectorAll('[data-cgw-ui]').forEach(n=>n.remove());old.replaceWith(fresh);}''')
 page.wait_for_function('!!document.querySelector("#modern-actions > [data-cgw-model-label]")')
 assert page.locator('#modern-actions [data-cgw-model-label]').count()==1
 # The fallback should relocate when the native action controls appear.
 page.evaluate('''()=>document.querySelector('[data-turn-id=d]').insertAdjacentHTML('beforeend','<div id="late-actions" style="display:flex"><button aria-label="Copy message"></button><button aria-label="Share"></button><button aria-label="More actions"></button></div>')''')
 page.wait_for_function('!!document.querySelector("#late-actions > [data-cgw-model-label]")')
 print('PASS: native strip remount, isolated label removal, late action controls and no duplicate labels')
 page.evaluate('chat=>window.__set("cgw:resolved:"+chat,["assistant:a","assistant:c:0:assistant"])',CHAT)
 page.wait_for_function('document.querySelector("[data-turn-id=a]").hasAttribute("data-cgw-collapsed")')
 assert page.locator('#legacy-actions [data-cgw-model-label],#flat-actions [data-cgw-model-label]').count()==0
 assert page.locator('[data-turn-id=a] [data-cgw-model-label]').is_hidden()
 page.evaluate('chat=>window.__set("cgw:resolved:"+chat,[])',CHAT)
 page.wait_for_function('!!document.querySelector("#legacy-actions > [data-cgw-model-label]")')
 page.evaluate('window.__set("cgw:settings",{messages:false,bookmarks:false,workpoints:false,modelLabels:true,messageTimes:false})')
 page.wait_for_function('document.querySelectorAll("[data-cgw-bar]:not([hidden])").length===0')
 assert page.locator('#legacy-actions [data-cgw-model-label]').is_visible()
 page.evaluate('window.__set("cgw:settings",{messages:false,bookmarks:false,workpoints:false,modelLabels:false,messageTimes:false})')
 page.wait_for_function('document.querySelectorAll("[data-cgw-model-label]").length===0')
 assert not errors,errors
 print('PASS: collapsed groups and feature disable remove visible labels; model-only mode leaves native labels independent of Workflow controls')
 browser.close()
