'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const C = require('../src/core.js');
const A = C.chat('https://chatgpt.com/c/parent-id'), B = C.chat('https://chatgpt.com/c/child-id'), D = C.chat('https://chatgpt.com/g/g-p/project');
test('strict same-origin navigation; project conversation URLs and query retention', () => {
  assert.deepEqual(C.chat('https://chatgpt.com/g/g-project/c/child-id?x=1'), { id: 'child-id', url: 'https://chatgpt.com/g/g-project/c/child-id' });
  assert.equal(D, null);
  for (const url of ['https://chatgpt.com.evil.test/c/a', 'http://chatgpt.com/c/a', 'javascript:alert(1)', 'https://user@chatgpt.com/c/a', undefined, '', 'https://chatgpt.com/share/a']) assert.equal(C.chat(url), null);
  assert.equal(C.navigable('https://chatgpt.com/?model=foo'), 'https://chatgpt.com/?model=foo');
  assert.equal(C.navigable('https://chatgpt.com/g/g-p/project'), 'https://chatgpt.com/g/g-p/project');
  assert.equal(C.navigable('https://chatgpt.com/settings'), null);
});
test('range selection is bidirectional and fails if an endpoint unloaded', () => {
  const ids = ['user:a', 'assistant:b', 'user:c'];
  assert.deepEqual(C.range(ids, ids[2], ids[0]), ids);
  assert.equal(C.range(ids, 'unloaded', ids[1]), null);
});
test('resolve state is idempotent and adjacent runs are reversible', () => {
  const ids = ['user:a', 'assistant:b', 'user:c', 'assistant:d'];
  const state = C.updateResolved([ids[0]], 'add', [ids[0], ids[1], ids[3]]);
  assert.deepEqual(state, [ids[0], ids[1], ids[3]]);
  assert.deepEqual(C.runs(ids, new Set(state)), [[ids[0], ids[1]], [ids[3]]]);
  assert.deepEqual(C.updateResolved(state, 'remove', [ids[0], ids[1]]), [ids[3]]);
  assert.deepEqual(C.updateResolved(state, 'clear'), []);
});
test('persistent tree, nested descendants, cycle rejection and unlink', () => {
  const E = C.chat('/c/leaf-id');
  let t = C.link({}, B, A, { parentTitle: 'Main', childTitle: 'Troubleshoot' });
  t = C.link(t, E, B, { childTitle: 'Leaf' });
  assert.deepEqual(C.family(t, E.id).map(n => [n.id, n.depth]), [[A.id, 0], [B.id, 1], [E.id, 2]]);
  assert.throws(() => C.link(t, A, E), /cycle/);
  assert.throws(() => C.link(t, A, A), /cycle/);
  assert.equal(C.node(t, A, 'ChatGPT').title, 'Main');
  assert.deepEqual(C.family(C.unlink(t, B.id), E.id).map(n => n.id), [B.id, E.id]);
});
test('branch correlation rejects unrelated tab, parent URL, and expired intent', () => {
  const intent = { source: 4, parent: A, at: 10000 };
  assert.equal(C.candidate(intent, { chat: B, tabId: 4, at: 10001 }, 10001), true);
  assert.equal(C.candidate(intent, { chat: B, tabId: 5, source: 4, at: 10001 }, 10001), true);
  assert.equal(C.candidate(intent, { chat: B, tabId: 5, source: 6, at: 10001 }, 10001), false);
  assert.equal(C.candidate(intent, { chat: A, tabId: 4, at: 10001 }, 10001), false);
  assert.equal(C.candidate(intent, { chat: B, tabId: 4, at: 60000 }, 60000), false);
});

test('section identities depend on message and heading outline, not unrelated headings', () => {
  const outline = [[2, '1. Extract the GRCh38 variant catalogue']];
  const a = C.sectionKey('assistant:a', outline, 0);
  assert.ok(C.validSectionKey(a));
  assert.equal(a, C.sectionKey('assistant:a', structuredClone(outline), 0));
  assert.notEqual(a, C.sectionKey('assistant:b', outline, 0));
  assert.notEqual(a, C.sectionKey('assistant:a', outline, 1));
  assert.notEqual(a, C.sectionKey('assistant:a', [[2, 'Parent'], [3, outline[0][1]]], 0));
  assert.notEqual(a, C.sectionKey('assistant:a', [[2, 'Renamed']], 0));
  assert.equal(C.sectionKey('', outline, 0), null);
  assert.equal(C.validSectionKey('assistant:a'), false);
  assert.notEqual(C.completedKey('chat-id'), C.resolvedKey('chat-id'));
});

test('prompt/response expansion is symmetric, bounded by actual adjacency and never chains across another assistant', () => {
  const rows = [
    { key: 'user:a', role: 'user', adjacentToPrevious: false },
    { key: 'assistant:b', role: 'assistant', adjacentToPrevious: true },
    { key: 'assistant:c', role: 'assistant', adjacentToPrevious: true },
    { key: 'user:d', role: 'user', adjacentToPrevious: true },
    { key: 'assistant:e', role: 'assistant', adjacentToPrevious: false },
    { key: 'user:f', role: 'user', adjacentToPrevious: true },
    { key: 'assistant:g', role: 'assistant', adjacentToPrevious: true }
  ];
  assert.deepEqual(C.expandPairs(rows, ['assistant:b']), ['user:a', 'assistant:b']);
  assert.deepEqual(C.expandPairs(rows, ['user:a']), ['user:a', 'assistant:b']);
  assert.deepEqual(C.expandPairs(rows, ['assistant:c']), ['assistant:c']);
  assert.deepEqual(C.expandPairs(rows, ['assistant:e']), ['assistant:e']);
  assert.deepEqual(C.expandPairs(rows, ['assistant:b','assistant:c','user:d','assistant:e','user:f']), rows.map(r => r.key));
  assert.deepEqual(C.runs(rows.map(r => r.key), new Set(rows.map(r => r.key)), new Set(['assistant:e'])), [rows.slice(0,4).map(r => r.key), rows.slice(4).map(r => r.key)]);
});

test('bookmarks use stable role-prefixed identities and bounded local previews', () => {
  const record = { key:'assistant:a', label:'  hello\n world '+ 'x'.repeat(200), fraction:5, anchor:{attr:'data-turn-key',value:'turn-1'} };
  const saved = C.updateBookmarks([], 'add', record);
  assert.equal(saved[0].label.length,120);
  assert.ok(saved[0].label.startsWith('hello world '));
  assert.equal(saved[0].fraction,1);
  assert.deepEqual(saved[0].anchor,record.anchor);
  assert.deepEqual(C.updateBookmarks(saved,'add',record),saved);
  assert.equal(C.updateBookmarks(saved,'add',{key:'user:next',label:'Next'})[0].key,'user:next');
  assert.deepEqual(C.updateBookmarks(saved,'remove',{key:record.key}),[]);
  assert.equal(C.bookmarkRecord({key:'user:ok',fraction:NaN,anchor:{attr:'style',value:'wrong'}}).anchor,null);
  assert.throws(()=>C.updateBookmarks([], 'add', {key:'123'}), /identity/);
  assert.deepEqual(C.readBookmarks([{key:'bogus'},saved[0],saved[0]]),saved);
  assert.notEqual(C.bookmarksKey('a'),C.resolvedKey('a'));
});

test('one stable resume point and independent note, replacing and clearing safely', () => {
  const a = {key:'user:a',label:'Start',fraction:.2}, b = {key:'assistant:b',label:'Continue',fraction:.8};
  let w = C.updateWorkpoint(null,'set-resume',a);
  w = C.updateWorkpoint(w,'set-note','  Check QC\nRun next step  ','');
  w = C.updateWorkpoint(w,'set-resume',b);
  assert.equal(w.resume.key,b.key);
  assert.equal(w.note,'Check QC\nRun next step');
  assert.throws(() => C.updateWorkpoint(w,'clear-resume',null,a.key), /changed/);
  assert.throws(() => C.updateWorkpoint(w,'set-note','Old draft',''), /changed/);
  assert.throws(() => C.updateWorkpoint(w,'set-note','x'.repeat(C.NOTE_LIMIT+1),w.note), /at most/);
  assert.throws(() => C.updateWorkpoint(w,'set-resume',{key:'123'}), /Invalid/);
  w = C.updateWorkpoint(w,'clear-resume',null,b.key);
  assert.equal(w.resume,null); assert.ok(w.note);
  assert.deepEqual(C.updateWorkpoint(w,'set-note',' ',w.note), {resume:null,note:''});
  assert.notEqual(C.workpointKey('a'), C.bookmarksKey('a'));
});

test('heading resume identity and ancestor completion preserve older message records and notes', () => {
  const msg = 'assistant:answer';
  const parent = C.sectionKey(msg, [[2,'Parent']], 0), child = C.sectionKey(msg, [[2,'Parent'],[3,'Child']], 0);
  const other = C.sectionKey(msg, [[2,'Other']], 0);
  const original = {key:msg,label:'Answer',fraction:.3,anchor:null};
  assert.deepEqual(C.readWorkpoint({resume:original}).resume,original);
  const record = {...original, section:child, ancestors:[parent,'bogus',parent],label:'Child'};
  const w = C.updateWorkpoint({note:'Next task'},'set-resume',record);
  assert.deepEqual(w.resume.ancestors,[parent]); assert.equal(C.resumeIdentity(w.resume),child);
  assert.throws(()=>C.updateWorkpoint(w,'clear-resume',null,msg),/changed/);
  assert.deepEqual(C.clearCompletedResume(w,[],[other]),w);
  for (const [resolved,completed] of [[[msg],[]],[[],[parent]],[[],[child]]]) {
    assert.deepEqual(C.clearCompletedResume(w,resolved,completed),{resume:null,note:'Next task'});
  }
  assert.equal(C.resumeRecord({...record,section:'invalid'}),null);
  assert.equal(C.resumeRecord({...record,key:'user:x'}),null);
});

test('navigation families, explicit sidebar links and removed prompt settings', () => {
  for (const route of ['/codex','/codex/tasks/123','/projects','/g/g-p/project','/work','/library','/space','/apps','/images']) assert.equal(C.navigable('https://chatgpt.com'+route),'https://chatgpt.com'+route);
  assert.equal(C.pageUrl('https://chatgpt.com/some-new-surface/a?x=2'),'https://chatgpt.com/some-new-surface/a?x=2');
  for (const url of ['https://chatgpt.com/backend-api/conversation/a','https://chatgpt.com/auth/logout','https://chatgpt.com/api/a','https://chatgpt.com/%61uth','https://chatgpt.com.evil.test/codex','javascript:alert(1)']) assert.equal(C.pageUrl(url),null);
  assert.equal(Object.hasOwn(C.DEFAULTS,'askNewSession'),false);
  assert.equal(Object.hasOwn(C.DEFAULTS,'autoSendSelection'),false);
});
