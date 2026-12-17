const test=require('node:test'),assert=require('node:assert/strict');
const M=require('../src/model-labels');
const chat='11111111-1111-4111-8111-111111111111';
const node=(id,parent,role,parts,more={})=>({parent,message:{id,author:{role},content:{parts},...more}});
const payload=()=>({title:'Test',current_node:'a2',mapping:{root:{parent:null,message:null},u:node('u','root','user',['First question']),t:node('t','u','assistant',['Private analysis'],{recipient:'python'}),a:node('a','t','assistant',['Discarded']),a2:node('a2','t','assistant',['Active answer']),system:node('system','root','system',['System'])}});
test('count and navigator follow active branch only; exclude hidden/internal and alternatives',()=>{
 const records=M.history(payload(),chat);assert.deepEqual(M.messageCount(records),{user:1,assistant:1,total:2});
 assert.deepEqual(M.messageEntries(records).map(x=>[x.key,x.label]),[['user:u','First question'],['assistant:a2','Active answer']]);
 assert.ok(!JSON.stringify([...records]).includes('First question'));
});
test('partial mappings, cycles, missing branch pointer and paginated flat histories never claim a full count',()=>{
 for(const alter of [p=>delete p.current_node,p=>delete p.mapping.root,p=>p.mapping.root.parent='u',p=>p.page_info={has_previous_page:true,has_next_page:false}]) {const p=payload();alter(p);const r=M.history(p,chat);assert.equal(M.messageCount(r),null);assert.equal(M.messageEntries(r),null);}
 const messages=[payload().mapping.u.message,payload().mapping.a2.message];
 assert.equal(M.messageCount(M.history({messages},chat)),null);
 assert.deepEqual(M.messageCount(M.history({messages,page_info:{has_previous_page:false,has_next_page:false}},chat)),{user:1,assistant:1,total:2});
});
test('generated images and attachment-only prompts count; empty placeholders do not',()=>{
 const p=payload();p.mapping.u.message.content.parts=[];p.mapping.u.message.metadata={attachments:[{}]};
 p.mapping.img=node('img','u','tool',[{content_type:'image_asset_pointer',asset_pointer:'x'}],{author:{role:'tool',name:'image_gen'}});
 p.mapping.end=node('end','img','assistant',['']);p.current_node='end';
 assert.deepEqual(M.messageCount(M.history(p,chat)),{user:1,assistant:1,total:2});
});
test('exchanges count prompt/reply pairs once, including multi-record replies; leave pending prompts navigable',()=>{
 const p=payload();p.mapping.a3=node('a3','a2','assistant',['Additional reply']);p.mapping.u2=node('u2','a3','user',['Unanswered prompt']);p.current_node='u2';
 const r=M.history(p,chat), g=M.exchangeEntries(r);
 assert.equal(M.exchangeCount(r),1);
 assert.deepEqual(g.map(x=>[x.number,x.prompt?.key,x.replies.map(y=>y.key)]),[[1,'user:u',['assistant:a2','assistant:a3']],[2,'user:u2',[]]]);
 assert.equal(g[0].prompt.fraction,0);assert.equal(g[0].replies.at(-1).fraction,2/3);assert.equal(g[1].prompt.fraction,1);
});
test('leading assistant-only messages and consecutive unanswered prompts do not fabricate pairs',()=>{
 const messages=[node('intro',null,'assistant',['Welcome']).message,node('u',null,'user',['First']).message,node('u2',null,'user',['Second']).message,node('a',null,'assistant',['Answer']).message];
 const r=M.history({messages,page_info:{has_previous_page:false,has_next_page:false}},chat);
 assert.equal(M.exchangeCount(r),1);assert.deepEqual(M.exchangeEntries(r).map(x=>[x.number,x.prompt?.key,x.replies.map(y=>y.key)]),[[null,undefined,['assistant:intro']],[1,'user:u',[]],[2,'user:u2',['assistant:a']]]);
});
test('exchange counts and navigation require a complete active branch',()=>{
 const p=payload();delete p.current_node;const r=M.history(p,chat);assert.equal(M.exchangeCount(r),null);assert.equal(M.exchangeEntries(r),null);
});
test('exchange status uses exact backend or mounted DOM identity, not ambiguous aliases',()=>{
 const p=payload(), r=M.history(p,chat);
 const row=(key,ids,role='assistant')=>({key,ids,role,el:{isConnected:true,closest:()=>null}});
 const rows=[row('assistant:unit:0:assistant',['a2']),row('assistant:ambiguous',['a2','a']),row('assistant:missing',['unknown'])];
 assert.deepEqual([...M.historyMarks(r,rows,new Set(['user:u','assistant:unit:0:assistant','assistant:ambiguous','assistant:missing','assistant:u']))],[r.get('u'),r.get('a2')]);
 assert.equal(M.historyMarks(r,rows,new Set(['assistant:ambiguous'])).size,0);
});
