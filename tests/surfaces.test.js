'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const C=require('../src/core.js'), M=require('../src/model-labels.js');
const A='11111111-1111-4111-8111-111111111111', task='task_e_test';
const cloud='https://chatgpt.com/codex/cloud/tasks/'+task;
const img=(id,meta={},parent='call')=>({parent,message:{id,author:{role:'tool',name:'image_gen.text2im'},metadata:meta,status:'finished_successfully',create_time:1796000000,content:{content_type:'multimodal_text',parts:[{content_type:'image_asset_pointer',asset_pointer:'sediment://file_secret'}]}}});
test('distinct workflow routes; task routes not branch or cleanup chat IDs',()=>{
 assert.equal(C.sessionInfo(cloud).id,'codex-task:'+task);assert.equal(C.chat(cloud),null);
 assert.equal(C.sessionInfo('https://chatgpt.com/remote/'+task).id,C.sessionInfo(cloud).id);
 assert.equal(C.sessionInfo('https://chatgpt.com/work/c/'+A).id,A);
 assert.equal(C.sessionInfo('https://chatgpt.com/codex/threads/'+A).id,A);
 assert.equal(C.sessionInfo('https://chatgpt.com/remote/'+A).id,'remote-thread:'+A);
 for(const url of ['https://example.com/codex/cloud/tasks/'+task,'https://chatgpt.com/codex/cloud','https://chatgpt.com/work','https://chatgpt.com/backend-api/wham/tasks/'+task])assert.equal(C.sessionInfo(url),null);
});
test('visible generated images use exact tool IDs and explicit parent invocation; no false image-engine attribution',()=>{
 const call={message:{id:'call',author:{role:'assistant'},recipient:'image_gen.text2im',metadata:{model_slug:'gpt-6-2-thinking',thinking_effort:'max'},content:{content_type:'code'}}};
 const records=M.history({mapping:{call,img:img('image'),hidden:img('hidden',{is_visually_hidden_from_conversation:true}),other:img('other',{},'missing'),direct:img('direct',{model_slug:'image-model-reported'},'missing')}},A);
 assert.equal(records.get('image').role,'assistant');assert.equal(records.get('image').createdAt,1796000000000);
 assert.equal(records.get('image').model,'gpt-6-2-thinking');assert.match(M.label(records.get('image')).title,/orchestrating chat model, not image engine/);
 assert.equal(records.get('image').effort,'max');assert.equal(records.has('hidden'),false);assert.equal(records.get('other').model,null);assert.equal(records.get('direct').model,'image-model-reported');
 assert.ok(!JSON.stringify([...records]).includes('file_secret'));
});
const payload={task_id:task,turn_mapping:{u:{id:'user-turn',input_items:[{type:'message',role:'user',content:[{content_type:'text',text:'Please implement the parser.'}]}],created_at:'2026-11-27T12:00:00Z'},a:{turn:{id:'assistant-turn',turn_status:'completed',model:'gpt-6.2',reasoning_effort:'high',created_at:'2026-11-27T12:00:01Z',input_items:[{type:'message',role:'user',content:['Copied context not a new message']}],output_items:[{type:'message',role:'assistant',content:[{content_type:'text',text:'## Results\nThe **parser** works.'}]}]}}}};
test('Codex turn mapping parser, explicit per-turn settings and no copied context',()=>{
 const r=M.taskHistory(payload,task);assert.equal(r.get('user-turn').role,'user');assert.equal(r.get('assistant-turn').role,'assistant');assert.equal(r.get('a'),r.get('assistant-turn'));
 assert.equal(M.label(r.get('assistant-turn')).text,'GPT-6.2 · High');assert.equal(r.get('assistant-turn').createdAt,Date.parse('2026-11-27T12:00:01Z'));
 assert.ok(r.get('assistant-turn').fingerprints.includes(M.fingerprint('Results The parser works.')));assert.ok(!JSON.stringify([...r]).includes('Copied context'));assert.ok(!JSON.stringify([...r]).includes('parser'));
 assert.throws(()=>M.taskHistory({...payload,task_id:'task_wrong'},task));
 assert.throws(()=>M.taskHistory({task:{id:task}},task));
 const detail=M.taskHistory({task:{id:task},current_user_turn:payload.turn_mapping.u,current_assistant_turn:payload.turn_mapping.a.turn},task);assert.equal(detail.get('assistant-turn').model,'gpt-6.2');
});
test('Codex cloud history uses same-origin GET only and falls back to task detail on unsupported turns endpoint',async()=>{
 const calls=[];const fake=async(url,opt)=>{calls.push([url,opt]);if(url.endsWith('/session'))return {ok:true,json:async()=>({accessToken:'fake'})};if(url.endsWith('/turns'))return {ok:false,status:404};return {ok:true,json:async()=>({task:{id:task},current_user_turn:payload.turn_mapping.u,current_assistant_turn:payload.turn_mapping.a.turn})};};
 const r=await M.load('codex-task:'+task,()=>{}, {fetcher:fake,href:cloud});assert.equal(r.get('assistant-turn').model,'gpt-6.2');
 assert.deepEqual(calls.map(x=>x[0]),['https://chatgpt.com/api/auth/session','https://chatgpt.com/backend-api/wham/tasks/'+task+'/turns','https://chatgpt.com/backend-api/wham/tasks/'+task]);assert.ok(calls.every(x=>x[1].method==='GET'));
});
