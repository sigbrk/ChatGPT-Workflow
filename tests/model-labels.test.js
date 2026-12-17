const test = require('node:test');
const assert = require('node:assert/strict');
const M = require('../src/model-labels.js');
const A='11111111-1111-4111-8111-111111111111', B='22222222-2222-4222-8222-222222222222';
const entry=(id, metadata, role='assistant',status='finished_successfully')=>({message:{id,author:{role},metadata,status,content:{parts:['private text']}}});
test('historical model attribution prefers resolved slug and does not retain content or tokens',()=>{
 const records=M.history({conversation_id:A,mapping:{a:entry('a',{resolved_model_slug:'gpt-6-2-thinking',model_slug:'gpt-6-thinking',requested_model_slug:'gpt-5-6-thinking',default_model_slug:'gpt-5-6-thinking',thinking_effort:'max',secret:'private'}),u:entry('u',{model_slug:'other'},'user'),b:entry('b',{model_slug:'gpt-6-2-instant'})}},A);
 assert.deepEqual([...records.keys()],['a','u','b']);
 assert.equal(records.get('u').model,undefined);
 assert.equal(M.label(records.get('a'),{model:'wrong-page'}).text,'GPT-6.2 Thinking · Extra High');
 assert.match(M.label(records.get('a')).title,/Requested model: gpt-5-6-thinking/);
 assert.match(M.label(records.get('a')).title,/Requested and reported models differ/);
 assert.equal(M.label(records.get('b')).text,'GPT-6.2 Instant · effort unknown');
 assert.ok(!JSON.stringify([...records]).includes('private'));
 assert.throws(()=>M.history({conversation_id:B,mapping:{}},A));
 assert.throws(()=>M.history({conversation_id:A,mapping:[]},A));
});
test('do not guess actual model or effort from selected model, duration or invalid metadata',()=>{
 const meta=M.metadata({default_model_slug:'gpt-6-2-thinking',requested_model_slug:'gpt-6-2-thinking',thinking_effort:'<script>',finished_duration_sec:100,reasoning_status:'is_reasoning'});
 assert.equal(M.label(meta).text,'Model unknown · effort unknown');
 assert.equal(M.label(meta,{model:'gpt-4o-mini'}).text,'GPT-4o Mini · effort unknown');
 assert.match(M.label(meta,{model:'gpt-4o-mini'}).title,/Page attribute/);
 assert.equal(M.prettyEffort('extended','gpt-6-2-thinking'),'High');
 assert.equal(M.prettyEffort('standard','gpt-6-2-thinking'),'Medium');
 assert.equal(M.prettyEffort('extended','gpt-6-pro'),'Extended');
 assert.equal(M.prettyEffort('max','unknown-model'),'Max');
 assert.equal(M.metadata({reasoning:{effort:'high'}}).effort,'high');
});
test('multi-ID attribution requires agreement on all fields',()=>{
 const a={model:'gpt-6-2',effort:'standard'},b={...a,effort:'extended'};
 const records=new Map([['a',a],['b',b],['c',{...a}]]);
 assert.equal(M.recordFor(records,['a','b']),undefined);
 assert.equal(M.recordFor(records,['a','missing']),undefined);
 assert.equal(M.recordFor(records,['missing','a']),undefined);
 assert.equal(M.recordFor(records,['a','c']),a);
});
function row(key,role='assistant'){
 const el={querySelectorAll:()=>[],getAttribute:()=>null,closest:()=>null,parentElement:null};
 return {key:role+':'+key,role,el,shell:el};
}
function fake(read){
 let clock=0, seq=0, route=A, visible=true, paints=0;const timers=new Map();
 const c=M.controller({read,visible:()=>visible,current:()=>route,repaint:()=>paints++,now:()=>clock,setTimer:(fn,ms)=>{timers.set(++seq,{fn,at:clock+ms});return seq;},clearTimer:k=>timers.delete(k),interval:8000});
 return {c,timers,route:v=>route=v,show:v=>visible=v,paints:()=>paints,async next(){const [k,t]=[...timers.entries()].sort((a,b)=>a[1].at-b[1].at)[0]||[];if(!t)return false;timers.delete(k);clock=t.at;t.fn();for(let i=0;i<5;i++)await Promise.resolve();return true;}};
}
test('visible current chat only; fetch once for loaded history and refresh new IDs, bounded retries',async()=>{
 let calls=0;const record={model:'gpt-6-2-thinking',effort:'extended',complete:true};
 const h=fake(async()=>{calls++;return new Map([['a',record],...(calls>=3?[['b',{...record,effort:'max'}]]:[])]);});
 h.show(false);h.c.sync(A,[row('a')],true);assert.equal(h.timers.size,0);
 h.show(true);h.c.sync(A,[row('a')],true);await h.next();assert.equal(calls,1);
 assert.equal(h.c.forRow(row('a')).text,'GPT-6.2 Thinking · High');
 h.c.sync(A,[row('a')],true);assert.equal(h.timers.size,0);
 h.c.sync(A,[row('b')],true);await h.next();await h.next();assert.equal(calls,3);
 assert.equal(h.c.forRow(row('b')).text,'GPT-6.2 Thinking · Extra High');
 h.c.sync(A,[row('missing')],true);await h.next();await h.next();await h.next();assert.equal(calls,6);assert.equal(h.timers.size,0);
 h.c.sync(A,[row('missing')],true);assert.equal(h.timers.size,0);
 h.c.sync(A,[row('c')],false);assert.equal(h.timers.size,0);
});
test('navigation discards stale in-flight metadata and clears route-specific records',async()=>{
 let resolve;const h=fake(()=>new Promise(r=>resolve=r));
 h.c.sync(A,[row('a')],true);await h.next();h.route(B);h.c.sync(B,[row('a')],true);
 resolve(new Map([['a',{model:'wrong-old-chat',complete:true}]]));await Promise.resolve();await Promise.resolve();
 assert.equal(h.c.forRow(row('a')).text,'Model unknown · effort unknown');
 assert.equal(h.timers.size,1);
});
test('rate limits stop automatic requests; explicit refresh respects cooldown',async()=>{
 let calls=0;const h=fake(async()=>{calls++;throw Object.assign(new Error('rate limit'),{status:429,wait:60000});});
 h.c.sync(A,[row('a')],true);await h.next();assert.equal(calls,1);assert.equal(h.timers.size,0);
 h.c.sync(A,[row('b')],true);assert.equal(h.timers.size,0);
 h.c.retry();assert.ok([...h.timers.values()][0].at>=60000);await h.next();assert.equal(calls,2);
});

test('read-only history accepts omitted redundant ID, maps aliases, rejects explicit mismatches',()=>{
 const data={mapping:{'tree-node':{id:'other-node',...entry('answer',{model_slug:'gpt-6-2-thinking'})}}};
 const r=M.history(data,A);
 assert.equal(r.get('tree-node'),r.get('answer'));
 assert.equal(r.get('other-node'),r.get('answer'));
 assert.throws(()=>M.history({...data,conversation_id:A,id:B},A),e=>e.code==='conversation-id-mismatch');
 assert.throws(()=>M.history({conversation_id:A},A),e=>e.code==='mapping-missing');
});
test('same exchange effort consensus; no inheritance across turns or conflicting effort',()=>{
 const a=entry('final',{model_slug:'gpt-6-2-thinking',turn_exchange_id:'exchange-1'});
 const thought=entry('thought',{model_slug:'gpt-6-2-thinking',thinking_effort:'extended',turn_exchange_id:'exchange-1'});
 thought.message.content.content_type='thoughts';
 const other=entry('other',{model_slug:'gpt-6-2-thinking',turn_exchange_id:'exchange-2'});
 const data={mapping:{a,thought,other}};
 const r=M.history(data,A);
 assert.equal(r.get('final').effort,'extended');
 assert.equal(r.get('other').effort,null);
 assert.equal(M.recordFor(r,['thought','final']),r.get('final'));
 assert.match(M.label(r.get('final')).title,/same exchange: thinking_effort/);
 assert.equal(M.recordFor(r,['final','not-found']),undefined);
 const conflict=entry('conflict',{thinking_effort:'max',turn_exchange_id:'exchange-1'});
 assert.equal(M.history({mapping:{...data.mapping,conflict}},A).get('final').effort,null);
});
test('metadata GET reader singular route, modern auth variants, explicit project routing headers and sanitized trace',async()=>{
 const calls=[],trace=[];
 const f=async(url,options)=>{calls.push({url,options});return {ok:true,status:200,json:async()=>url.endsWith('/session')?{access_token:'SECRET',account_id:'account-1'}:{mapping:{a:entry('answer',{model_slug:'gpt-6-2'})}}};};
 const project='g-p-'+ 'a'.repeat(32);
 const r=await M.load(A,patch=>trace.push(patch),{fetcher:f,href:`https://chatgpt.com/g/${project}/c/${A}`});
 assert.equal(r.get('answer').model,'gpt-6-2');
 assert.equal(calls.length,2);
 assert.equal(calls[1].url,'https://chatgpt.com/backend-api/conversation/'+A);
 assert.equal(calls[1].options.headers.Authorization,'Bearer SECRET');
 assert.equal(calls[1].options.headers['ChatGPT-Project-Id'],project);
 assert.equal(calls[1].options.headers['ChatGPT-Account-Id'],'account-1');
 assert.equal(calls[1].options.headers['X-OpenAI-Target-Route'],'/backend-api/conversation/{conversation_id}');
 assert.ok(calls.every(c=>c.options.method==='GET'&&c.options.credentials==='include'&&c.options.redirect==='error'));
 assert.ok(!JSON.stringify(trace).includes('SECRET')&&!JSON.stringify(trace).includes('account-1')&&!JSON.stringify(trace).includes(A));
});
test('alternate route used for unsupported or missing mapping only; HTTP errors surfaced',async()=>{
 for(const first of [404,405,200,401,403,429]){
  const calls=[];
  const f=async(url)=>{calls.push(url);if(url.endsWith('/session'))return {ok:true,status:200,json:async()=>({accessToken:'SECRET'})};if(url.includes('/conversation/'))return {ok:first===200,status:first,json:async()=>({})};return {ok:true,status:200,json:async()=>({mapping:{a:entry('a',{model_slug:'gpt-6-2'})}})};};
  if([404,405,200].includes(first)) {assert.equal((await M.load(A,()=>{},{fetcher:f})).get('a').model,'gpt-6-2');assert.equal(calls.length,3);}
  else{await assert.rejects(M.load(A,()=>{},{fetcher:f}),e=>e.stage==='history'&&e.status===first);assert.equal(calls.length,2);}
 }
});
test('failure diagnostics do not expose underlying exception text or message identities',async()=>{
 const h=fake(async()=>{throw Object.assign(new Error('SECRET'),{stage:'session',code:'http-error',status:403});});
 h.c.sync(A,[row('private-message-id')],true);await h.next();
 const report=h.c.report([row('private-message-id')]);
 assert.equal(report.status,403);assert.equal(report.blocked,true);assert.equal(report.assistantRows,1);
 assert.ok(!JSON.stringify(report).includes('SECRET')&&!JSON.stringify(report).includes('private-message-id'));
 assert.match(h.c.forRow(row('private-message-id')).title,/HTTP 403/);
});

test('creation timestamps are exact server times for both message roles, not update or duration',()=>{
 const u=entry('u',{},'user'), a=entry('a',{finished_duration_sec:123}), missing=entry('missing',{}), hidden=entry('tool-call',{},'assistant');
 u.message.create_time=1700000000.125; a.message.create_time=1700000030.5; missing.message.update_time=1700000040; hidden.message.create_time=1700000020; hidden.message.recipient='python';
 const r=M.history({mapping:{u,a,missing,hidden}},A);
 assert.equal(M.timestampForRow(r,row('u','user')),1700000000125);
 assert.equal(M.timestampForRow(r,row('a')),1700000030500);
 assert.equal(M.timestampForRow(r,row('a','user')),null);
 assert.equal(M.timestampForRow(r,row('missing')),null);
 assert.equal(M.timestampForRow(r,row('tool-call')),null);
 for(const x of [null,undefined,'',true,NaN,Infinity,-100,'junk',1700000000000]) assert.equal(M.creationTime(x),null);
 assert.equal(M.creationTime('1700000000.125'),1700000000125);
 assert.equal(M.formatTime(null),null);
 assert.match(M.formatTime(1700000000125).title,/2023-11-14T22:13:20\.125Z/);
});
test('timestamp attribution respects explicit IDs, visible records and ambiguity',()=>{
 const r=new Map([['a',{role:'assistant',createdAt:1000}],['b',{role:'assistant',createdAt:2000}],['thought',{role:'assistant',createdAt:500,hidden:true}],['u',{role:'user',createdAt:3000}]]);
 function search(ids,role='assistant') {const x=row('fallback',role);x.el.getAttribute=k=>k==='data-chatgpt-search-message-ids'?JSON.stringify(ids):null;return x;}
 assert.equal(M.timestampForRow(r,search(['thought','a'])),1000);
 assert.equal(M.timestampForRow(r,search(['a','b'])),null);
 assert.equal(M.timestampForRow(r,search(['a','unknown'])),null);
 assert.equal(M.timestampForRow(r,search(['u'],'user')),3000);
 assert.equal(M.timestampForRow(r,search(['u','a'],'user')),null);
});
test('prompt-only view fetches timestamp using shared controller and keeps counts anonymous',async()=>{
 let calls=0;const h=fake(async()=>{calls++;return new Map([['u',{role:'user',createdAt:1700000000125,complete:true}]]);});
 h.c.sync(A,[row('u','user')],true,false);assert.equal(h.timers.size,0);
 h.c.sync(A,[row('u','user')],true,true);await h.next();assert.equal(calls,1);
 assert.match(h.c.timeForRow(row('u','user')).title,/2023-11-14T22:13:20\.125Z/);
 h.c.sync(A,[row('u','user')],true,true);assert.equal(h.timers.size,0);
 assert.equal(h.c.report([row('u','user')]).userRowsWithTime,1);
 h.route(B);h.c.sync(B,[row('u','user')],true,true);assert.equal(h.c.timeForRow(row('u','user')),null);
});
