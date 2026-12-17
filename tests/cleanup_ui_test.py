"""Offline browser test of the bulk cleanup dialog. All HTTP is mocked.
Closed shadow root is opened in this fixture only so Playwright can inspect it.
No authenticated browser or real deletion is involved.
"""
from pathlib import Path
from playwright.sync_api import sync_playwright
ROOT=Path(__file__).resolve().parents[1]
base='https://chatgpt.com'
def cid(i):return f'00000000-0000-4000-8000-{i:012d}'
pid='g-p-'+'a'*32
old='2025-01-01T12:00:00Z'; new='2026-07-01T12:00:00Z'
def chat(i,**kw):return dict(id=cid(i),title=f'Chat {i}',create_time=old,update_time=old,gizmo_id=None,gizmo_type=None,conversation_template_id=None,**{}) | kw
def saved(i):return dict(kind='file',id=f'library-{i}',file_id=f'file-{i}',name=f'File {i}.pdf',record_creation_time=old,access_kind='owned',parent_directory_id=None)
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path='/usr/bin/chromium',args=['--no-sandbox'])
    ctx=browser.new_context(viewport={'width':1150,'height':900})
    page=ctx.new_page(); errors=[]
    page.on('pageerror',lambda e:errors.append(str(e)))
    page.set_content('<!doctype html><html><body><main>Test page</main></body></html>')
    page.evaluate("""({pid,old,newDate,base})=>{
      window.__writes=[];window.__requests=[];window.__moved=false;
      const cid=i=>`00000000-0000-4000-8000-${String(i).padStart(12,'0')}`;
      const chat=(i,extra={})=>({id:cid(i),title:`Chat ${i}`,create_time:old,update_time:old,gizmo_id:null,gizmo_type:null,conversation_template_id:null,...extra});
      const saved=i=>({kind:'file',id:`library-${i}`,file_id:`file-${i}`,name:`File ${i}.pdf`,record_creation_time:old,access_kind:'owned',parent_directory_id:null});
      window.__fixtureLocation={origin:base,href:base+'/c/'+cid(99)};
      window.fetch=async(url,o)=>{
        const u=new URL(url),path=u.pathname;window.__requests.push([o.method,url]);
        let data;
        if(u.origin!==base)throw Error('Unexpected origin');
        if(path==='/api/auth/session')data={user:{id:'fixture',email:'fixture@example.test'},account:{id:'fixture-account'},accessToken:'fixture-token'};
        else if(path.endsWith('/gizmos/snorlax/sidebar'))data={items:[{gizmo:{gizmo:{id:pid},files:[{file_id:'file-1'}]}}],cursor:null};
        else if(path.endsWith('/'+pid+'/conversations'))data={items:[{id:cid(2)},...(window.__moved?[{id:cid(3)}]:[])],cursor:null};
        else if(path==='/backend-api/conversations'){const unknown=chat(6);delete unknown.gizmo_id;const items=u.searchParams.get('is_archived')==='true'?[]:[chat(1),chat(2),chat(3),chat(4,{update_time:newDate}),chat(5,{gizmo_id:pid}),unknown];data={items,total:items.length};}
        else if(path.startsWith('/backend-api/conversations/'))data=chat(Number(path.slice(-12)));
        else if(path.startsWith('/backend-api/conversation/')&&o.method==='PATCH'){if(JSON.parse(o.body).is_visible!==false)throw Error('Wrong patch');window.__writes.push(['chat',path.split('/').pop()]);data={success:true};}
        else if(path==='/backend-api/files/library/nodes')data={items:[saved(1),saved(2),saved(3)],cursor:null};
        else if(path.startsWith('/backend-api/files/library/files/')&&o.method==='DELETE'){if(u.searchParams.get('soft_delete')!=='true')throw Error('Wrong delete');window.__writes.push(['file',path.split('/').pop()]);data={success:true};}
        else throw Error('Unexpected request '+path);
        return {ok:true,status:200,json:async()=>data};
      };
    }""",dict(pid=pid,old=old,newDate=new,base=base))
    for name in ['core.js','cleanup-core.js','cleanup-ui.js']:
        source=(ROOT/'src'/name).read_text()
        if name=='cleanup-ui.js':source=source.replace("{mode:'closed'}","{mode:'open'}").replace('location.origin','window.__fixtureLocation.origin').replace('location.href','window.__fixtureLocation.href')
        page.add_script_tag(content=source)
    page.evaluate('CGWCleanup.open()'); assert page.evaluate('window.__writes.length')==0
    assert page.evaluate('window.__requests.length')==0
    page.get_by_label('Before date').fill('2026-01-01')
    page.get_by_role('button',name='Scan',exact=True).click()
    page.get_by_text('Scan complete.',exact=False).wait_for()
    assert page.get_by_text('Projects always excluded').is_visible()
    assert page.get_by_text('2 eligible before cutoff',exact=False).is_visible()
    assert page.get_by_role('link',name='Chat 1',exact=True).is_visible()
    assert page.get_by_role('link',name='Chat 3',exact=True).is_visible()
    assert page.get_by_role('link',name='Chat 2',exact=True).count()==0
    assert page.get_by_role('link',name='Chat 5',exact=True).count()==0
    assert page.get_by_role('link',name='Chat 6',exact=True).count()==0
    page.get_by_role('button',name='Select all matches').click()
    page.get_by_role('button',name='Review deletion').click()
    assert page.get_by_role('button',name='Delete permanently').is_disabled()
    assert page.evaluate('window.__writes.length')==0
    page.get_by_label('Type confirmation').fill('DELETE 2')
    page.evaluate('window.__moved=true')
    page.get_by_role('button',name='Delete permanently').click()
    page.get_by_text('Reviewed batch finished.',exact=False).wait_for(timeout=10000)
    assert page.evaluate('window.__writes')==[['chat',cid(1)]]
    assert page.get_by_text('1 confirmed · 1 skipped',exact=False).is_visible()
    page.get_by_role('button',name='Close',exact=True).click()
    print('PASS: date preview excludes project-indexed, explicit project and unknown membership; typed confirmation; newly moved project chat skipped; exact reviewed ordinary ID deleted in mock only')
    page.evaluate('CGWCleanup.open()')
    page.get_by_label('Cleanup type').select_option('file')
    page.get_by_label('Before date').fill('2026-01-01')
    page.get_by_role('button',name='Scan',exact=True).click()
    page.get_by_text('Scan complete.',exact=False).wait_for()
    assert page.get_by_text('File 1.pdf',exact=True).count()==0
    assert page.get_by_role('button',name='Select all matches').is_hidden()
    page.get_by_role('checkbox',name='Select File 2.pdf').check()
    page.get_by_role('button',name='Review deletion').click()
    page.get_by_label('Type confirmation').fill('DELETE 1')
    page.get_by_role('button',name='Move to Trash').click()
    page.get_by_text('Reviewed batch finished.',exact=False).wait_for(timeout=10000)
    assert page.evaluate('window.__writes')==[['chat',cid(1)],['file','library-2']]
    assert not errors,errors
    print('PASS: separate file preview excludes known project file, requires individual selection, uses soft delete and never deletes unselected file')
    browser.close()
