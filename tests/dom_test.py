"""Optional synthetic browser smoke tests; requires Python Playwright + Chromium.
Never contacts ChatGPT: about:blank fixture and a test-only URL getter.
"""
import os
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
HTML = '''<!doctype html><html><head><title>Original</title></head><body>
<nav><button data-testid="create-new-chat-button" id="new">New chat</button>
<a href="/c/other" id="chat">Another chat</a>
<a href="/c/nested" id="nested">A chat<button id="menu">Menu</button></a>
<a href="https://example.org" id="external">External</a></nav>
<main id="turns">
<article data-turn="user" data-turn-id="turn-u" data-testid="conversation-turn-2"><div data-message-author-role="user" data-message-id="user-a"><p>Task A</p></div></article>
<section data-turn="assistant" data-turn-id="turn-a"><div data-message-author-role="assistant" data-message-id="answer-b"><p>Troubleshooting</p></div><button aria-label="More actions">More</button></section>
<div data-turn-key="turn-c"><div data-content-search-unit-key="message-c:0:user"><div data-user-message-bubble="true"><p>Follow-up</p></div></div></div>
<div data-turn-key="turn-d"><div data-content-search-unit-key="message-d:0:assistant"><div><p>Back to task</p></div></div></div>
<article data-testid="conversation-turn-9"><div data-message-author-role="assistant"><p>No stable ID</p></div></article>
</main><div role="menu"><button role="menuitem" id="branch">Branch in new chat</button></div></body></html>'''
MOCK = '''(() => {
  const data = window.__store = {};
  window.__log = []; window.__native = [];
  const listeners = [];
  const incoming = [];
  window.__contentHealth = () => Promise.all(incoming.map(f => f({type:"cgw-content-health"}))).then(r => r.find(Boolean));
  function set(key, v) {
    const oldValue = data[key]; data[key] = v;
    for(const f of listeners) f({[key]:{oldValue,newValue:v}},'local');
  }
  window.__set = set;
  window.browser = { storage:{local:{async get(k){return Object.fromEntries((Array.isArray(k)?k:[k]).map(key=>[key,data[key]]));}},onChanged:{addListener(f){listeners.push(f);}}},runtime:{onMessage:{addListener(f){incoming.push(f);}},async sendMessage(msg){
    window.__log.push(msg);
    if(msg.type==='diagnostics') return {ok:true,value:{version:"0.4.0",sessionStorage:true}};
    if(msg.type==='bookmark') {
      const key='cgw:bookmarks:'+new URL(msg.url).pathname.split('/').pop();
      const next=CGW.updateBookmarks(data[key],msg.mode,msg.record);
      set(key,next); return {ok:true,value:next};
    }
    if(msg.type==='resolve'||msg.type==='complete-section') {
      const id = new URL(msg.url).pathname.split('/').pop(), key=(msg.type==='resolve'?'cgw:resolved:':'cgw:completed:')+id;
      const next = new Set(data[key]||[]);
      if(msg.mode==='clear') next.clear(); else for(const m of msg.keys) msg.mode==='add'?next.add(m):next.delete(m);
      set(key,[...next]); return {ok:true,value:[...next]};
    }
    return {ok:true,value:true};
  }}};
  document.addEventListener('click',e=>{const n=e.target.closest('a,button'); if(n?.id) {window.__native.push(n.id); e.preventDefault();}});
})();'''

def wait(page, expr):
    page.wait_for_function(expr, timeout=5000)

ORIGIN = 'https://chatgpt.com'

with sync_playwright() as p:
    binary = os.environ.get('CHROMIUM_PATH')
    if not binary and Path('/usr/bin/chromium').exists(): binary = '/usr/bin/chromium'
    browser = p.chromium.launch(executable_path=binary, args=['--no-sandbox'])
    page = browser.new_page(viewport={'width': 1150, 'height': 800})
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.set_content(HTML)
    page.evaluate("window.__fixtureUrl = 'https://chatgpt.com/c/main-id'")
    page.evaluate(MOCK)
    for f in ('diagnostics.js', 'core.js', 'dom.js', 'bookmark-nav.js', 'model-labels.js', 'analysis-collapse.js', 'handoff.js', 'content.js'):
        source = (ROOT / 'src' / f).read_text()
        page.add_script_tag(content=source.replace('location.href', 'window.__fixtureUrl') if f == 'content.js' else source)
    page.add_style_tag(path=str(ROOT / 'src/content.css'))
    wait(page, 'document.querySelectorAll("[data-cgw-bar]").length===4')
    assert page.locator('[data-cgw-turn]').count() == 4
    wait(page, 'CGW_BOOT.status.stage === "running" && CGW_BOOT.status.background === "ready"')
    assert page.evaluate('window.__contentHealth()')['rows'] == 4
    assert page.locator('#cgw-startup-status').count() == 0
    print('PASS: independent page health probe and background handshake')
    # Top-right launcher: preserve native header and composer buttons and keep
    # the launcher stationary when opening the scrollable panel below it.
    page.evaluate("""document.body.insertAdjacentHTML('beforeend', '<button id="fixture-header" style="position:fixed;top:8px;right:16px;height:40px">Share</button><button id="fixture-composer" style="position:fixed;bottom:16px;right:16px;height:40px">Send</button>');""")
    widget = page.locator('#cgw-widget')
    launcher = widget.get_by_role('button', name='Workflow', exact=True)
    b = launcher.bounding_box()
    assert abs(b['y'] - 72) < 1 and abs(b['x'] + b['width'] - (1150 - 16)) < 1, b
    launcher.click()
    panel = widget.locator('.panel')
    pb = panel.bounding_box()
    assert launcher.bounding_box() == b, 'Launcher moved when opening panel'
    assert pb['y'] >= b['y'] + b['height'] and pb['y'] + pb['height'] <= 800 - 16, pb
    page.get_by_role('button',name='Close',exact=True).click()
    page.locator('#fixture-header').click()
    page.locator('#fixture-composer').click()
    assert page.evaluate('window.__native.includes("fixture-header") && window.__native.includes("fixture-composer")')
    page.set_viewport_size({'width': 320, 'height': 400})
    launcher.click()
    pb = panel.bounding_box()
    assert pb['x'] >= 0 and pb['x'] + pb['width'] <= 320 and pb['y'] + pb['height'] <= 400 - 16, pb
    page.get_by_role('button',name='Close',exact=True).click()
    page.set_viewport_size({'width': 1150, 'height': 800})
    page.evaluate('document.querySelector("#fixture-header").remove(); document.querySelector("#fixture-composer").remove()')
    print('PASS: top-right launcher, downward panel, native buttons and narrow viewport')
    # Normal click is still passed to site; modified click is intercepted once.
    page.locator('#new').click()
    page.locator('#new').click(modifiers=['Meta'])
    page.locator('#chat').click(button='middle')
    page.locator('#chat').click(modifiers=['Control','Shift'])
    page.locator('#menu').click(modifiers=['Control'])
    page.locator('#external').click(modifiers=['Control'])
    opens = page.evaluate('window.__log.filter(m=>m.type==="open")')
    assert [(o['url'],o['active']) for o in opens] == [(ORIGIN+'/',False),(ORIGIN+'/c/other',False),(ORIGIN+'/c/other',True)], opens
    assert page.evaluate('window.__native.includes("new") && window.__native.includes("menu") && window.__native.includes("external")')
    print('PASS: modified click, normal click, nested menu, external link')
    bars = page.locator('[data-cgw-bar]')
    bars.nth(1).get_by_role('button',name='Start range').click()
    bars.nth(2).get_by_role('button',name='Resolve to here').click(modifiers=['Shift'])
    wait(page,'document.querySelectorAll("[data-cgw-collapsed]").length===2')
    assert page.locator('[data-cgw-collapsed="head"]').locator('[data-cgw-inline-label=\"2 resolved messages\"]').count()==1
    assert page.locator('[data-cgw-collapsed="tail"]').is_hidden()
    assert page.evaluate('window.__store["cgw:resolved:main-id"].length===2')
    launcher = page.locator('#cgw-widget').get_by_role('button', name='Workflow', exact=True)
    launcher.click()
    page.get_by_role('button',name='Show resolved').click()
    wait(page, 'document.querySelectorAll("[data-cgw-collapsed]").length===0')
    assert page.evaluate('window.__store["cgw:resolved:main-id"].length===2')
    page.get_by_role('button',name='Collapse resolved').click()
    wait(page, 'document.querySelectorAll("[data-cgw-collapsed]").length===2')
    page.get_by_role('button',name='Close', exact=True).click()
    print('PASS: resolve range, compact group, temporary reveal')
    # DOM virtualization: remove and remount an already-resolved message.
    page.evaluate('window.__detached = document.querySelector("[data-turn-id=turn-a]"); window.__detached.remove()')
    wait(page,'document.querySelectorAll("[data-cgw-bar]").length===3')
    page.evaluate('document.querySelector("[data-turn-key=turn-c]").before(window.__detached)')
    wait(page,'document.querySelectorAll("[data-cgw-collapsed]").length===2')
    # Route changes isolate state; returning reapplies marks. Use SPA history.
    page.evaluate('window.__fixtureUrl="https://chatgpt.com/c/other-id"')
    wait(page,'document.querySelectorAll("[data-cgw-collapsed]").length===0')
    page.evaluate('window.__fixtureUrl="https://chatgpt.com/c/main-id"')
    wait(page,'document.querySelectorAll("[data-cgw-collapsed]").length===2')
    page.locator('[data-cgw-collapsed="head"]').get_by_role('button',name='Restore').click()
    wait(page,'document.querySelectorAll("[data-cgw-collapsed]").length===0')
    assert page.evaluate('window.__store["cgw:resolved:main-id"].length===0')
    print('PASS: remount, SPA navigation, persisted resolution, group restore')
    page.get_by_role('button',name='More actions').click()
    page.locator('#branch').click()
    assert page.evaluate('window.__log.find(m=>m.type==="branch-intent").point') == 'assistant:answer-b'
    page.evaluate('window.__set("cgw:tree",{"main-id":{id:"main-id",url:"https://chatgpt.com/c/main-id",title:"Original"},"child-id":{id:"child-id",url:"https://chatgpt.com/c/child-id",title:"Branch",parent:"main-id"}})'.replace('https://chatgpt.com', ORIGIN))
    page.locator('#cgw-widget').get_by_role('button',name='Workflow').click()
    page.locator('#cgw-widget summary').filter(has_text='More').click()
    page.get_by_role('link', name='Branch', exact=True).click()
    assert page.evaluate('window.__log.filter(m=>m.type==="open").at(-1).url') == ORIGIN+'/c/child-id'
    page.evaluate('window.__set("cgw:settings",{messages:false,bookmarks:false,workpoints:false,modelLabels:false,messageTimes:false,sections:false,branches:false,newTabs:false})')
    wait(page,'document.querySelectorAll("[data-cgw-bar]").length===0 && document.querySelector("#cgw-widget").hidden')
    print('PASS: branch action, tree navigation, disabling features')
    assert not errors, errors
    page.evaluate('window.__set("cgw:settings",{messages:true,sections:true,branches:true,newTabs:true}); window.__fixtureUrl="https://chatgpt.com/"')
    wait(page, 'CGW_BOOT.status.conversation === false && !document.querySelector("#cgw-widget").hidden')
    assert page.evaluate('window.__contentHealth()')['rows'] == 0
    if not page.get_by_text('Open a conversation to use message and tree controls.',exact=True).is_visible():
        page.locator('#cgw-widget').get_by_role('button',name='Workflow',exact=True).click()
    assert page.get_by_text('Open a conversation to use message and tree controls.',exact=True).is_visible()
    print('PASS: workflow visible on home page')
    broken = browser.new_page()
    broken.set_content('<html><body>Fixture without main scripts</body></html>')
    broken.evaluate(MOCK)
    broken.add_script_tag(path=str(ROOT/'src/diagnostics.js'))
    broken.wait_for_function('CGW_BOOT.status.stage === "startup incomplete"', timeout=6000)
    assert broken.get_by_text('Workflow · startup incomplete.',exact=False).is_visible()
    print('PASS: startup failure remains visible when main script never starts')
    # Section fixture with semantic heading levels, nested wrapper boundaries,
    # tables, code blocks, duplicate headings, and both supported message layouts.
    sections = browser.new_page(viewport={'width': 1150, 'height': 900})
    section_errors = []
    sections.on('pageerror', lambda e: section_errors.append(str(e)))
    sections.set_content('''<!doctype html><html><body><main>
      <article id="example" data-turn="assistant" data-turn-id="section-turn">
        <div data-message-author-role="assistant" data-message-id="section-answer">
          <div class="markdown prose">
            <p id="intro">All required files are now available.</p>
            <table id="intro-table"><tr><td>Reference archive</td><td>Downloaded</td></tr></table>
            <h2 id="step1"><strong>1. Extract the GRCh38 variant catalogue</strong></h2>
            <p id="explanation">We only need the reference variant labels.</p>
            <div id="extract-code"><pre><code>mkdir -p reference/grch38
caffeinate -i tar -xf archive.tar.zst</code></pre></div>
            <blockquote id="quotation"><h2>Quoted heading</h2><p>Not a section boundary.</p></blockquote>
            <div id="wrapper">
              <p id="retain">Retain the original archive.</p>
              <h2 id="step2">2. Run the LDL genotype recovery pilot</h2>
              <p id="pilot">Save the script in Downloads, then run.</p>
              <h3 id="substep">Quality checks</h3><ul id="checks"><li>Verify allele identities</li><li>Preserve missing genotypes</li></ul>
            </div>
            <h2 id="step3">3. Resource estimates</h2><table id="estimates"><tr><td>Runtime</td><td>5–20 minutes</td></tr></table>
            <h2 id="step4">4. Upload the QC report</h2><pre id="qc"><code>genotypes/ldl_pilot_v1/qc.json</code></pre><p id="final-note">No need to upload the generated VCFs.</p>
          </div>
        </div><button id="native-copy" aria-label="Copy message">Copy</button>
      </article>
      <div id="new-layout" data-turn-key="section-new"><div data-content-search-unit-key="new-answer:0:assistant"><div>
        <h2 id="duplicate-a">Results</h2><p id="result-a">First result</p>
        <h2 id="duplicate-b">Results</h2><p id="result-b">Second result</p>
        <h2 id="empty-heading">No content</h2>
      </div></div></div>
      <article data-turn="user" data-turn-id="user-section"><div data-message-author-role="user" data-message-id="user-section-id"><div class="markdown"><h2 id="user-heading">User heading</h2><p>Do not add controls.</p></div></div></article>
    </main></body></html>''')
    sections.evaluate("window.__fixtureUrl = 'https://chatgpt.com/c/section-chat'; window.__originalExample = document.querySelector('#example').outerHTML")
    sections.evaluate(MOCK)
    sections.evaluate('window.__set("cgw:settings",{workpoints:false})')
    sections.evaluate('window.__set("cgw:resolved:section-chat", ["assistant:unloaded-old-message"])')
    for f in ('diagnostics.js', 'core.js', 'dom.js', 'bookmark-nav.js', 'model-labels.js', 'analysis-collapse.js', 'handoff.js', 'content.js'):
        source = (ROOT / 'src' / f).read_text()
        sections.add_script_tag(content=source.replace('location.href', 'window.__fixtureUrl') if f == 'content.js' else source)
    sections.add_style_tag(path=str(ROOT / 'src/content.css'))
    wait(sections, 'document.querySelectorAll("[data-cgw-section-controls]").length===7')
    assert sections.evaluate('window.__contentHealth()')['sections'] == 7
    def ctl(id, name): return sections.locator('#'+id).get_by_role('button', name=name, exact=True)
    def visible(*ids):
        for id in ids: assert sections.locator('#'+id).is_visible(), id
    def hidden(*ids):
        for id in ids: assert sections.locator('#'+id).is_hidden(), id
    ctl('step1','Complete').click()
    wait(sections, 'document.querySelector("#step1").hasAttribute("data-cgw-section-done")')
    visible('intro','intro-table','step1','step2','pilot','step3','estimates','step4','qc','wrapper','native-copy')
    hidden('explanation','extract-code','quotation','retain')
    assert sections.locator('#step1 [aria-expanded="false"]').count()==1
    assert sections.evaluate('window.__store["cgw:resolved:section-chat"].length===1 && window.__store["cgw:completed:section-chat"].length===1')
    ctl('step1','✓ Done · Expand').click(); visible('explanation','extract-code','retain')
    assert sections.locator('#step1 [aria-expanded="true"]').count()==1
    assert sections.evaluate('window.__store["cgw:completed:section-chat"].length===1')
    ctl('step1','✓ Done · Collapse').click(); hidden('extract-code')
    print('PASS: example section collapses prose, code and nested wrapper prefix without hiding next step; review preserves mark')
    ctl('substep','Complete').click(); hidden('checks'); visible('pilot','substep')
    ctl('step2','Complete').click(); hidden('pilot','substep','checks'); visible('step2','step3')
    ctl('step2','✓ Done · Expand').click(); visible('pilot','substep'); hidden('checks')
    ctl('substep','Reopen').click(); visible('checks')
    ctl('step2','Reopen').click(); visible('pilot','checks')
    print('PASS: nested section completion remains independent of parent collapse and expansion')
    ctl('step3','Complete').click(); hidden('estimates'); visible('step4','qc')
    ctl('step4','Complete').click(); hidden('qc','final-note'); visible('step4','native-copy')
    ctl('duplicate-b','Complete').click(); hidden('result-b'); visible('result-a','duplicate-a','duplicate-b')
    assert sections.locator('#user-heading [data-cgw-section-controls],#empty-heading [data-cgw-section-controls],#quotation [data-cgw-section-controls]').count()==0
    print('PASS: tables, last-section boundaries, duplicate headings, new-layout fallback and excluded headings')
    # Replace the entire original message with a fresh copy of its React-owned markup.
    sections.evaluate('document.querySelector("#example").outerHTML=window.__originalExample')
    wait(sections, 'document.querySelector("#step1").hasAttribute("data-cgw-section-done") && document.querySelector("#step3").hasAttribute("data-cgw-section-done")')
    hidden('extract-code','estimates','qc'); visible('step2','pilot')
    sections.evaluate('window.__fixtureUrl="https://chatgpt.com/c/other-section-chat"')
    wait(sections,'document.querySelectorAll("[data-cgw-section-hidden]").length===0')
    sections.evaluate('window.__fixtureUrl="https://chatgpt.com/c/section-chat"')
    wait(sections,'document.querySelectorAll("[data-cgw-section-done]").length===4')
    hidden('extract-code','estimates','qc','result-b')
    # Inject a sibling heading before the completed one: unrelated insertion must not reset it.
    sections.evaluate('document.querySelector("#step1").insertAdjacentHTML("beforebegin", "<h2 id=extra>Extra heading</h2><p>Extra body</p>")')
    wait(sections,'document.querySelector("#extra [data-cgw-section-controls]")')
    hidden('extract-code'); visible('extra','step1')
    # A storage update from another tab reopens the duplicate section only.
    sections.evaluate("""const marks=window.__store['cgw:completed:section-chat']; const row=CGWDOM.turns().find(r=>r.el.id==='new-layout'); const key=CGWDOM.sections(row).find(s=>s.heading.id==='duplicate-b').key; window.__set('cgw:completed:section-chat',marks.filter(k=>k!==key));""")
    wait(sections,'!document.querySelector("#result-b").hasAttribute("data-cgw-section-hidden")'); visible('result-b')
    print('PASS: stable heading identities across remount, SPA navigation, unrelated heading insertion and cross-tab storage updates')
    sections.locator('#cgw-widget').get_by_role('button',name='Workflow',exact=True).click()
    sections.get_by_role('button',name='Show completed',exact=True).click(); visible('extract-code','estimates','qc')
    sections.get_by_role('button',name='Collapse completed',exact=True).click(); hidden('extract-code','estimates','qc')
    sections.evaluate('window.__set("cgw:settings",{messages:false,bookmarks:false,workpoints:false,modelLabels:false,messageTimes:false,sections:true,branches:false})')
    wait(sections,'document.querySelectorAll("[data-cgw-bar]").length===0')
    hidden('extract-code'); visible('step1')
    sections.evaluate('window.__set("cgw:settings",{messages:true,sections:false,branches:false,workpoints:false})')
    wait(sections,'document.querySelectorAll("[data-cgw-section-controls]").length===0')
    visible('extract-code','estimates','qc')
    assert sections.evaluate('window.__store["cgw:completed:section-chat"].length===3')
    sections.evaluate('window.__set("cgw:settings",{messages:true,sections:true,branches:false})')
    wait(sections,'document.querySelectorAll("[data-cgw-section-done]").length===3')
    sections.once('dialog',lambda dialog: dialog.accept())
    sections.locator('#cgw-widget summary').filter(has_text='More').click()
    sections.get_by_role('button',name='Clear completion marks',exact=True).click()
    wait(sections,'document.querySelectorAll("[data-cgw-section-hidden]").length===0')
    assert sections.evaluate('window.__store["cgw:completed:section-chat"].length===0 && window.__store["cgw:resolved:section-chat"].length===1')
    assert not section_errors, section_errors
    print('PASS: global review, independent feature switches and clearing completion marks without deleting resolved-message data')
    # Reproduce the live screenshot symptom: content units are smaller than
    # their visual message envelopes, and a shared exchange wrapper may retain
    # a full min-height after its child turns have been collapsed.
    compact = browser.new_page(viewport={'width': 1150, 'height': 900})
    compact_errors = []
    compact.on('pageerror', lambda e: compact_errors.append(str(e)))
    chunks = []
    for i in range(7):
        chunks.append(f'''<div class="exchange" id="exchange-{i}" data-turn-key="exchange-{i}" style="min-height:170px;padding:12px 0;margin:8px 0">
          <div class="user-shell" style="padding-block:12px;min-height:70px"><div class="selection" id="selection-{i}"><button>1 selection</button></div><div data-content-search-unit-key="p{i}:0:user"><div data-user-message-bubble="true"><p>Prompt {i}</p></div></div></div>
          <div class="answer-shell" style="padding-block:14px;min-height:90px"><button class="reasoning" id="reasoning-{i}">Worked for 1m 22s</button><div data-content-search-unit-key="a{i}:0:assistant"><div class="markdown"><h2>Step {i}</h2><p>Answer {i}</p></div></div><div class="native-actions" id="actions-{i}"><button aria-label="Copy"></button><button aria-label="Read aloud"></button><button aria-label="Share"></button><button aria-label="More actions"></button></div></div>
        </div>''')
    compact.set_content('<!doctype html><html><body><header><button id="global-share">Share</button></header><main><div id="transcript" role="log">'+''.join(chunks)+"""</div><form data-chatgpt-composer><button id="composer">Send</button></form></main></body></html>""")
    compact.evaluate("window.__fixtureUrl='https://chatgpt.com/c/compact-chat'")
    compact.evaluate(MOCK)
    marks = [k for i in range(7) for k in [f'user:p{i}:0:user',f'assistant:a{i}:0:assistant']]
    compact.evaluate('marks=>window.__set("cgw:resolved:compact-chat",marks)', marks)
    for f in ('diagnostics.js','core.js','dom.js','bookmark-nav.js','model-labels.js','analysis-collapse.js','handoff.js','content.js'):
        source=(ROOT/'src'/f).read_text()
        compact.add_script_tag(content=source.replace('location.href','window.__fixtureUrl') if f=='content.js' else source)
    compact.add_style_tag(path=str(ROOT/'src/content.css'))
    wait(compact, 'document.querySelectorAll("[data-cgw-collapsed]").length===14')
    assert compact.locator('[data-cgw-collapsed="head"]').count()==1
    assert compact.locator('[data-cgw-inline-label=\"14 resolved messages\"]').is_visible()
    assert compact.locator('.selection:visible,.reasoning:visible,.native-actions:visible').count()==0
    assert compact.locator('#transcript').bounding_box()['height'] < 80, compact.locator('#transcript').bounding_box()
    assert compact.locator('#global-share').is_visible() and compact.locator('#composer').is_visible()
    assert compact.locator('[data-cgw-compact-wrapper="tail"]').count()==6
    compact.get_by_role('button',name='Restore',exact=True).filter(visible=True).click()
    wait(compact, 'document.querySelectorAll("[data-cgw-collapsed],[data-cgw-compact-wrapper],[data-cgw-aux-hidden]").length===0')
    assert compact.locator('.selection:visible,.reasoning:visible,.native-actions:visible').count()==21
    assert compact.locator('#transcript').bounding_box()['height'] > 1000
    print('PASS: 14 pre-existing marks collapse to one row; mixed-role wrappers, selection chips, work summaries, native actions, and empty spacing disappear; restore preserves global controls')
    compact.locator('#exchange-0 .answer-shell').get_by_role('button',name='Resolve',exact=True).click()
    wait(compact,'window.__store["cgw:resolved:compact-chat"].length===2')
    assert compact.evaluate('window.__store["cgw:resolved:compact-chat"]')==marks[:2]
    compact.locator('#exchange-1 .answer-shell').get_by_role('button',name='Resolve',exact=True).click()
    wait(compact,'window.__store["cgw:resolved:compact-chat"].length===4')
    assert compact.locator('[data-cgw-inline-label=\"4 resolved messages\"]').is_visible()
    compact.get_by_role('button',name='Restore',exact=True).filter(visible=True).click()
    wait(compact,'window.__store["cgw:resolved:compact-chat"].length===0')
    compact.locator('#exchange-0 .user-shell').get_by_role('button',name='Resolve',exact=True).click()
    wait(compact,'window.__store["cgw:resolved:compact-chat"].length===2')
    assert compact.evaluate('window.__store["cgw:resolved:compact-chat"]')==marks[:2]
    compact.get_by_role('button',name='Restore',exact=True).filter(visible=True).click()
    compact.locator('#exchange-0 .answer-shell').get_by_role('button',name='Resolve',exact=True).click(modifiers=['Shift'])
    wait(compact,'window.__store["cgw:resolved:compact-chat"].length===1')
    assert compact.evaluate('window.__store["cgw:resolved:compact-chat"]')==[marks[1]]
    assert compact.locator('#selection-0').is_visible()
    assert compact.locator('#reasoning-0').is_hidden()
    compact.get_by_role('button',name='Restore',exact=True).filter(visible=True).click()
    compact.evaluate('window.__set("cgw:settings",{pairResolve:false})')
    wait(compact,'!document.querySelector("#exchange-0 .answer-shell [data-cgw-bar] button").title.includes("pair")')
    compact.locator('#exchange-0 .answer-shell').get_by_role('button',name='Resolve',exact=True).click()
    wait(compact,'window.__store["cgw:resolved:compact-chat"].length===1')
    assert compact.evaluate('window.__store["cgw:resolved:compact-chat"]')==[marks[1]]
    compact.get_by_role('button',name='Restore',exact=True).filter(visible=True).click()
    compact.evaluate('window.__set("cgw:settings",{pairResolve:true})')
    compact.locator('#exchange-0 .answer-shell').get_by_role('button',name='Start range',exact=True).click()
    compact.locator('#exchange-2 .user-shell').get_by_role('button',name='Resolve to here',exact=True).click()
    wait(compact,'window.__store["cgw:resolved:compact-chat"].length===6')
    assert compact.locator('[data-cgw-inline-label=\"6 resolved messages\"]').is_visible()
    print('PASS: symmetric default pair resolution, merging successive pairs, Shift override, preference toggle and pair-expanded range endpoints')
    compact.get_by_role('button',name='Restore',exact=True).filter(visible=True).click()
    # A flat sibling layout, including unknown and unloaded-message barriers.
    compact.evaluate('''document.querySelector('#transcript').innerHTML = `
      <div id="flat-selection"><button>1 selection</button></div><div id="flat-user" data-content-search-unit-key="flat-user:0:user"><p>Prompt</p></div>
      <div id="flat-thinking"><button>Worked for 26s</button></div><div id="flat-answer" data-content-search-unit-key="flat-answer:0:assistant"><p>Response</p></div><div id="flat-actions"><button aria-label="Copy"></button><button aria-label="Share"></button><button aria-label="Read aloud"></button></div>
      <div id="other-user" data-content-search-unit-key="other-user:0:user"><p>Prompt with missing response</p></div>
      <div id="gap" data-virtual-spacer style="height:120px"></div><div id="other-answer" data-content-search-unit-key="other-answer:0:assistant"><p>Unrelated answer</p></div>
      <article data-turn="user" id="unknown"><div data-message-author-role="user"><p>Unidentified user prompt</p></div></article>
      <div id="end-answer" data-content-search-unit-key="end-answer:0:assistant"><p>Last answer</p></div>`;''')
    wait(compact,'document.querySelectorAll("[data-cgw-bar]").length===5')
    compact.locator('#flat-answer').get_by_role('button',name='Resolve',exact=True).click()
    wait(compact,'window.__store["cgw:resolved:compact-chat"].length===2')
    assert all(compact.locator('#'+i).is_hidden() for i in ['flat-selection','flat-thinking','flat-actions'])
    assert compact.locator('[data-cgw-inline-label=\"2 resolved messages\"]').is_visible()
    compact.locator('#other-answer').get_by_role('button',name='Resolve',exact=True).click()
    wait(compact,'window.__store["cgw:resolved:compact-chat"].length===3')
    assert compact.locator('#other-user p').is_visible() and compact.locator('#gap').is_visible()
    compact.locator('#end-answer').get_by_role('button',name='Resolve',exact=True).click()
    wait(compact,'window.__store["cgw:resolved:compact-chat"].length===4')
    assert compact.locator('#unknown p').is_visible()
    assert compact.locator('[data-cgw-collapsed="head"]').count()==3
    compact.evaluate('window.__set("cgw:settings",{messages:false,bookmarks:false,workpoints:false,modelLabels:false,messageTimes:false,sections:false,branches:false})')
    wait(compact,'document.querySelectorAll("[data-cgw-bar],[data-cgw-collapsed],[data-cgw-aux-hidden],[data-cgw-compact-wrapper]").length===0')
    assert all(compact.locator('#'+i).is_visible() for i in ['flat-selection','flat-thinking','flat-actions','flat-user','flat-answer','other-user','other-answer','unknown','end-answer'])
    assert not compact_errors, compact_errors
    print('PASS: detached sibling controls hide and restore; virtual spacers and unidentified turns block automatic pairing and grouping; disabling clears all visual state')
    # Current measured exchange layout (structural markers based on public
    # September/November 2026 signed-in DOM reports; content is synthetic).
    # Unlike the earlier fixture, native controls have unknown or NO labels,
    # some live outside the inner turn, and nonempty height-reservation
    # wrappers sit above the turn. These are precisely what 0.2.2 missed.
    current = browser.new_page(viewport={'width': 1150, 'height': 950})
    current_errors = []
    current.on('pageerror', lambda e: current_errors.append(str(e)))
    def measured(i):
        return f'''<div data-measured-turn id="measured-{i}" style="min-height:330px;height:330px;padding:8px;margin-block:6px">
          <div class="measure-inner" style="min-height:300px;padding:10px">
            <div data-turn-key="turn-secret-{i}" style="min-height:280px;padding:9px">
              <div data-content-search-turn-key="turn-secret-{i}" style="min-height:260px;padding:8px">
                <div role="separator"><time>Today</time></div>
                <div class="prompt-frame">
                  <h4 data-conversation-role="user" class="sr-only">You said:</h4>
                  <div class="native-selection"><button><span>1 selection</span><span>Quote</span></button></div>
                  <div data-talvt-turn-state="complete"><div data-chatgpt-search-unit-key="u{i}:0:user" data-chatgpt-search-message-ids="private-prompt-{i}"><div data-content-search-unit-key="u{i}:0:user"><div data-user-message-bubble="true"><p>PRIVATE_CHAT_TEXT Prompt {i}</p></div></div></div></div>
                  <div class="native-prompt-actions"><span><button aria-label="Copy message"><svg></svg></button></span><span><button aria-label="Share prompt"><svg></svg></button></span><span><button aria-label="Edit message"><svg></svg></button></span></div>
                </div>
                <span hidden data-chatgpt-agent-turn-start></span>
                <div class="answer-frame" style="min-height:115px;padding:12px">
                  <h4 data-conversation-role="assistant" class="sr-only">ChatGPT said:</h4>
                  <div class="native-reasoning"><button><span>Worked for 1m 22s</span><span>Open details</span></button></div>
                  <div><div data-talvt-turn-state="complete"><div data-content-search-unit-key="a{i}:1:assistant" data-chatgpt-search-unit-key="a{i}:1:assistant" data-chatgpt-search-message-ids="private-answer-{i} private-answer-{i}"><div data-response-body><div class="markdown"><h2>Answer {i}</h2><p>PRIVATE_CHAT_TEXT body {i}</p></div></div></div></div></div>
                  <div class="native-answer-actions"><div role="group"><span data-state="closed"><button><svg></svg></button></span><span data-state="closed"><button><svg></svg></button></span><span data-state="closed"><button><svg></svg></button></span></div></div>
                </div>
              </div>
            </div>
            <div class="native-detached-actions"><div><button><svg></svg></button><button><svg></svg></button></div></div>
          </div>
        </div>'''
    current.set_content('''<!doctype html><html><body><header><button id="current-global-share">Share</button></header><main><div data-app-action-timeline-scroll role="presentation" hidden><div data-turn-key="hidden-duplicate"><div data-content-search-unit-key="u0:0:user"><p>Hidden duplicate</p></div></div></div><div data-app-action-timeline-scroll role="region"><div data-thread-user-message-navigation-content><div id="current-transcript" data-chatgpt-conversation-selection-target="private-chat-id">'''+''.join(measured(i) for i in range(9))+'''</div></div><footer><form data-chatgpt-composer><button id="current-send">Send</button></form></footer></div></main></body></html>''')
    current.evaluate("window.__fixtureUrl='https://chatgpt.com/c/measured-chat'")
    current.evaluate(MOCK)
    current_marks = [k for i in range(1, 8) for k in [f'user:u{i}:0:user',f'assistant:a{i}:1:assistant']]
    current.evaluate('marks=>window.__set("cgw:resolved:measured-chat",marks)', current_marks)
    for f in ('diagnostics.js','core.js','dom.js','bookmark-nav.js','model-labels.js','analysis-collapse.js','handoff.js','content.js'):
        source=(ROOT/'src'/f).read_text()
        current.add_script_tag(content=source.replace('location.href','window.__fixtureUrl') if f=='content.js' else source)
    current.add_style_tag(path=str(ROOT/'src/content.css'))
    wait(current,'document.querySelectorAll("[data-cgw-collapsed]").length===14')
    assert current.locator('[data-cgw-inline-label=\"14 resolved messages\"]').is_visible()
    assert current.locator('[data-cgw-collapsed="head"]').count()==1
    for i in range(1,8):
        assert current.locator(f'#measured-{i} :is(.native-selection,.native-prompt-actions,.native-reasoning,.native-answer-actions,.native-detached-actions):visible').count()==0
        box=current.locator(f'#measured-{i}').bounding_box()
        assert box is None or box['height'] < 65, box
    assert current.locator('#measured-0 .native-answer-actions').is_visible()
    assert current.locator('#measured-8 .native-selection').is_visible()
    assert current.locator('#current-global-share').is_visible() and current.locator('#current-send').is_visible()
    assert current.evaluate('CGWDOM.turns().length')==18 # ignore hidden timeline
    report=current.evaluate('CGWDOM.layoutReport(CGWDOM.turns(), new Set(window.__store["cgw:resolved:measured-chat"]))')
    assert report['visiblePlaceholders']==1 and report['resolvedLoaded']==14
    import json
    report_text=json.dumps(report)
    for private in ['PRIVATE_CHAT_TEXT','private-answer-','private-prompt-','turn-secret-','private-chat-id','measured-chat','u1:0:user']:
        assert private not in report_text, private
    current.get_by_role('button',name='Restore',exact=True).filter(visible=True).click()
    wait(current,'document.querySelectorAll("[data-cgw-collapsed],[data-cgw-compact-wrapper],[data-cgw-aux-hidden]").length===0')
    for i in range(9):
        assert current.locator(f'#measured-{i} .native-detached-actions').is_visible()
        assert current.locator(f'#measured-{i}').bounding_box()['height']>=330
    print('PASS: measured turn layout, hidden duplicate timeline, unlabelled/outer action bars, anonymous nesting and height reservations collapse into ONE 14-message row; report excludes content and IDs; restore clears all visual marks')
    current.locator('#measured-2 .answer-frame').get_by_role('button',name='Resolve',exact=True).click(modifiers=['Shift'])
    wait(current,'window.__store["cgw:resolved:measured-chat"].length===1')
    assert current.locator('#measured-2 .native-answer-actions').is_hidden()
    assert current.locator('#measured-2 .native-selection').is_visible()
    current.get_by_role('button',name='Restore',exact=True).filter(visible=True).click()
    wait(current,'window.__store["cgw:resolved:measured-chat"].length===0')
    # A real virtualized gap (empty measured wrapper) must split runs.
    current.evaluate('''document.querySelector('#measured-4').before(Object.assign(document.createElement('div'),{id:'unloaded-turn'})); const gap=document.querySelector('#unloaded-turn'); gap.setAttribute('data-measured-turn','');gap.style.height='250px';''')
    current.evaluate('marks=>window.__set("cgw:resolved:measured-chat",marks)', current_marks)
    wait(current,'document.querySelectorAll("[data-cgw-collapsed=head]").length===2')
    assert current.locator('[data-cgw-inline-label=\"6 resolved messages\"]').is_visible()
    assert current.locator('[data-cgw-inline-label=\"8 resolved messages\"]').is_visible()
    assert current.locator('#unloaded-turn').bounding_box()['height']==250
    # The report button must expose a copyable diagnostic even if clipboard
    # access is denied (as in the about:blank test context).
    current.evaluate('Object.defineProperty(navigator,"clipboard",{configurable:true,value:{writeText:async()=>{throw Error("denied")}}})')
    current.locator('#cgw-widget').get_by_role('button',name='Workflow',exact=True).click()
    current.locator('#cgw-widget summary').filter(has_text='More').click()
    current.locator('#cgw-widget summary').filter(has_text='Diagnostics').click()
    current.get_by_role('button',name='Copy layout report',exact=True).click()
    report_box=current.get_by_role('textbox',name='Layout report (no conversation contents)')
    assert report_box.is_visible()
    assert json.loads(report_box.input_value())['visiblePlaceholders']==2
    current.get_by_role('button',name='Close',exact=True).click()
    assert not current_errors, current_errors
    print('PASS: partial measured-turn resolution preserves prompt; unloaded measured row splits resolved runs and retains its height; report copy fallback')
    browser.close()

