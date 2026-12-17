'use strict';
const test=require('node:test'), assert=require('node:assert/strict');
const C=require('../src/cleanup-core.js');
const id=i=>`00000000-0000-4000-8000-${String(i).padStart(12,'0')}`;
const iso='2025-01-01T12:00:00.000Z', later='2026-05-04T12:00:00Z', cut=C.cutoffDate('2026-01-01');
const raw=(i,extra={})=>({id:id(i),title:`Chat ${i}`,gizmo_id:null,conversation_template_id:null,gizmo_type:null,create_time:iso,update_time:iso,...extra});
const rec=(i,extra={})=>C.chatRecord(raw(i,extra),false);
const opts={cutoff:cut,basis:'updated',archived:true,current:id(999)};
const session={key:'account-A',token:'test-only'};
const none=async()=>{};
const file=(i,extra={})=>({kind:'file',id:`library-${i}`,file_id:`file-${i}`,name:`file ${i}.txt`,record_creation_time:iso,parent_directory_id:null,access_kind:'owned',...extra});

const noProjects=api=>({...api,json:(path,o)=>path.startsWith('/backend-api/gizmos/snorlax/sidebar?')?Promise.resolve({items:[],cursor:null}):api.json(path,o)});
const projectID='g-p-'+'a'.repeat(32), sharedID='g-p-'+'b'.repeat(32);
const project=(id,files=[])=>({gizmo:{gizmo:{id},files}});

test('exclusive local midnight, leap dates, and unknown timestamps never match',()=>{
  assert.equal(cut,+new Date(2026,0,1));
  assert.equal(C.cutoffDate('2026-02-29'),null);
  assert.equal(C.cutoffDate('2024-02-29'),+new Date(2024,1,29));
  assert.equal(C.timestamp('2025-01-01'),null);
  assert.equal(C.timestamp(null),null);
  assert.equal(C.timestamp(1735732800),Date.parse(iso));
  assert.equal(C.timestamp(1735732800000),Date.parse(iso));
  assert.equal(C.eligible({...rec(1),updated:cut},opts),false);
  assert.equal(C.eligible({...rec(1),updated:cut-1},opts),true);
  assert.equal(C.eligible({...rec(1),updated:null},opts),false);
  assert.equal(C.eligible(rec(1,{update_time:later}),opts),false);
  assert.equal(C.eligible(rec(1,{update_time:later}),{...opts,basis:'created'}),true);
});
test('protect current chat, projects, unknown membership, pinned and optionally archived',()=>{
  assert.equal(C.eligible(rec(999),opts),false);
  assert.equal(C.eligible(rec(2,{is_starred:true}),opts),false);
  assert.equal(C.eligible(rec(3,{project_id:'x'}),opts),false);
  assert.equal(C.eligible(rec(3,{project_id:'x'}),{...opts,includeProtected:true}),false);
  assert.equal(C.eligible(rec(3,{is_archived:true}),{...opts,archived:false}),false);
  assert.throws(()=>C.chatRecord({id:'../../conversations'},false));
});
test('paginate active and archived history without assuming the requested page size',async()=>{
  let paths=[];
  const api={json:async path=>{paths.push(path);const q=new URL(path,'https://chatgpt.com').searchParams;const off=+q.get('offset'),a=q.get('is_archived')==='true';return a?{items:off?[]:[raw(9)],total:1}:{items:off===0?[raw(1),raw(2)]:off===2?[raw(3)]:[],total:3};}};
  const {rows,warnings}=await C.scanChats(noProjects(api),session,{delay:none});
  assert.deepEqual(rows.map(r=>[r.id,r.archived]),[[id(1),false],[id(2),false],[id(3),false],[id(9),true]]);
  assert.equal(paths.length,3);assert.equal(warnings.length,0);
});
test('history coverage warnings and repeated page safety',async()=>{
  const {rows,warnings}=await C.scanChats(noProjects({json:async path=>new URL(path,'https://chatgpt.com').searchParams.get('offset')==='0'?{items:[raw(1)],total:200,has_missing_conversations:true}:{items:[],total:200}}),session,{archived:false,delay:none});
  assert.equal(rows.length,1);assert.equal(warnings.length,2);
  await assert.rejects(C.scanChats(noProjects({json:async()=>({items:[raw(1)],has_more:true})}),session,{archived:false,delay:none}),/repeated/);
  await assert.rejects(C.scanChats(noProjects({json:async()=>({items:[],has_more:true})}),session,{archived:false,delay:none}),/stalled/);
  await assert.rejects(C.scanChats(noProjects({json:async()=>({unknown:[]})}),session,{delay:none}),/Unrecognized/);
});
test('ambiguous archive membership excluded and cancellation yields no partial preview',async()=>{
  const a=await C.scanChats(noProjects({json:async()=>({items:[raw(1)],total:1})}),session,{delay:none});assert.equal(a.rows.length,0);
  await assert.rejects(C.scanChats(noProjects({json:async()=>{throw new Error('should not fetch');}}),session,{stop:()=>true}),/stopped/);
});
test('Library cursor scanning, skips directories/shared/trash and uses later known file date',async()=>{
  const paths=[];
  const api={json:async path=>{paths.push(path);return paths.length===1?{items:[file(1),{kind:'directory',id:'folder1'},file(2,{access_kind:'shared'}),file(3,{trashed_at:iso})],cursor:'opaque/abc?x=1'}:{items:[file(4,{file_upload_time:later})],cursor:null};}};
  const {rows,warnings}=await C.scanFiles(noProjects(api),session,{delay:none});
  assert.equal(rows.length,2);assert.equal(rows[1].created,Date.parse(later));assert.equal(C.eligible(rows[1],opts),false);assert.equal(warnings.length,2);
  assert.equal(new URL(paths[1],'https://chatgpt.com').searchParams.get('cursor'),'opaque/abc?x=1');
  await assert.rejects(C.scanFiles(noProjects({json:async()=>({items:[file(1)],cursor:'repeat'})}),session,{delay:none}),/repeated/);
  await assert.rejects(C.scanFiles(noProjects({json:async()=>({items:[{kind:'mystery'}],cursor:null})}),session,{delay:none}),/Unrecognized/);
});
test('fresh detail revalidation skips changed date/title or protected chat',()=>{
  assert.equal(C.freshChat(rec(1),{conversation_id:id(1),...raw(1)},opts),true);
  assert.equal(C.freshChat(rec(1),raw(1,{update_time:later}),opts),false);
  assert.equal(C.freshChat(rec(1),raw(1,{title:'Renamed'}),opts),false);
  assert.equal(C.freshChat(rec(1),raw(1,{project_id:'new'}),opts),false);
  assert.throws(()=>C.freshChat(rec(1),raw(2),opts),/identify/);
});
test('mutations use exact conversation ID and soft-delete file only; require explicit success',async()=>{
  const requests=[],api={json:async(path,options)=>{requests.push({path,options});return{success:true};}};
  await C.remove(api,session,rec(1));await C.remove(api,session,C.fileRecord(file(2,{name:'A & B.pdf',parent_directory_id:'parent-1'})));
  assert.equal(requests[0].path,`/backend-api/conversation/${id(1)}`);
  assert.deepEqual(requests[0].options.body,{is_visible:false});assert.equal(requests[0].options.method,'PATCH');
  const u=new URL(requests[1].path,'https://chatgpt.com');assert.equal(u.pathname,'/backend-api/files/library/files/library-2');assert.equal(u.searchParams.get('file_name'),'A & B.pdf');assert.equal(u.searchParams.get('soft_delete'),'true');assert.equal(u.searchParams.get('parent_directory_id'),'parent-1');
  await assert.rejects(C.remove({json:async()=>({success:false})},session,rec(1)),/explicitly confirm/);
});
test('queue touches only reviewed IDs, skips stale or now-current chats, sequentially',async()=>{
  const deletes=[];
  const api={session:async()=>session,json:async(path,o)=>{const i=Number(path.slice(-12));if(o.method==='PATCH'){deletes.push(i);return{success:true};}return raw(i,i===2?{update_time:later}:{});}};
  const r=await C.run(noProjects(api),session,[rec(1),rec(2),rec(3),rec(4)],opts,{delay:none,current:()=>id(3)});
  assert.deepEqual(deletes,[1,4]);assert.deepEqual(r.results.map(x=>x.status),['confirmed','skipped (changed or protected)','skipped (changed or protected)','confirmed']);
  await assert.rejects(C.run(noProjects(api),session,[rec(1),rec(1)],opts,{delay:none}),/Invalid reviewed/);
  await assert.rejects(C.run(noProjects(api),session,[rec(999)],opts,{delay:none}),/Invalid reviewed/);
});
test('account switch, rate limit and unknown mutation result stop with no retries',async()=>{
  let calls=0;
  await assert.rejects(C.run({session:async()=>({key:'B'}),json:async()=>{calls++;}},session,[rec(1)],opts),/Account/);assert.equal(calls,0);
  const deletes=[];let sessionCalls=0;
  const api={session:async()=>{sessionCalls++;return sessionCalls>2?{key:'B'}:session;},json:async(path,o)=>{if(o.method==='PATCH'){deletes.push(path);return{success:true};}return raw(Number(path.slice(-12)));}};
  const first=await C.run(noProjects(api),session,[rec(1),rec(2),rec(3)],opts,{delay:none});assert.equal(deletes.length,1);assert.match(first.error.message,/Account/);
  const limited={session:async()=>session,json:async(path,o)=>{if(o.method==='PATCH'){calls++;throw new C.RequestError('Rate limited',429,120000);}return raw(Number(path.slice(-12)));}};
  const second=await C.run(noProjects(limited),session,[rec(1),rec(2)],opts,{delay:none});assert.equal(calls,1);assert.equal(second.error.wait,120000);assert.equal(second.results[0].status,'not confirmed');
  const unknown={session:async()=>session,json:async(path,o)=>{if(o.method==='PATCH'){calls++;return{unexpected:true};}return raw(1);}};
  const third=await C.run(noProjects(unknown),session,[rec(1),rec(2)],opts,{delay:none});assert.equal(calls,2);assert.equal(third.results.length,1);assert.match(third.error.message,/explicitly confirm/);
});
test('stop between requests and files rechecked against live metadata',async()=>{
  let stopped=false,deleted=0;
  const api={session:async()=>session,json:async(path,o)=>{if(o.method==='PATCH'){deleted++;return{success:true};}return raw(1);}};
  const result=await C.run(noProjects(api),session,[rec(1),rec(2)],opts,{delay:none,stop:()=>stopped,progress:p=>{if(p.phase==='delete')stopped=true;}});assert.equal(deleted,1);assert.equal(result.stopped,true);
  const files={session:async()=>session,json:async(path,o)=>{if(o.method==='DELETE'){deleted++;return{success:true};}return{items:[file(1,{name:'renamed'}),file(2)],cursor:null};}};
  const a=await C.run(noProjects(files),session,[C.fileRecord(file(1)),C.fileRecord(file(2))],opts,{delay:none});assert.deepEqual(a.results.map(x=>x.status),['skipped (changed or protected)','confirmed']);assert.equal(deleted,2);
});
test('HTTP client restricts destination, keeps credentials in headers, fails on auth / rate limits',async()=>{
  const seen=[];
  const api=C.client(async(url,o)=>{seen.push([url,o]);return {ok:true,status:200,json:async()=>url.endsWith('/api/auth/session')?{accessToken:'only-test-token',user:{id:'u',email:'test@example.test'},account:{id:'a'}}:{success:true}};});
  const s=await api.session();await api.json(`/backend-api/conversation/${id(1)}`,{session:s});
  assert.equal(seen[1][1].headers.Authorization,'Bearer only-test-token');assert.equal(seen[1][1].headers['ChatGPT-Account-Id'],'a');assert.equal(seen[1][1].redirect,'error');assert.equal(seen[1][1].cache,'no-store');
  await assert.rejects(api.json('https://other.test/api/auth/session',{session:s}),/allowlist/);assert.equal(seen.length,2);
  const limited=C.client(async()=>({ok:false,status:429,headers:{get:()=> '123'}}));
  await assert.rejects(limited.session(),e=>e.status===429&&e.wait===123000);
});


test('project association is mandatory, including template IDs, GPTs and absent metadata',()=>{
  for(const extra of [{gizmo_id:projectID},{conversation_template_id:projectID},{gizmo_type:'snorlax'},{project:{id:projectID}},{gizmo_id:undefined},{gizmo_id:''},{gizmo_id:'g-abcdef'},{is_read_only:true}]){
    assert.equal(C.eligible(rec(1,extra),{...opts,includeProtected:true}),false,JSON.stringify(extra));
    assert.equal(C.freshChat(rec(1),raw(1,extra),opts),false,JSON.stringify(extra));
  }
  assert.equal(C.eligible(rec(1),opts),true);
  assert.equal(C.freshChat(rec(1),raw(1),opts),true);
});
test('paginate owned and shared projects, and exclude indexed chats despite null gizmo metadata',async()=>{
  const paths=[];
  const api={json:async(path)=>{paths.push(path);const u=new URL(path,'https://chatgpt.com'),cursor=u.searchParams.get('cursor');
    if(u.pathname.endsWith('/sidebar')){assert.equal(u.searchParams.get('owned_only'),'false');return cursor?{items:[project(sharedID)],cursor:null}:{items:[project(projectID)],cursor:'second'};}
    if(u.pathname.includes(projectID))return cursor==='0'?{items:[{id:id(1)}],cursor:'next'}:{items:[{id:id(2)}],cursor:null};
    if(u.pathname.includes(sharedID))return {items:[{id:id(3)}],cursor:null};
    return {items:[raw(1),raw(2),raw(3),raw(4),raw(5,{gizmo_id:undefined})],total:5};
  }};
  const scan=await C.scanChats(api,session,{archived:false,delay:none});
  assert.equal(scan.projectCount,2);assert.equal(scan.projectChats,3);
  assert.deepEqual(scan.rows.filter(r=>C.eligible(r,opts)).map(r=>r.id),[id(4)]);
  assert.equal(paths.length,6);
});
test('project inventory failure blocks scan and execution, with no mutations',async()=>{
  for(const data of [{items:[]},{items:[],cursor:'next'},{items:[{}],cursor:null},{items:[],cursor:null,has_more:true}]){
    let writes=0;const api={session:async()=>session,json:async(path,o)=>{if(o.method==='PATCH')writes++;return data;}};
    await assert.rejects(C.scanChats(api,session,{delay:none}),/project/i);
    await assert.rejects(C.run(api,session,[rec(1)],opts,{delay:none}),/project/i);
    assert.equal(writes,0);
  }
});
test('recheck project index and fresh detail before deletion; no deletion for moved or ambiguous chats',async()=>{
  const writes=[];
  const api={session:async()=>session,json:async(path,o)=>{
    if(path.includes('/sidebar?'))return {items:[project(projectID)],cursor:null};
    if(path.includes(projectID))return {items:[{id:id(1)}],cursor:null};
    const i=Number(path.slice(-12));
    if(o.method==='PATCH'){writes.push(i);return {success:true};}
    return raw(i,i===2?{gizmo_id:projectID}:i===3?{gizmo_id:undefined}:{});
  }};
  const a=await C.run(api,session,[rec(1),rec(2),rec(3),rec(4)],opts,{delay:none});
  assert.deepEqual(writes,[4]);assert.equal(a.results.filter(r=>r.status.startsWith('skipped')).length,3);
  await assert.rejects(C.remove(api,session,rec(1,{gizmo_id:projectID})),/Invalid deletion target/);
});
test('known project files protected even when listed as owned Library files',async()=>{
  const api={session:async()=>session,json:async(path,o)=>{
    if(path.includes('/sidebar?'))return {items:[project(projectID,[{file_id:'file-1'},{id:'library-2'}])],cursor:null};
    if(o.method==='DELETE')throw new Error('should not delete project files');
    return {items:[file(1),file(2),file(3),file(4,{project_id:projectID})],cursor:null};
  }};
  const a=await C.scanFiles(api,session,{delay:none});assert.deepEqual(a.rows.map(r=>r.id),['library-3']);
  const r=await C.run(api,session,[C.fileRecord(file(1))],opts,{delay:none});assert.equal(r.results[0].status,'skipped (changed or protected)');
  await assert.rejects(C.scanFiles({json:async()=>({items:[{gizmo:{gizmo:{id:projectID}}}],cursor:null})},session,{delay:none}),/file inventory unavailable/i);
});
test('read-only project endpoints and plural detail fallback; no mutation fallback',async()=>{
  let reads=[];const api={json:async path=>{reads.push(path);if(path.includes('/conversations/'))throw new C.RequestError('not found',404);return raw(1);}};
  assert.equal((await C.chatDetail(api,session,id(1))).id,id(1));assert.equal(reads.length,2);
  const c=C.client(async()=>{throw Error('unexpected fetch');});
  await assert.rejects(c.json('/backend-api/gizmos/snorlax/sidebar?owned_only=false',{method:'DELETE',session}),/allowlist/);
  await assert.rejects(c.json('/backend-api/gizmos/'+projectID+'/conversations?cursor=0',{method:'PATCH',session}),/allowlist/);
});


test('cleanup client rejects generation and other POST requests before network I/O', async () => {
  let requests = 0;
  const api = C.client(async () => { requests++; throw new Error('unexpected network'); });
  for (const path of ['/backend-api/conversation','/backend-api/f/conversation','/backend-api/conversation/prepare','/backend-api/conversation/11111111-1111-4111-8111-111111111111','/api/auth/session']) {
    await assert.rejects(api.json(path,{method:'POST',body:{messages:[{role:'user',content:'test'}]}}),/allowlist/);
  }
  assert.equal(requests,0);
});
