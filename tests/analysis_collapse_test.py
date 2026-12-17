"""Offline integration test: native Analyzed disclosures and one-shot defaults."""
from pathlib import Path
import json
from playwright.sync_api import sync_playwright
ROOT=Path(__file__).resolve().parents[1]
CHAT='11111111-1111-4111-8111-111111111111'
HTML='''<!doctype html><html><body>
<form id="external-composer" onsubmit="window.__submitted=true;return false"><textarea></textarea></form>
<nav><button id="nav" aria-expanded="true">Analyzed</button></nav>
<main><div data-app-action-timeline-scroll role="region" id="timeline">
<div data-turn-key="modern" data-measured-turn>
 <div data-content-search-unit-key="q:0:user"><p>Prompt</p><button id="user" aria-expanded="true">Analyzed</button></div>
 <div class="tool-execution"><div><button type="button" id="modern" aria-expanded="true" aria-labelledby="modern-label" aria-controls="modern-code"><svg width="12" height="12"></svg></button><span id="modern-label">Analyzed</span></div><div id="modern-code"><pre>print(1)</pre></div></div>
 <div class="tool-execution"><button id="closed" aria-expanded="false" aria-controls="closed-code">Analyzed</button><div id="closed-code" hidden><pre>print(2)</pre></div></div>
 <div class="tool-execution"><button id="pending" aria-expanded="true" aria-controls="pending-code"><span>Analyzing</span></button><div id="pending-code"><pre>print(3)</pre></div></div>
 <div class="tool-execution"><div><button id="label-pending" aria-expanded="true" aria-labelledby="pending-label" aria-controls="label-code"><svg width="12" height="12"></svg></button><span id="pending-label">Analyzing</span></div><div id="label-code"><pre>print(4)</pre></div></div>
 <div class="tool-execution"><button id="radix" data-state="open" aria-controls="radix-code">Analyzed</button><div id="radix-code"><pre>print(5)</pre></div></div>
 <details id="native-details" open><summary id="summary">Analyzed</summary><pre>print(6)</pre></details>
 <div class="group/tool-message"><span class="block"><button id="legacy">Analyzed</button></span><div id="legacy-code" style="height:auto;overflow:hidden"><pre>print(7)</pre></div></div>
 <div class="tool-execution"><button id="bad" aria-expanded="true" aria-disabled="true">Analyzed</button></div>
 <div><button id="external-form-button" form="external-composer" aria-expanded="true">Analyzed</button></div>
 <div><button id="unknown">Analyzed</button><p>Not a disclosure.</p></div>
 <div><button id="menu" aria-expanded="true" aria-haspopup="menu">Analyzed</button></div>
 <div><button id="reasoning" aria-expanded="true">Worked for 15s</button></div>
 <div><button id="reasoning-local" aria-expanded="true" aria-controls="reasoning-content">Worked for 20s</button><div id="reasoning-content"><p>Summary of work</p></div></div>
 <details id="error-details" open><summary id="error-summary">Analysis error</summary><pre>error output</pre></details>
 <details id="other-details" open><summary id="other-summary">Fetching sources</summary><p>Source list</p></details>
 <div><button id="other-control" aria-expanded="true" aria-controls="other-content">Reading documents</button><div id="other-content">Tool output</div></div>
 <div><button id="text-change" aria-expanded="true">Executing<span>...</span></button></div>
 <div><button id="answer-toggle" aria-expanded="true" aria-controls="answer-unit">Analyzed</button></div>
 <div id="answer-unit" data-content-search-unit-key="a:0:assistant"><div class="markdown"><p>Analyzed the data.</p><details id="answer-details" open><summary>Analyzed</summary><pre>Example code.</pre></details><button id="answer-button" aria-expanded="true">Analyzed</button></div></div>
 <details id="after-answer" open><summary id="after-summary">Analyzed</summary><p>After answer</p></details>
</div>
<article data-turn="assistant" data-turn-id="legacy-answer"><div><span class="block"><button id="legacy2">Analyzed</button></span><div id="legacy2-code" style="height:auto;overflow:hidden"><pre>print(8)</pre></div></div><div data-message-author-role="assistant" data-message-id="answer2"><p>Done.</p></div></article>
<div data-turn-key="late"><div><button id="already-closed" aria-expanded="false" aria-controls="late-code">Analyzed</button><div id="late-code" hidden><pre>print(9)</pre></div></div></div>
</div><div data-app-action-timeline-scroll hidden><div data-turn-key="duplicate"><button id="hidden-copy" aria-expanded="true">Analyzed</button></div></div></main>
</body></html>'''
MOCK='''chat=>{
 window.__url='https://chatgpt.com/c/'+chat;window.__store={'cgw:settings':{collapseAnalyzed:false,modelLabels:false,messageTimes:false}};const listeners=[];
 window.__set=(key,value)=>{const oldValue=window.__store[key];window.__store[key]=value;for(const f of listeners)f({[key]:{oldValue,newValue:value}},'local');};
 window.browser={storage:{local:{async get(keys){return Object.fromEntries((Array.isArray(keys)?keys:[keys]).map(k=>[k,window.__store[k]]));}},onChanged:{addListener(f){listeners.push(f);}}},runtime:{onMessage:{addListener(){}},async sendMessage(){return {ok:true,value:true};}}};
 window.__clicks={};document.addEventListener('click',e=>{let b=e.target.closest('button,summary');if(!b||!b.id)return;window.__clicks[b.id]=(window.__clicks[b.id]||0)+1;if(b.matches('summary'))return;const exp=b.getAttribute('aria-expanded');if(exp!==null){const open=exp==='true';b.setAttribute('aria-expanded',String(!open));const panel=document.getElementById(b.getAttribute('aria-controls'));if(panel)panel.hidden=open;}else if(b.hasAttribute('data-state')){const open=b.getAttribute('data-state')==='open';b.setAttribute('data-state',open?'closed':'open');document.getElementById(b.getAttribute('aria-controls')).hidden=open;}else if(b.id.startsWith('legacy')){const panel=document.getElementById(b.id+'-code');panel.style.height=panel.style.height==='auto'?'0px':'auto';}});
}'''
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path='/usr/bin/chromium',args=['--no-sandbox'])
 page=browser.new_page();page.set_content(HTML);errors=[];page.on('pageerror',lambda e:errors.append(str(e)));page.evaluate(MOCK,CHAT)
 for f in json.loads((ROOT/'manifest.json').read_text())['content_scripts'][0]['js']:
  source=(ROOT/f).read_text()
  if f=='src/content.js':source=source.replace('location.href','window.__url')
  page.add_script_tag(content=source)
 page.add_style_tag(path=str(ROOT/'src/content.css'))
 page.wait_for_function('!!document.querySelector("#cgw-widget")')
 page.wait_for_timeout(200)
 assert page.evaluate('window.__clicks')=={},page.evaluate('window.__clicks')
 print('PASS: saved disabled preference is respected before any automatic clicks')
 page.evaluate('window.__set("cgw:settings",{collapseAnalyzed:true,modelLabels:false,messageTimes:false})')
 page.wait_for_function('document.querySelector("#modern").getAttribute("aria-expanded")==="false" && !document.querySelector("#native-details").open && document.querySelector("#legacy2-code").style.height==="0px"')
 for selector in ('#modern-code','#radix-code','#legacy-code','#legacy2-code'):
  assert page.locator(selector).evaluate('n=>n.getBoundingClientRect().height<1 || n.hidden'),selector
 clicks=page.evaluate('window.__clicks')
 assert clicks=={'modern':1,'pending':1,'label-pending':1,'radix':1,'summary':1,'legacy':1,'legacy2':1,'reasoning-local':1,'error-summary':1,'other-summary':1,'other-control':1},clicks
 assert page.locator('#answer-details').get_attribute('open') is not None
 assert page.evaluate('!window.__submitted')
 for selector in ('#nav','#user','#bad','#menu','#reasoning','#answer-button','#hidden-copy','#external-form-button','#answer-toggle','#text-change'):
  assert page.locator(selector).get_attribute('aria-expanded')=='true',selector
 assert page.locator('#after-answer').evaluate('n=>n.open')
 assert page.locator('#error-details').evaluate('n=>!n.open') and page.locator('#other-details').evaluate('n=>!n.open')
 print('PASS: closes pre-response active/error/tool/reasoning disclosures across ARIA, Radix, details and legacy variants; leaves answer/after-answer, user, menu, unverified and hidden controls untouched')
 page.locator('#modern').click();page.locator('#summary').click();page.locator('#closed').click();page.locator('#legacy').click()
 page.evaluate('''()=>{const turn=document.querySelector('[data-turn-key=late]');turn.insertAdjacentHTML('beforeend','<button id="unmounted-manual" aria-expanded="false" aria-controls="unmounted-panel">Tool output</button>');document.querySelector('#unmounted-manual').addEventListener('click',()=>{if(!document.querySelector('#unmounted-panel'))turn.insertAdjacentHTML('beforeend','<div id="unmounted-panel">Output mounted on click</div>')});}''')
 page.locator('#unmounted-manual').click()
 page.evaluate('document.querySelector("#timeline").append(document.createElement("div"))');page.wait_for_timeout(250)
 assert page.locator('#unmounted-manual').get_attribute('aria-expanded')=='true'
 assert page.locator('#modern').get_attribute('aria-expanded')=='true'
 assert page.locator('#closed').get_attribute('aria-expanded')=='true'
 assert page.locator('#native-details').get_attribute('open') is not None
 assert page.locator('#legacy-code').evaluate('n=>n.style.height')=='auto'
 print('PASS: manual reopening, including a previously closed disclosure, is respected on subsequent scans')
 # Text-only completion while another task is still thinking.
 page.evaluate('''()=>{document.querySelector('#pending span').firstChild.nodeValue='Analyzed';document.querySelector('#pending-label').firstChild.nodeValue='Analyzed';document.querySelector('#text-change').firstChild.nodeValue='Analysis error';document.querySelector('#text-change span').firstChild.nodeValue='';}''')
 page.wait_for_function('document.querySelector("#pending").getAttribute("aria-expanded")==="false" && document.querySelector("#label-pending").getAttribute("aria-expanded")==="false" && document.querySelector("#text-change").getAttribute("aria-expanded")==="false"')
 page.evaluate('''()=>{document.querySelector('#already-closed').setAttribute('aria-expanded','true');document.querySelector('#late-code').hidden=false;}''')
 page.wait_for_function('document.querySelector("#already-closed").getAttribute("aria-expanded")==="false"')
 page.evaluate('''()=>document.querySelector('[data-turn-key=late]').insertAdjacentHTML('beforeend','<details id="new-block" open><summary id="new-summary">Analyzed</summary><pre>print(10)</pre></details>')''')
 page.wait_for_function('!document.querySelector("#new-block").open')
 print('PASS: text-only completion, late expansion and dynamically mounted blocks collapse independently')
 # A reused control on a different turn is considered new; a broken
 # toggle is attempted only once even if other page mutations follow.
 page.evaluate('''()=>{const n=document.querySelector('[data-turn-key=modern]');n.setAttribute('data-turn-key','new-turn');n.querySelector('#answer-unit').insertAdjacentHTML('beforebegin','<button id="unresponsive" aria-expanded="true" type="button">Analyzed</button>');document.querySelector('#unresponsive').addEventListener('click',e=>{window.__broken=(window.__broken||0)+1;e.stopPropagation();});}''')
 page.wait_for_function('window.__broken===1 && document.querySelector("#modern").getAttribute("aria-expanded")==="false"')
 page.evaluate('document.querySelector("#timeline").append(document.createElement("p"))');page.wait_for_timeout(300)
 assert page.evaluate('window.__broken')==1
 assert page.locator('#unresponsive').get_attribute('aria-expanded')=='true'
 print('PASS: reused turn identity resets default; unresponsive controls cannot trigger a repeated click loop')
 page.evaluate('window.__set("cgw:settings",{collapseAnalyzed:false,modelLabels:false,messageTimes:false})');page.wait_for_timeout(150)
 page.evaluate('''()=>document.querySelector('[data-turn-key=late]').insertAdjacentHTML('beforeend','<details id="disabled-new" open><summary id="disabled-summary">Analyzed</summary><pre>print(11)</pre></details>')''');page.wait_for_timeout(250)
 assert page.locator('#disabled-new').get_attribute('open') is not None
 assert not errors,errors
 print('PASS: live opt-out stops automation and no page exceptions')
 browser.close()
