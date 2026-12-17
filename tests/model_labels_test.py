"""Offline browser fixture for per-message model labels and historical metadata.
Uses an about:blank fixture and a mocked same-origin fetch client.
"""
from pathlib import Path
from inline_labels import install, label, labels
import json
from playwright.sync_api import sync_playwright
ROOT=Path(__file__).resolve().parents[1]
CHAT='11111111-1111-4111-8111-111111111111'
HTML='''<!doctype html><html><body><main><div id="turns">
<article data-turn="user" data-turn-id="turn-u"><div data-message-author-role="user" data-message-id="prompt"><p>Task</p></div></article>
<article data-turn="assistant" data-turn-id="turn-a"><div data-message-author-role="assistant" data-message-id="answer-a" data-message-model-slug="gpt-4o"><p>First answer</p></div></article>
<div data-turn-key="turn-new"><div data-chatgpt-search-unit-key="search:1:assistant" data-chatgpt-search-message-ids="answer-b answer-b"><div data-content-search-unit-key="search:1:assistant"><p>Second answer</p></div></div></div>
<article data-turn="assistant" data-turn-id="turn-c"><div data-message-author-role="assistant" data-message-id="answer-c" data-message-model-slug="gpt-4o-mini"><p>Third answer</p></div></article>
</div></main></body></html>'''
MOCK='''(() => {
 const data=window.__store={'cgw:settings':{messageTimes:false}},listeners=[];
 window.__set=(key,value)=>{const oldValue=data[key];data[key]=value;for(const f of listeners)f({[key]:{oldValue,newValue:value}},'local');};
 window.browser={storage:{local:{async get(k){return Object.fromEntries((Array.isArray(k)?k:[k]).map(key=>[key,data[key]]));}},onChanged:{addListener(f){listeners.push(f);}}},runtime:{onMessage:{addListener(){}},async sendMessage(msg){if(msg.type==='diagnostics')return {ok:true,value:{version:'0.4.2',sessionStorage:true}};return {ok:true,value:true};}}};
})();'''
def msg(mid,meta,status='finished_successfully'):
 return {'message':{'id':mid,'author':{'role':'assistant'},'metadata':meta,'status':status,'content':{'parts':['PRIVATE_BODY']}}}
records={
 'a':msg('answer-a',{'resolved_model_slug':'gpt-6-2-thinking','model_slug':'gpt-6-thinking','default_model_slug':'gpt-6-2-thinking','thinking_effort':'extended'}),
 'b':msg('answer-b',{'model_slug':'gpt-5-6-thinking','thinking_effort':'max'}),
 'c':msg('answer-c',{})
}
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path='/usr/bin/chromium',args=['--no-sandbox'])
 page=browser.new_page(viewport={'width':1100,'height':800});errors=[];calls=[];page.on('pageerror',lambda e:errors.append(str(e)))
 page.set_content(HTML)
 page.evaluate(MOCK)
 page.evaluate('''({chat,records})=>{window.__fixtureUrl='https://chatgpt.com/c/'+chat;window.__records=records;window.__calls=[];window.fetch=async (url,opts)=>{if(opts.method!=='GET')throw Error('Mutation not allowed');if(url==='https://chatgpt.com/api/auth/session'){window.__calls.push('session');return {ok:true,json:async()=>({accessToken:'mock-secret',user:{id:'test'},account:{id:'account'}})};}if(url==='https://chatgpt.com/backend-api/conversation/'+chat && opts.headers.Authorization==='Bearer mock-secret'){window.__calls.push('history');return {ok:true,json:async()=>({conversation_id:chat,mapping:window.__records})};}throw Error('Unexpected request');};}''',{'chat':CHAT,'records':records})
 for f in ('diagnostics.js','core.js','dom.js','cleanup-core.js','cleanup-ui.js','bookmark-nav.js','model-labels.js','analysis-collapse.js','handoff.js','content.js'):
  source=(ROOT/'src'/f).read_text()
  # Use shorter scheduling in test only, so refresh and retry tests remain fast.
  if f=='model-labels.js':source=source.replace('interval=8000','interval=900')
  if f=='content.js':source=source.replace('location.href','window.__fixtureUrl')
  page.add_script_tag(content=source)
 page.add_style_tag(path=str(ROOT/'src/content.css'))
 install(page)
 page.wait_for_function('window.__inlineLabel(document.querySelector("[data-turn-id=turn-a] [data-cgw-model-label]"))==="GPT-6.2 ThinkingHigh"')
 assert labels(page.locator('[data-turn-key=turn-new] [data-cgw-model-label]').locator('[data-cgw-meta-pill]'))==['GPT-5.6 Thinking','Extra High']
 assert labels(page.locator('[data-turn-id=turn-c] [data-cgw-model-label]').locator('[data-cgw-meta-pill]'))==['GPT-4o Mini','effort unknown']
 assert 'Conversation metadata' in page.locator('[data-turn-id=turn-a] [data-cgw-model-label]').get_attribute('title')
 assert 'Page attribute' in page.locator('[data-turn-id=turn-c] [data-cgw-model-label]').get_attribute('title')
 assert page.locator('[data-turn-id=turn-u] [data-cgw-model-label]').is_hidden()
 assert page.evaluate('window.__calls')==['session','history'],page.evaluate('window.__calls')
 print('PASS: old and current message layouts, duplicate explicit search IDs, server model priority, effort levels, page fallback, no user labels; GET only')
 page.evaluate('''()=>{const node=document.querySelector('[data-turn-key=turn-new]');const parent=node.parentNode;const copy=node.cloneNode(true);copy.querySelectorAll("[data-cgw-ui]").forEach(n=>n.remove());node.remove();parent.append(copy);}''')
 page.wait_for_function('window.__inlineLabel(document.querySelector("[data-turn-key=turn-new] [data-cgw-model-label]"))==="GPT-5.6 ThinkingExtra High"')
 page.wait_for_timeout(1100);assert page.evaluate('window.__calls')==['session','history'],page.evaluate('window.__calls')
 page.evaluate('(rec)=>window.__records.d=rec',msg('answer-d',{'model_slug':'gpt-6-2-thinking','thinking_effort':'standard'}))
 page.evaluate('''()=>{document.querySelector('#turns').insertAdjacentHTML('beforeend','<article data-turn="assistant" data-turn-id="turn-d"><div data-message-author-role="assistant" data-message-id="answer-d"><p>New answer</p></div></article>')}''')
 page.wait_for_function('window.__inlineLabel(document.querySelector("[data-turn-id=turn-d] [data-cgw-model-label]"))==="GPT-6.2 ThinkingMedium"')
 assert page.evaluate('window.__calls')==['session','history','session','history'],page.evaluate('window.__calls')
 print('PASS: newly generated response refreshes per-message metadata; virtual remount does not re-fetch historical data')
 page.evaluate(f'window.__set("cgw:resolved:{CHAT}",["assistant:answer-a"])')
 page.wait_for_function('document.querySelector("[data-turn-id=turn-a]").hasAttribute("data-cgw-collapsed")')
 assert page.locator('[data-turn-id=turn-a] [data-cgw-model-label]').is_hidden()
 page.evaluate('window.__set("cgw:settings",{modelLabels:false,messageTimes:false})')
 page.wait_for_function('document.querySelectorAll("[data-cgw-model-label]:not([hidden])").length===0')
 assert page.locator('[data-turn-id=turn-c] [data-cgw-bookmark]').is_visible()
 page.evaluate('window.__set("cgw:settings",{modelLabels:true,messageTimes:false,messages:false,bookmarks:false,workpoints:false,sections:false,branches:false})')
 page.wait_for_function('window.__inlineLabel(document.querySelector("[data-turn-id=turn-a] [data-cgw-model-label]:not([hidden])"))==="GPT-6.2 ThinkingHigh" && document.querySelector("[data-turn-id=turn-u] [data-cgw-bar]")?.hidden')
 assert page.locator('[data-turn-id=turn-u] [data-cgw-bar]').is_hidden()
 assert page.locator('[data-turn-id=turn-a] [data-cgw-model-label]').is_visible()
 assert page.locator('[data-turn-id=turn-a] [data-cgw-bookmark]').is_hidden()
 assert not errors,errors
 print('PASS: collapsed message suppresses label; independent feature toggle and model-only mode; no page exceptions')
 browser.close()
