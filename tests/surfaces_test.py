"""Offline fixtures for signed-in keyless image galleries and separate task/transcript routes.
Image markup follows the dated live DOM description cited in README; Work/Codex DOM fixtures are synthetic.
"""
from pathlib import Path
from inline_labels import install, label, labels
from playwright.sync_api import sync_playwright
import os
ROOT=Path(__file__).resolve().parents[1]
A='11111111-1111-4111-8111-111111111111'; B='22222222-2222-4222-8222-222222222222'; TASK='task_e_fixture'
IMAGE='''<main><div data-app-action-timeline-scroll role="region"><div data-turn-key="mixed-turn">
<div data-chatgpt-search-unit-key="unit:0:user" data-chatgpt-search-message-ids='["user-image"]'><div data-user-message-bubble="true"><p>Generate a landscape.</p><img alt="User attachment"></div></div>
<div><h4 data-conversation-role="assistant">ChatGPT said:</h4><div id="image-unit" data-chatgpt-search-message-ids='["tool-image"]'><div data-testid="generated-image-gallery"><button data-testid="generated-image-preview"><img alt="Generated image 1" width="80" height="60"></button></div></div><div data-message-actions style="display:flex"><button aria-label="Copy response">Copy</button><button aria-label="Share">Share</button></div></div>
</div><div data-chatgpt-search-unit-key="unit:1:assistant" data-chatgpt-search-message-ids="text-answer"><div data-markdown-text-style><h2>Next steps</h2><p>Continue with ordinary text.</p></div></div></div></main>'''
WORK='''<main><ol data-conversation-transcript><li id="work-u" data-message-role="user"><button data-user-message-bubble="true"><p data-user-message-copy>Prepare the report.</p></button></li><li id="work-a" data-message-role="assistant"><div data-assistant-markdown><h2>Review the report</h2><p>Verify the report before submission.</p><h2>Next</h2><p>Submit later.</p></div><div data-message-actions style="display:flex"><button aria-label="Copy response">Copy</button><button aria-label="Share">Share</button></div></li></ol></main>'''
CLOUD='''<main><div data-codex-transcript><section id="cloud-prompt"><div class="whitespace-pre-wrap">Please implement the parser.</div></section><section id="cloud-answer"><div class="markdown"><h2>Results</h2><p>The <strong>parser</strong> works.</p></div><div data-message-actions style="display:flex"><button aria-label="Copy response">Copy</button><button aria-label="Share">Share</button></div></section><div data-testid="diff-panel"><p>Please implement the parser.</p></div><section data-role="assistant" data-item-id="explicit-item" data-model="gpt-6.1" data-effort="medium" data-created-at="2026-11-27T12:00:02Z"><div class="markdown"><p>A distinct Codex message.</p></div></section><section><div class="markdown"><p>Ambiguous text.</p></div></section><section><div class="markdown"><p>Ambiguous text.</p></div></section></div><form><textarea>Do not change this composer.</textarea><button type="submit">Send</button></form></main>'''
def msg(id,role='assistant',metadata=None,**extra):
 return {'message':{'id':id,'author':{'role':role},'metadata':metadata or {},'status':'finished_successfully','create_time':1796000000,'content':{'parts':['private fixture text']},**extra}}
image_records={'u':msg('user-image','user'),'call':msg('image-call',metadata={'model_slug':'gpt-6-2-thinking','thinking_effort':'max'},recipient='image_gen.text2im',content={'content_type':'code'}),'tool':{'parent':'call','message':{'id':'tool-image','author':{'role':'tool','name':'image_gen.text2im'},'metadata':{},'status':'finished_successfully','create_time':1796000001,'content':{'content_type':'multimodal_text','parts':[{'content_type':'image_asset_pointer','asset_pointer':'sediment://file_fake'}]}}},'text':msg('text-answer',metadata={'model_slug':'gpt-5-6-thinking','thinking_effort':'standard'})}
work_records={'u':msg('work-u','user'),'a':msg('work-a',metadata={'model_slug':'gpt-6-2-thinking','thinking_effort':'extended'})}
def turn(id, role, text, **extra):
 return {'id':id,'role':role,'turn_status':'completed','created_at':'2026-11-27T12:00:00Z',('input_items' if role=='user' else 'output_items'):[{'type':'message','role':role,'content':[{'content_type':'text','text':text}]}],**extra}
cloud_payload={'task_id':TASK,'turn_mapping':{'u':turn('cloud-u','user','Please implement the parser.'),'a':turn('cloud-a','assistant','## Results\nThe **parser** works.',model='gpt-6.2',reasoning_effort='high'),'ambiguous':turn('ambiguous-id','assistant','Ambiguous text.')}}
MOCK='''({a,b,task,image,work,cloud,url})=>{window.__fixtureUrl=url;window.__calls=[];window.__store={};const listeners=[];window.__set=(k,v)=>{const oldValue=__store[k];__store[k]=v;for(const f of listeners)f({[k]:{oldValue,newValue:v}},'local');};window.browser={storage:{local:{async get(k){return Object.fromEntries((Array.isArray(k)?k:[k]).map(key=>[key,__store[key]]));}},onChanged:{addListener(f){listeners.push(f);}}},runtime:{onMessage:{addListener(){}},async sendMessage(m){if(m.type==='take-handoff')return {ok:true,value:null};if(m.type==='diagnostics')return {ok:true,value:{version:'0.4.12',sessionStorage:true}};let id=CGW.sessionInfo(m.url)?.id;let key;let next;if(m.type==='bookmark'){key=CGW.bookmarksKey(id);next=CGW.updateBookmarks(__store[key],m.mode,m.record);}else if(m.type==='workpoint'){key=CGW.workpointKey(id);next=CGW.updateWorkpoint(__store[key],m.mode,m.value,m.expected);}else if(m.type==='resolve'||m.type==='complete-section'){key=m.type==='resolve'?CGW.resolvedKey(id):CGW.completedKey(id);next=CGW.updateResolved(__store[key],m.mode,m.keys);const wk=CGW.workpointKey(id);if(m.mode==='add')__set(wk,CGW.clearCompletedResume(__store[wk],m.type==='resolve'?next:[],m.type==='complete-section'?next:[]));}else return {ok:true,value:true};__set(key,next);return {ok:true,value:next};}}};window.fetch=async(url,opt)=>{__calls.push([url,opt.method]);if(opt.method!=='GET')throw Error('Unexpected mutation');if(url.endsWith('/api/auth/session'))return {ok:true,json:async()=>({accessToken:'fake'})};if(url.endsWith('/conversation/'+a))return {ok:true,json:async()=>({mapping:image})};if(url.endsWith('/conversation/'+b))return {ok:true,json:async()=>({mapping:work})};if(url.endsWith('/wham/tasks/'+task+'/turns'))return {ok:true,json:async()=>cloud};throw Error('Unexpected route');};}'''
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH','/usr/bin/chromium'),args=['--no-sandbox'])
 page=browser.new_page(viewport={'width':1100,'height':800});errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
 page.set_content('<!doctype html><html><body>'+IMAGE+'</body></html>')
 page.evaluate(MOCK,dict(a=A,b=B,task=TASK,image=image_records,work=work_records,cloud=cloud_payload,url='https://chatgpt.com/c/'+A))
 for f in ('diagnostics.js','core.js','dom.js','cleanup-core.js','cleanup-ui.js','bookmark-nav.js','model-labels.js','analysis-collapse.js','handoff.js','content.js'):
  s=(ROOT/'src'/f).read_text();page.add_script_tag(content=s.replace('location.href','window.__fixtureUrl') if f=='content.js' else s)
 page.add_style_tag(path=str(ROOT/'src/content.css'))
 install(page)
 def wait(expr):page.wait_for_function(expr,timeout=8000)
 wait('CGWDOM.turns().some(r=>r.key==="assistant:tool-image") && [...document.querySelectorAll("[data-cgw-meta-pill=model]")].some(x=>window.__inlineLabel(x)==="GPT-6.2 Thinking")')
 assert page.evaluate('CGWDOM.turns().map(r=>r.key)')==['user:unit:0:user','assistant:tool-image','assistant:unit:1:assistant'],page.evaluate('CGWDOM.turns().map(r=>r.key)')
 r=page.evaluate('''()=>{const r=CGWDOM.turns().find(r=>r.key==='assistant:tool-image');return {pills:[...r.shell.querySelectorAll('[data-cgw-meta-pill]')].map(n=>window.__inlineLabel(n)),title:r.shell.querySelector('[data-cgw-model-label]')?.title,bookmark:!!r.shell.querySelector('[data-cgw-bookmark]'),resume:!!r.shell.querySelector('[data-cgw-resume]')}}''')
 assert r['pills'][0:2]==['GPT-6.2 Thinking','Extra High'],r;assert 'orchestrating chat model' in r['title'];assert r['bookmark'] and r['resume']
 page.evaluate('''()=>{const r=CGWDOM.turns().find(r=>r.key==='assistant:tool-image');r.shell.querySelector('[data-cgw-bookmark]').click();}''')
 wait(f'__store["cgw:bookmarks:{A}"]?.[0]?.key==="assistant:tool-image"')
 page.evaluate('''()=>{const r=CGWDOM.turns().find(r=>r.key==='assistant:tool-image');r.shell.querySelector('[data-cgw-bar] button').click();}''')
 wait(f'__store["cgw:resolved:{A}"]?.includes("assistant:tool-image") && document.querySelector("[data-cgw-collapsed=head]")')
 assert page.locator('[data-testid="generated-image-gallery"]').is_hidden()
 assert page.evaluate('''()=>CGWDOM.turns().filter(r=>r.role==='assistant').some(r=>r.key==='assistant:unit:1:assistant')''')
 print('PASS: bare image-tool unit in mixed exchange has full controls, image metadata, bookmark, prompt-pair collapse and no false user-upload attribution',flush=True)
 page.evaluate('''({url,html})=>{__fixtureUrl=url;document.querySelector('main').outerHTML=html;}''',{'url':'https://chatgpt.com/work/c/'+B,'html':WORK})
 wait('window.__inlineLabel(document.querySelector("#work-a [data-cgw-meta-pill=model]"))==="GPT-6.2 Thinking"')
 assert page.locator('#work-u [data-cgw-meta-pill=time]').is_visible();assert label(page.locator('#work-a [data-cgw-meta-pill=effort]'))=='High'
 assert page.locator('#work-a [data-cgw-section-controls]').count()==2
 page.evaluate('''()=>document.querySelector('#work-a h2 [data-cgw-section-controls] button').click()''')
 wait(f'__store["cgw:completed:{B}"]?.length===1')
 assert page.locator('#work-a p').first.is_hidden();assert page.locator('#work-a p').last.is_visible();assert page.evaluate(f'!!__store["cgw:bookmarks:{A}"]')
 print('PASS: Work-style role-marked transcript, separate route, time pills, headings and completion persistence',flush=True)
 page.evaluate('''({url,html})=>{__fixtureUrl=url;document.querySelector('main').outerHTML=html;}''',{'url':'https://chatgpt.com/codex/cloud/tasks/'+TASK,'html':CLOUD})
 wait('CGWDOM.turns().some(r=>r.key==="assistant:cloud-a") && window.__inlineLabel(document.querySelector("#cloud-answer [data-cgw-meta-pill=model]"))==="GPT-6.2"')
 keys=page.evaluate('CGWDOM.turns().map(r=>r.key)');assert keys==['user:cloud-u','assistant:cloud-a','assistant:explicit-item'],keys
 assert page.locator('#cloud-prompt [data-cgw-meta-pill=time]').is_visible();assert label(page.locator('#cloud-answer [data-cgw-meta-pill=effort]'))=='High'
 assert label(page.locator('[data-item-id="explicit-item"] [data-cgw-meta-pill=model]'))=='GPT-6.1'
 assert page.locator('[data-testid="diff-panel"] [data-cgw-bar]').count()==0
 page.wait_for_timeout(350);assert page.evaluate('CGWDOM.turns().map(r=>r.key)')==keys
 page.evaluate('''()=>document.querySelector('#cloud-answer [data-cgw-resume]').click()''')
 wait(f'__store["cgw:workpoint:codex-task:{TASK}"]?.resume?.key==="assistant:cloud-a"')
 page.evaluate('''()=>document.querySelector('#cloud-answer [data-cgw-bar] button').click()''')
 wait(f'__store["cgw:resolved:codex-task:{TASK}"]?.includes("assistant:cloud-a")')
 assert page.locator('#cloud-answer .markdown').is_hidden();assert page.evaluate(f'__store["cgw:workpoint:codex-task:{TASK}"].resume===null');assert page.locator('textarea').first.input_value()=='Do not change this composer.'
 assert all(x[1]=='GET' for x in page.evaluate('__calls'));assert not errors,errors
 print('PASS: Codex task history and exact unique text fallback, explicit-ID page fallback, stable remount scans, duplicate/diff exclusion, resume clearing, no composer changes or write requests',flush=True)
 browser.close()
