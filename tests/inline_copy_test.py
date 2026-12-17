"""Offline fixture: copy genuine response text without inline workflow labels."""
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
CHAT = '11111111-1111-4111-8111-111111111111'
URL = 'https://chatgpt.com/c/' + CHAT
HTML = '''<!doctype html><header><h1 data-testid="conversation-title">Example chat</h1></header><main>
<article data-turn="user"><div data-message-author-role="user" data-message-id="u"><p>Prompt</p></div></article>
<article id="answer" data-turn="assistant"><div data-message-author-role="assistant" data-message-id="a"><div class="markdown"><h2 id="heading">Results</h2><p>Complete the real task.</p><p><code>Reopen</code> is legitimate content.</p></div></div><div id="actions"><button id="copy" aria-label="Copy response"></button><button aria-label="Share"></button><button aria-label="More actions"></button></div></article>
</main>'''
with sync_playwright() as p:
    browser = p.chromium.launch(executable_path='/usr/bin/chromium', args=['--no-sandbox'])
    context = browser.new_context(permissions=['clipboard-read','clipboard-write'])
    page = context.new_page()
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    # Fulfill locally: no real ChatGPT account or network calls.
    page.route('**/*', lambda route: route.fulfill(status=200, content_type='text/html', body=HTML) if route.request.url == URL else route.abort())
    page.goto(URL)
    page.evaluate("""() => {
      const answer = document.querySelector('#answer');
      window.__before = {plain: answer.textContent, rendered: answer.innerText};
      const store = {}, listeners = [];
      window.browser = {
        storage: {local: {async get(k) {return Object.fromEntries((Array.isArray(k)?k:[k]).map(key=>[key,store[key]]));}}, onChanged: {addListener(f){listeners.push(f);}}},
        runtime: {onMessage:{addListener(){}}, async sendMessage(m){
          if(m.type==='complete-section'){
            const key='cgw:completed:'+location.pathname.split('/').pop(), marks = new Set(store[key]||[]);
            for(const k of m.keys) m.mode==='add'?marks.add(k):marks.delete(k);
            store[key]=[...marks]; return {ok:true,value:store[key]};
          }
          return {ok:true,value:m.type==='diagnostics'?{version:'test',sessionStorage:true}:true};
        }}
      };
      const msg=(id,parent,role,parts,metadata={})=>({parent,message:{id,author:{role},content:{parts},metadata,create_time:1700000000,status:'finished_successfully'}});
      window.fetch=async(url,options)=>({ok:true,json:async()=>url.endsWith('/session')?{accessToken:'fixture'}:{title:'Example chat',current_node:'a',mapping:{root:{parent:null,message:null},u:msg('u','root','user',['Prompt']),a:msg('a','u','assistant',['Results'],{model_slug:'gpt-6-2-thinking',thinking_effort:'high'})}}});
      document.querySelector('#copy').addEventListener('click',()=>navigator.clipboard.writeText(window.__copyRendered?answer.innerText:answer.textContent));
    }""")
    for file in ('diagnostics.js','core.js','dom.js','cleanup-core.js','cleanup-ui.js','bookmark-nav.js','model-labels.js','analysis-collapse.js','handoff.js','content.js'):
        page.add_script_tag(content=(ROOT/'src'/file).read_text())
    page.add_style_tag(path=str(ROOT/'src/content.css'))
    page.wait_for_function("""() => document.querySelector('#answer [data-cgw-meta-pill=model]') &&
        document.querySelector('#heading [data-cgw-inline-label="Complete"]') &&
        document.querySelector('header [data-cgw-message-count]')""")
    # The visible button label is painted with CSS, not a text node.
    assert page.locator('#heading').get_by_role('button', name='Complete', exact=True).is_visible()
    assert page.evaluate("""() => [...document.querySelectorAll('[data-cgw-inline-label]')].every(n=>
      n.textContent==='' && getComputedStyle(n,'::before').content===JSON.stringify(n.dataset.cgwInlineLabel) &&
      getComputedStyle(n).userSelect==='none')""")
    assert page.locator('#heading').inner_text() == 'Results'
    assert page.locator('#heading').text_content() == 'Results'
    assert page.locator('#answer .markdown').evaluate("n=>getComputedStyle(n).userSelect") != 'none'
    for rendered in (False, True):
        page.evaluate('v=>window.__copyRendered=v', rendered)
        page.locator('#copy').click()
        copied = page.evaluate('navigator.clipboard.readText()')
        expected = page.evaluate('window.__before.' + ('rendered' if rendered else 'plain'))
        assert copied.split() == expected.split(), (copied, expected)
    print('PASS: native-style textContent and innerText copy preserve real response words, exclude every workflow label')
    page.evaluate("""() => {
      const range = document.createRange();
      range.selectNodeContents(document.querySelector('#answer .markdown'));
      const sel = getSelection();sel.removeAllRanges();sel.addRange(range);
    }""")
    page.keyboard.press('Control+c')
    copied = page.evaluate('navigator.clipboard.readText()')
    assert copied.split() == 'Results Complete the real task. Reopen is legitimate content.'.split(), copied
    print('PASS: manual selection and copy exclude controls; real Complete and Reopen words survive')
    heading = page.locator('#heading')
    heading.get_by_role('button',name='Complete',exact=True).click()
    heading.get_by_role('button',name='✓ Done · Expand',exact=True).wait_for()
    assert heading.text_content() == 'Results'
    heading.get_by_role('button',name='Reopen',exact=True).click()
    heading.get_by_role('button',name='Complete',exact=True).wait_for()
    assert heading.text_content() == 'Results'
    assert not errors, errors
    print('PASS: complete, expand and reopen labels stay copy-free through state changes')
    browser.close()
