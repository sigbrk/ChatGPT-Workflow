"""Offline compatibility fixture: current identifiers, page-context fetch, no redundant response ID."""
from pathlib import Path
from inline_labels import install, label, labels
from playwright.sync_api import sync_playwright
ROOT=Path(__file__).resolve().parents[1]
CHAT='11111111-1111-4111-8111-111111111111'
HTML='''<main><div data-app-action-timeline-scroll role="region">
<div data-turn-key="prompt-a"><div data-content-search-unit-key="fallback-turn-0:0:user"><div data-user-message-bubble="true">Prompt</div></div><div data-content-search-unit-key="fallback-turn-0:1:assistant"><div data-response-body><div data-dil-source-message-id="answer-a"><div data-dil-response data-dil-message-id="render-only"><p>Answer A</p></div></div></div></div></div>
<div data-turn-key="prompt-b"><div data-content-search-unit-key="fallback-turn-1:0:user"><div data-user-message-bubble="true">Prompt</div></div><div data-content-search-unit-key="fallback-turn-1:1:assistant" data-chatgpt-search-message-ids='["thought-b","answer-b"]'><div data-response-body><p>Answer B</p></div></div></div>
<div data-turn-key="prompt-c"><div data-content-search-unit-key="fallback-turn-2:0:user"><div data-user-message-bubble="true">Prompt</div></div><div data-chatgpt-search-unit-key="fallback-turn-2:1:assistant" data-chatgpt-search-message-ids="answer-c answer-c"><div data-content-search-unit-key="fallback-turn-2:1:assistant"><div data-chatgpt-selection-message-id="answer-c"><p>Answer C</p></div></div></div></div>
</div></main>'''
# Dedicated unit identities intentionally differ from server message IDs.
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path='/usr/bin/chromium',args=['--no-sandbox']);page=browser.new_page();page.set_content(HTML);errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
 page.evaluate('''chat=>{window.__url='https://chatgpt.com/c/'+chat;window.__calls=[];window.__privileged=0;window.__deny=false;window.fetch=async()=>{window.__privileged++;throw Error('privileged fetch wrong context');};Object.defineProperty(window,'content',{value:{fetch:async(url,opts)=>{window.__calls.push(url.endsWith('/session')?'session':'history');if(opts.method!=='GET')throw Error('Not GET');if(url.endsWith('/session'))return {ok:true,status:200,json:async()=>({access_token:'SECRET_TOKEN',account_id:'PRIVATE_ACCOUNT'})};if(window.__deny)return {ok:false,status:403};if(!url.endsWith('/conversation/'+chat)||opts.headers.Authorization!=='Bearer SECRET_TOKEN')throw Error('wrong route/auth');const msg=(id,meta,type='text')=>({message:{id,author:{role:'assistant'},metadata:meta,status:'finished_successfully',content:{content_type:type,parts:['PRIVATE_TEXT']}}});return {ok:true,status:200,json:async()=>({mapping:{a:msg('answer-a',{model_slug:'gpt-6-2-thinking',thinking_effort:'extended'}),b:msg('answer-b',{model_slug:'gpt-5-6-thinking',turn_exchange_id:'exchange-b'}),thought:msg('thought-b',{model_slug:'gpt-5-6-thinking',thinking_effort:'max',turn_exchange_id:'exchange-b'},'thoughts'),c:msg('answer-c',{model_slug:'gpt-6-2-instant'})}})};}}});window.browser={storage:{local:{async get(){return {'cgw:settings':{messageTimes:false}}; }},onChanged:{addListener(){}}},runtime:{onMessage:{addListener(){}},async sendMessage(msg){return {ok:true,value:msg.type==='diagnostics'?{version:'0.4.2',sessionStorage:true}:true};}}};}''',CHAT)
 for f in ('diagnostics.js','core.js','dom.js','cleanup-core.js','cleanup-ui.js','bookmark-nav.js','model-labels.js','analysis-collapse.js','handoff.js','content.js'):
  source=(ROOT/'src'/f).read_text()
  if f=='model-labels.js':source=source.replace('interval=8000','interval=900')
  if f=='content.js':source=source.replace('location.href','window.__url')
  page.add_script_tag(content=source)
 page.add_style_tag(path=str(ROOT/'src/content.css'))
 install(page)
 page.wait_for_function('''()=>[...document.querySelectorAll('[data-cgw-model-label]:not([hidden])')].some(n=>window.__inlineLabel(n)==='GPT-6.2 ThinkingHigh')''')
 observed=labels(page.locator('[data-cgw-model-label]:not([hidden])'));assert observed==['GPT-6.2 ThinkingHigh','GPT-5.6 ThinkingExtra High','GPT-6.2 Instanteffort unknown'],observed
 assert page.evaluate('window.__privileged')==0
 assert page.evaluate('window.__calls')==['session','history']
 print('PASS: Firefox page-context transport fixture, singular-only endpoint without ID, DIL/JSON/selection IDs, same-exchange effort')
 # Open diagnostics using real UI controls. Clipboard fails in about:blank, so fallback textarea is populated.
 page.get_by_role('button',name='Workflow',exact=True).click();page.locator('#cgw-widget').get_by_text('More',exact=True).click();page.locator('#cgw-widget').get_by_text('Diagnostics',exact=True).click();page.get_by_role('button',name='Copy model report').click()
 report=page.locator('#cgw-widget textarea.report').input_value();assert '"matchedWithModel": 3' in report,report
 for secret in ['PRIVATE_TEXT','SECRET_TOKEN','PRIVATE_ACCOUNT','answer-a',CHAT]:assert secret not in report
 page.evaluate('window.__deny=true');page.get_by_role('button',name='Refresh model labels').click();page.wait_for_function('document.querySelector("#cgw-widget").shadowRoot.textContent.includes("HTTP 403")');page.get_by_role('button',name='Copy model report').click();report=page.locator('#cgw-widget textarea.report').input_value();assert '"status": 403' in report and '"blocked": true' in report,report
 assert not errors,errors
 print('PASS: diagnostic panel reports match counts and HTTP failure without credentials, IDs or message text')
 browser.close()
