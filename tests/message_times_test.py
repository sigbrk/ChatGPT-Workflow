"""Offline browser fixture; verifies actual timestamps, not mock display dates."""
from pathlib import Path
from inline_labels import install, label, labels
from playwright.sync_api import sync_playwright
ROOT=Path(__file__).resolve().parents[1]
CHAT='11111111-1111-4111-8111-111111111111'
HTML='''<html><body><main><div id="turns">
<article data-turn="user" data-turn-id="u"><div data-message-author-role="user" data-message-id="prompt-a"><p>First task</p></div></article>
<article data-turn="assistant" data-turn-id="a"><div data-message-author-role="assistant" data-message-id="answer-a"><div class="markdown"><p>First answer</p></div></div><div id="actions" style="display:flex"><button aria-label="Copy message"></button><button aria-label="Share"></button><button aria-label="More actions"></button></div></article>
<div data-turn-key="exchange-b"><div class="prompt"><div data-content-search-unit-key="fallback:0:user" data-chatgpt-search-message-ids='["prompt-b"]'><p>Follow-up</p></div></div><div class="answer"><div data-content-search-unit-key="fallback:1:assistant"><div data-response-body><div data-dil-source-message-id="answer-b"><p>Second answer</p></div></div></div></div></div>
<article data-turn="user" data-turn-id="missing"><div data-message-author-role="user" data-message-id="missing"><p>Missing time</p></div></article>
</div></main></body></html>'''
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path='/usr/bin/chromium',args=['--no-sandbox']);page=browser.new_page(timezone_id='Europe/Berlin');errors=[];page.on('pageerror',lambda e:errors.append(str(e)));page.set_content(HTML)
 page.evaluate('''chat=>{window.__url='https://chatgpt.com/c/'+chat;window.__store={};const listeners=[];window.__set=(key,value)=>{const oldValue=window.__store[key];window.__store[key]=value;for(const f of listeners)f({[key]:{oldValue,newValue:value}},'local');};
 const msg=(id,role,time,meta={})=>({message:{id,author:{role},create_time:time,metadata:meta,status:'finished_successfully',content:{parts:['private']}}});
 window.__records={u:msg('prompt-a','user',1700000000.125),a:msg('answer-a','assistant',1700000030.5,{model_slug:'gpt-6-2-thinking',thinking_effort:'max'}),v:msg('prompt-b','user',1719835200),b:msg('answer-b','assistant',1719835230,{model_slug:'gpt-6-2-instant'}),missing:msg('missing','user',null)};window.__calls=0;
 window.fetch=async(url,opts)=>{if(opts.method!=='GET')throw Error('not GET');if(url.endsWith('/session'))return {ok:true,status:200,json:async()=>({accessToken:'mock'})};if(url.endsWith('/conversation/'+chat)){window.__calls++;return {ok:true,status:200,json:async()=>({mapping:window.__records})};}throw Error('bad route');};
 window.browser={storage:{local:{async get(keys){return Object.fromEntries((Array.isArray(keys)?keys:[keys]).map(k=>[k,window.__store[k]]));}},onChanged:{addListener(f){listeners.push(f);}}},runtime:{onMessage:{addListener(){}},async sendMessage(msg){return {ok:true,value:msg.type==='diagnostics'?{version:'0.4.5',sessionStorage:true}:true};}}};}''',CHAT)
 for f in ('diagnostics.js','core.js','dom.js','cleanup-core.js','cleanup-ui.js','bookmark-nav.js','model-labels.js','analysis-collapse.js','handoff.js','content.js'):
  source=(ROOT/'src'/f).read_text()
  if f=='content.js':source=source.replace('location.href','window.__url')
  if f=='model-labels.js':source=source.replace('interval=8000','interval=800')
  page.add_script_tag(content=source)
 page.add_style_tag(path=str(ROOT/'src/content.css'))
 install(page)
 page.wait_for_function('window.__inlineLabel(document.querySelector("#actions [data-cgw-model-label]"))?.includes("23:13:50")')
 prompt=page.locator('[data-turn-id=u] [data-cgw-time-only]');answer=page.locator('#actions [data-cgw-model-label]')
 assert label(prompt)=='14 Nov 2023 · 23:13:20',label(prompt)
 assert labels(answer.locator('[data-cgw-meta-pill]'))==['GPT-6.2 Thinking','Extra High','14 Nov 2023 · 23:13:50'],label(answer)
 assert answer.locator('[data-cgw-meta-pill]').evaluate_all('ns=>ns.map(n=>n.getAttribute("data-cgw-meta-pill"))')==['model','effort','time']
 assert prompt.locator('[data-cgw-meta-pill]').count()==1
 assert '2023-11-14T22:13:50.500Z' in answer.locator('[data-cgw-meta-pill=time]').get_attribute('title')
 assert answer.evaluate('n=>getComputedStyle(n).borderTopWidth')=='0px'
 assert answer.locator('[data-cgw-meta-pill]').evaluate_all('ns=>ns.every(n=>getComputedStyle(n).borderTopWidth==="1px" && getComputedStyle(n).borderRadius==="7px" && getComputedStyle(n).fontSize==="14px")')
 assert answer.locator('[data-cgw-meta-pill]').evaluate_all('ns=>ns.every((n,i)=>!i || n.getBoundingClientRect().left>=ns[i-1].getBoundingClientRect().right+5)')
 assert label(page.locator('[data-turn-key=exchange-b] [data-cgw-time-only]'))=='1 Jul 2024 · 14:00:00'
 assert label(page.locator('[data-turn-key=exchange-b] [data-cgw-model-label]:not([hidden])')).endswith('1 Jul 2024 · 14:00:30')
 assert '2023-11-14T22:13:20.125Z' in prompt.get_attribute('title')
 assert page.locator('[data-turn-id=missing] [data-cgw-time-only]').count()==0
 assert page.evaluate('window.__calls')==1
 print('PASS: legacy and modern prompt/answer timestamps, three independent metadata pills, winter/summer local offsets, UTC tooltip, missing time omitted, one history request')
 page.evaluate('chat=>window.__set("cgw:resolved:"+chat,["user:prompt-a","assistant:answer-a"])',CHAT)
 page.wait_for_function('document.querySelector("[data-turn-id=u]").hasAttribute("data-cgw-collapsed")')
 assert page.locator('[data-turn-id=u] [data-cgw-time-only]:not([hidden]),#actions [data-cgw-model-label]').count()==0
 page.evaluate('chat=>window.__set("cgw:resolved:"+chat,[])',CHAT)
 page.wait_for_function('!!document.querySelector("#actions [data-cgw-model-label]")')
 page.evaluate('window.__set("cgw:settings",{messageTimes:false})')
 page.wait_for_function('window.__inlineLabel(document.querySelector("#actions [data-cgw-model-label]"))==="GPT-6.2 ThinkingExtra High"')
 assert page.locator('[data-cgw-time-only]').count()==0
 assert labels(answer.locator('[data-cgw-meta-pill]'))==['GPT-6.2 Thinking','Extra High']
 page.evaluate('window.__set("cgw:settings",{messageTimes:true,modelLabels:false,messages:false,bookmarks:false,workpoints:false})')
 page.wait_for_function('window.__inlineLabel(document.querySelector("#actions [data-cgw-time-only]"))==="14 Nov 2023 · 23:13:50"')
 assert prompt.is_visible()
 assert labels(page.locator('#actions [data-cgw-meta-pill]'))==['14 Nov 2023 · 23:13:50']
 assert page.locator('[data-cgw-bar]:not([hidden])').count()==0
 print('PASS: collapse and restore, independent toggles, timestamp-only mode')
 page.evaluate('''()=>{window.__records.new={message:{id:'new-answer',author:{role:'assistant'},create_time:1719835260,status:'finished_successfully',metadata:{}}};document.querySelector('#turns').insertAdjacentHTML('beforeend','<article data-turn="assistant" data-turn-id="new"><div data-message-author-role="assistant" data-message-id="new-answer"><p>New answer</p></div></article>');}''')
 page.wait_for_function('window.__inlineLabel(document.querySelector("[data-turn-id=new] [data-cgw-time-only]"))==="1 Jul 2024 · 14:01:00"')
 calls=page.evaluate('window.__calls')
 page.evaluate('''()=>{const old=document.querySelector('[data-turn-id=new]');const fresh=old.cloneNode(true);fresh.querySelectorAll('[data-cgw-ui]').forEach(n=>n.remove());old.replaceWith(fresh);}''')
 page.wait_for_function('window.__inlineLabel(document.querySelector("[data-turn-id=new] [data-cgw-time-only]"))==="1 Jul 2024 · 14:01:00"')
 assert page.evaluate('window.__calls')==calls
 page.evaluate('document.querySelector("[data-turn-id=new] [data-cgw-time-only]").remove()')
 page.wait_for_function('!!document.querySelector("[data-turn-id=new] [data-cgw-time-only]")')
 assert not errors,errors
 print('PASS: new response refresh, remount and removed badge recovery; no page exceptions')
 browser.close()
