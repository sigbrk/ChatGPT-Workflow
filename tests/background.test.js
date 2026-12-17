'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm'), fs = require('node:fs'), path = require('node:path');
const C = require('../src/core.js');
function harness() {
  function event() { const handlers = []; return { addListener(f) { handlers.push(f); }, async emit(...args) { for (const h of handlers) await h(...args); }, handlers }; }
  function area() { const data = {}; return { data, async get(k) { return Object.hasOwn(data, k) ? { [k]: structuredClone(data[k]) } : {}; }, async set(v) { Object.assign(data, structuredClone(v)); }, async remove(k) { delete data[k]; } }; }
  const local = area(), session = area(), tabs = new Map(), calls = [], ext = [];
  let id = 20;
  const b = { storage: { local, session }, runtime: { onMessage: event(), getURL: () => 'moz-extension://test/', async sendMessage(extension, message) { ext.push([extension, message]); return true; } }, webNavigation: { onCreatedNavigationTarget: event(), onCommitted: event(), onHistoryStateUpdated: event() }, tabs: {
    onCreated: event(), onUpdated: event(), onRemoved: event(), async get(id) { if (!tabs.has(id)) throw Error('missing tab'); return { ...tabs.get(id) }; },
    async query(q) { return [...tabs.values()].filter(t => t.windowId === q.windowId && t.url.startsWith('https://chatgpt.com/')).map(t => ({ ...t })); },
    async create(opts) { calls.push(['create', opts]); const tab = { id: ++id, index: opts.index ?? tabs.size, incognito: false, pinned: false, ...opts }; tabs.set(tab.id, tab); return { ...tab }; },
    async update(id, opts) { calls.push(['update', id, opts]); Object.assign(tabs.get(id), opts); return { ...tabs.get(id) }; }
  } };
  const ctx = vm.createContext({ browser: b, console, URL });
  for (const f of ['core.js', 'background.js']) vm.runInContext(fs.readFileSync(path.join(__dirname, '../src', f), 'utf8'), ctx, { filename: f });
  const add = (id, slug, attrs = {}) => { const t = { id, url: `https://chatgpt.com/c/${slug}`, windowId: 1, cookieStoreId: 'firefox-container-2', index: id, pinned: false, incognito: false, ...attrs }; tabs.set(id, t); return t; };
  const send = async (id, msg) => b.runtime.onMessage.handlers[0](msg, { tab: { ...tabs.get(id) }, frameId: 0, url: tabs.get(id).url });
  const arm = async (t, point = 'assistant:m') => send(t.id, { type: 'branch-intent', url: t.url, title: 'Parent chat', at: Date.now(), point });
  return { b, tabs, calls, ext, local, session, add, send, arm };
}
test('open background chat, preserve container, serialize two resolve writes', async () => {
  const h = harness(); const a = h.add(1, 'parent'); h.add(2, 'parent');
  assert.equal((await h.send(a.id, { type: 'open', url: 'https://chatgpt.com/', active: false })).ok, true);
  assert.deepEqual(JSON.parse(JSON.stringify(h.calls[0][1])), { url: 'https://chatgpt.com/', active: false, windowId: 1, cookieStoreId: 'firefox-container-2', openerTabId: 1 });
  await Promise.all([h.send(1, { type: 'resolve', url: a.url, mode: 'add', keys: ['user:a'] }), h.send(2, { type: 'resolve', url: a.url, mode: 'add', keys: ['assistant:b'] })]);
  assert.deepEqual(h.local.data[C.resolvedKey('parent')], ['user:a', 'assistant:b']);
});
test('capture a new-tab native branch without sidebar history, attach to actual parent', async () => {
  const h = harness(); const a = h.add(1, 'parent'); await h.arm(a);
  const child = h.add(2, 'child', { openerTabId: 1 });
  await h.b.webNavigation.onCreatedNavigationTarget.emit({ sourceTabId: 1, sourceFrameId: 0, tabId: 2, url: child.url });
  assert.equal(h.local.data[C.TREE].child.parent, 'parent');
  assert.equal(h.local.data[C.TREE].child.point, 'assistant:m');
  assert.ok(h.ext.some(([, m]) => m.type === 'attach' && m.parent === 1 && m.child === 2));
  assert.equal(h.calls.filter(c => c[0] === 'create').length, 0);
});
test('same-tab branch reopens original and sets opener, with same container', async () => {
  const h = harness(); const a = h.add(1, 'parent'); await h.arm(a);
  a.url = 'https://chatgpt.com/c/child';
  await h.b.webNavigation.onHistoryStateUpdated.emit({ frameId: 0, tabId: 1, url: a.url });
  assert.equal(h.local.data[C.TREE].child.parent, 'parent');
  const reopened = h.calls.find(c => c[0] === 'create');
  assert.equal(reopened[1].url, 'https://chatgpt.com/c/parent');
  assert.equal(reopened[1].active, false);
  assert.equal(reopened[1].cookieStoreId, a.cookieStoreId);
  assert.equal(h.tabs.get(1).openerTabId, 21);
});
test('unrelated normal chat navigation cancels intent; normal visits do not create branches', async () => {
  const h = harness(); const a = h.add(1, 'parent'); await h.arm(a);
  await h.send(1, { type: 'cancel-branch' });
  a.url = 'https://chatgpt.com/c/unrelated';
  await h.b.webNavigation.onHistoryStateUpdated.emit({ frameId: 0, tabId: 1, url: a.url });
  assert.equal(h.local.data[C.TREE], undefined);
});
test('manual parent linking rejects a cycle and can be unlinked', async () => {
  const h = harness(); const a = h.add(1, 'a'); const b = h.add(2, 'b');
  assert.equal((await h.send(2, { type: 'link-parent', url: b.url, parent: a.url, title: 'B' })).ok, true);
  assert.equal((await h.send(1, { type: 'link-parent', url: a.url, parent: b.url, title: 'A' })).ok, false);
  assert.equal((await h.send(2, { type: 'unlink-parent', url: b.url })).ok, true);
  assert.equal(h.local.data[C.TREE].b.parent, undefined);
});
test('navigation target event arriving before branch intent still correlates', async () => {
  const h = harness(); const a = h.add(1, 'parent'); const b = h.add(2, 'child');
  await h.b.webNavigation.onCreatedNavigationTarget.emit({ sourceTabId: 1, sourceFrameId: 0, tabId: 2, url: b.url });
  assert.equal(h.local.data[C.TREE], undefined);
  await h.arm(a);
  assert.equal(h.local.data[C.TREE].child.parent, 'parent');
});
test('group open family keeps container boundaries', async () => {
  const h = harness(); const a = h.add(1, 'a'); const b = h.add(2, 'b');
  h.add(3, 'b', { cookieStoreId: 'firefox-container-9' });
  await h.send(2, { type: 'link-parent', url: b.url, parent: a.url });
  h.calls.length = 0;
  const r = await h.send(1, { type: 'group-open', url: a.url });
  assert.equal(r.value, 1);
  assert.ok(h.calls.some(c => c[0] === 'update' && c[1] === 2 && c[2].openerTabId === 1));
  assert.ok(!h.calls.some(c => c[1] === 3));
});

test('diagnostics responds to extension UI and ChatGPT content script', async () => {
  const h = harness(); const a = h.add(1, 'a');
  const content = await h.send(a.id, {type:'diagnostics'});
  assert.equal(content.ok, true);
  assert.equal(content.value.sessionStorage, true);
  const ui = await h.b.runtime.onMessage.handlers[0]({type:'diagnostics'}, {url:'moz-extension://test/src/popup.html'});
  assert.equal(ui.ok, true);
  const foreign = await h.b.runtime.onMessage.handlers[0]({type:'diagnostics'}, {url:'https://other.example',frameId:0,tab:{id:1}});
  assert.equal(foreign.ok, false);
});

test('section completion is durable, serialized, validated and independent of resolved messages and other chats', async () => {
  const h = harness(), a = h.add(1, 'parent'); h.add(2, 'parent'); const b = h.add(3, 'other');
  const s1 = C.sectionKey('assistant:m', [[2,'First']], 0), s2 = C.sectionKey('assistant:m', [[2,'Second']], 0);
  const mark = (id, url, mode, keys) => h.send(id, { type: 'complete-section', url, mode, keys });
  await h.send(1, { type:'resolve', url:a.url, mode:'add', keys:['assistant:old'] });
  await Promise.all([mark(1,a.url,'add',[s1,'assistant:not-a-section']), mark(2,a.url,'add',[s2])]);
  await mark(3,b.url,'add',[s1]);
  assert.deepEqual(h.local.data[C.completedKey('parent')], [s1,s2]);
  assert.deepEqual(h.local.data[C.completedKey('other')], [s1]);
  await mark(1,a.url,'remove',[s1]);
  assert.deepEqual(h.local.data[C.completedKey('parent')], [s2]);
  await mark(1,a.url,'clear',[]);
  assert.equal(h.local.data[C.completedKey('parent')], undefined);
  assert.deepEqual(h.local.data[C.resolvedKey('parent')], ['assistant:old']);
  assert.deepEqual(h.local.data[C.completedKey('other')], [s1]);
  await h.local.set({[C.SETTINGS]:{sections:false}});
  assert.equal((await mark(1,a.url,'add',[s1])).ok,false);
});

test('bookmarks persist across tabs and chat boundaries, with no resolution changes', async () => {
  const h = harness(); const a=h.add(1,'same'); h.add(2,'same'); const b=h.add(3,'other');
  const mark=(tab,url,key,mode='add')=>h.send(tab,{type:'bookmark',url,mode,record:{key,label:key}});
  await h.send(1,{type:'resolve',url:a.url,mode:'add',keys:['user:a']});
  const results=await Promise.all([mark(1,a.url,'user:a'),mark(2,a.url,'assistant:b')]);
  assert.ok(results.every(r=>r.ok));
  assert.deepEqual(h.local.data[C.bookmarksKey('same')].map(r=>r.key),['assistant:b','user:a']);
  assert.equal((await mark(3,a.url,'user:x')).ok,false);
  await mark(3,b.url,'user:a'); await mark(2,a.url,'user:a','remove');
  assert.deepEqual(h.local.data[C.bookmarksKey('other')].map(r=>r.key),['user:a']);
  assert.deepEqual(h.local.data[C.bookmarksKey('same')].map(r=>r.key),['assistant:b']);
  assert.deepEqual(h.local.data[C.resolvedKey('same')],['user:a']);
  await h.local.set({[C.SETTINGS]:{bookmarks:false}});
  assert.equal((await mark(1,a.url,'user:x')).ok,false);
});

test('workpoint writes serialize across tabs, reject stale notes and foreign chat IDs, preserve bookmarks', async () => {
  const h = harness(); const a = h.add(1,'a'); h.add(2,'a'); const b = h.add(3,'b');
  const wp = (id,url,mode,value,expected) => h.send(id,{type:'workpoint',url,mode,value,expected});
  await h.send(1,{type:'bookmark',url:a.url,mode:'add',record:{key:'assistant:other',label:'Bookmark'}});
  const [mark,note] = await Promise.all([wp(1,a.url,'set-resume',{key:'assistant:m',label:'Resume'}),wp(2,a.url,'set-note','Review output','')]);
  assert.ok(mark.ok && note.ok);
  const k = C.workpointKey('a');
  assert.equal(h.local.data[k].note,'Review output'); assert.equal(h.local.data[k].resume.key,'assistant:m');
  assert.equal((await wp(2,a.url,'set-note','Overwritten','')).ok,false);
  assert.equal((await wp(3,a.url,'set-note','Wrong chat','Review output')).ok,false);
  assert.equal((await wp(3,b.url,'set-note','Other chat','')).ok,true);
  assert.equal(h.local.data[C.workpointKey('b')].note,'Other chat');
  assert.equal((await wp(2,a.url,'set-resume',{key:'user:new'})).ok,true);
  assert.equal((await wp(1,a.url,'clear-resume',null,'assistant:m')).ok,false);
  assert.equal((await wp(2,a.url,'clear-resume',null,'user:new')).ok,true);
  assert.equal((await wp(1,a.url,'set-note','','Review output')).ok,true);
  assert.equal(h.local.data[k],undefined);
  assert.equal(h.local.data[C.bookmarksKey('a')][0].key,'assistant:other');
  await h.local.set({[C.SETTINGS]:{workpoints:false}});
  assert.equal((await wp(1,a.url,'set-note','Disabled','')).ok,false);
});

test('section resume lifecycle is serialized with message and section marks across tabs', async () => {
  const h = harness(), a = h.add(1,'heading'); h.add(2,'heading');
  const key = 'assistant:answer';
  const parent = C.sectionKey(key,[[2,'Parent']],0), child = C.sectionKey(key,[[2,'Parent'],[3,'Child']],0), sibling = C.sectionKey(key,[[2,'Other']],0);
  const wp = (id,mode,value,expected) => h.send(id,{type:'workpoint',url:a.url,mode,value,expected});
  const mark = (type,mode,keys) => h.send(2,{type,url:a.url,mode,keys});
  const storeKey = C.workpointKey('heading');
  const target = {key,section:child,ancestors:[parent],label:'Child'};
  assert.ok((await wp(1,'set-note','Keep note','')).ok);
  assert.ok((await wp(1,'set-resume',target)).ok);
  assert.ok((await mark('complete-section','add',[sibling])).ok);
  assert.equal(h.local.data[storeKey].resume.section,child);
  assert.ok((await mark('complete-section','add',[parent])).ok);
  assert.deepEqual(h.local.data[storeKey],{resume:null,note:'Keep note'});
  assert.equal((await wp(1,'set-resume',target)).ok,false);
  assert.ok((await mark('complete-section','remove',[parent])).ok);
  assert.ok((await wp(1,'set-resume',target)).ok);
  assert.ok((await mark('complete-section','add',[child])).ok);
  assert.equal(h.local.data[storeKey].resume,null);
  assert.ok((await mark('complete-section','clear',[])).ok);
  assert.ok((await wp(1,'set-resume',target)).ok);
  assert.ok((await mark('resolve','add',['user:prompt',key])).ok);
  assert.deepEqual(h.local.data[storeKey],{resume:null,note:'Keep note'});
  assert.equal((await wp(1,'set-resume',target)).ok,false);
  assert.ok((await mark('resolve','clear',[])).ok);
  assert.ok((await wp(1,'set-resume',{key,label:'Whole message'})).ok);
  // A section completion does not remove a resume point for the whole message.
  assert.ok((await mark('complete-section','add',[child])).ok);
  assert.equal(h.local.data[storeKey].resume.key,key);
  // Resolution wins regardless of which serialized request reaches the background first.
  await Promise.all([wp(1,'set-resume',{key,label:'Whole message'}),mark('resolve','add',[key])]);
  assert.deepEqual(h.local.data[storeKey],{resume:null,note:'Keep note'});
});

test('removed prompt handoffs are rejected even with legacy settings and queued jobs', async () => {
  const h=harness(); h.add(1,'parent'); h.add(2,'other');
  await h.local.set({[C.SETTINGS]:{askNewSession:true,autoSendSelection:true}});
  assert.equal((await h.send(1,{type:'ask-new-session',text:'Never send',autoSend:true,active:true})).ok,false);
  assert.equal(h.calls.length,0);
  h.tabs.get(2).url='https://chatgpt.com/';
  h.session.data[C.HANDOFF]={2:{kind:'prompt',text:'Old queued prompt',autoSend:true,expires:Date.now()+50000,windowId:h.tabs.get(2).windowId,cookieStoreId:h.tabs.get(2).cookieStoreId}};
  assert.equal((await h.send(2,{type:'take-handoff'})).value,null);
  assert.equal(h.session.data[C.HANDOFF],undefined);
});
test('branch jobs are one-shot and reject expired, redirected, disabled and wrong-container targets', async () => {
  const h=harness(); const a=h.add(1,'parent');
  for (const condition of ['expired','redirected','container','closed','disabled']) {
    await h.local.set({[C.SETTINGS]:{}});
    const r=await h.send(1,{type:'branch-new-tab',url:a.url,record:{key:'assistant:m'},branch:'chat'}); assert.equal(r.ok,true);const id=r.value.tabId;
    if(condition==='expired')h.session.data[C.HANDOFF][id].expires=Date.now()-1;
    if(condition==='redirected')h.tabs.get(id).url='https://chatgpt.com/c/other';
    if(condition==='container')h.tabs.get(id).cookieStoreId='firefox-default';
    if(condition==='closed')await h.b.tabs.onRemoved.emit(id);
    if(condition==='disabled')await h.local.set({[C.SETTINGS]:{newTabs:false}});
    assert.equal((await h.send(id,{type:'take-handoff'})).value,null,condition);
  }
});
test('branch replay handoff retains exact chat and message identity with no mutation of source tab', async () => {
  const h=harness(); const a=h.add(1,'parent');
  for (const branch of ['chat','work']) {
    const r=await h.send(1,{type:'branch-new-tab',url:a.url,record:{key:'assistant:m',label:'private text',fraction:.4},branch,active:false});
    assert.ok(r.ok); const id=r.value.tabId;
    assert.equal(h.tabs.get(id).url,a.url); assert.equal(h.tabs.get(id).active,false); assert.equal(h.tabs.get(id).openerTabId,1);
    const job=(await h.send(id,{type:'take-handoff'})).value;
    assert.equal(job.branch,branch); assert.equal(job.record.key,'assistant:m'); assert.equal(job.record.label,'Branch point');
    assert.equal((await h.send(id,{type:'take-handoff'})).value,null);
    assert.equal(h.tabs.get(1).url,a.url);
  }
  assert.equal((await h.send(1,{type:'branch-new-tab',url:'https://chatgpt.com/c/other',record:{key:'assistant:m'},branch:'chat'})).ok,false);
});
test('cloud task workflow storage uses distinct namespace, rejects wrong-session updates', async()=>{
 const h=harness(),url='https://chatgpt.com/codex/cloud/tasks/task_e_example',a=h.add(1,'unused',{url});
 const key='codex-task:task_e_example';const r=await h.send(a.id,{type:'bookmark',url,mode:'add',record:{key:'assistant:turn-a',label:'Example'}});
 assert.equal(r.ok,true);assert.equal(h.local.data[C.bookmarksKey(key)][0].key,'assistant:turn-a');
 const wp=await h.send(a.id,{type:'workpoint',url,mode:'set-resume',value:{key:'assistant:turn-a',label:'Example'}});assert.equal(wp.ok,true);
 const resolve=await h.send(a.id,{type:'resolve',url,mode:'add',keys:['assistant:turn-a']});assert.equal(resolve.ok,true);assert.equal(h.local.data[C.workpointKey(key)].resume,null);
 const bad=await h.send(a.id,{type:'resolve',url:'https://chatgpt.com/c/unrelated',mode:'add',keys:['assistant:turn-a']});assert.equal(bad.ok,false);
});
