/* Firefox non-persistent background page. All durable writes are serialized across tabs. */
'use strict';
const C = CGW;
const TST = 'treestyletab@piro.sakura.ne.jp';
let tail = Promise.resolve();
function serial(fn) {
  const work = tail.then(fn, fn);
  tail = work.catch(error => console.warn('[CGW]', error.message));
  return work;
}
const local = browser.storage.local, session = browser.storage.session;
async function read(area, key, fallback) { return (await area.get(key))[key] ?? fallback; }
async function settings() {
  const stored = await read(local, C.SETTINGS, {});
  return Object.fromEntries(Object.entries(C.DEFAULTS).map(([key, value]) => [key, typeof stored[key] === 'boolean' ? stored[key] : value]));
}
async function tree() { return read(local, C.TREE, {}); }
async function saveTree(t) { await local.set({ [C.TREE]: t }); }
async function state() {
  const s = await read(session, C.SESSION, { intents: {}, targets: {} });
  const now = Date.now();
  for (const [id, p] of Object.entries(s.intents)) if (now - p.at > C.TTL) delete s.intents[id];
  for (const [id, p] of Object.entries(s.targets)) if (now - p.at > C.TTL) delete s.targets[id];
  return s;
}
async function saveState(s) { await session.set({ [C.SESSION]: s }); }
function sameContainer(a, b) { return a.windowId === b.windowId && a.cookieStoreId === b.cookieStoreId && a.incognito === b.incognito; }
async function getTab(id) { try { return await browser.tabs.get(id); } catch { return null; } }
async function findOpen(info, source, except = -1) {
  const tabs = await browser.tabs.query({ windowId: source.windowId, url: 'https://chatgpt.com/*' });
  return tabs.find(t => t.id !== except && sameContainer(t, source) && C.chat(t.url)?.id === info.id) || null;
}
async function createTab(url, source, { active = false, opener = null, index } = {}) {
  const opts = { url, active, windowId: source.windowId };
  if (source.cookieStoreId) opts.cookieStoreId = source.cookieStoreId;
  if (opener && sameContainer(source, opener)) opts.openerTabId = opener.id;
  if (Number.isInteger(index)) opts.index = index;
  return browser.tabs.create(opts);
}
async function tst(message, config) {
  if (!config.tst) return false;
  try { return await browser.runtime.sendMessage(TST, message); } catch { return false; }
}
async function attach(child, parent, config, newParent = false) {
  if (!child || !parent || child.id === parent.id || !sameContainer(child, parent) || child.pinned || parent.pinned) return;
  // Check browser opener ancestry before reparenting. If a freshly reopened
  // parent was auto-attached to its child, remove that single reverse edge.
  let p = parent, visited = new Set();
  while (p && !visited.has(p.id)) {
    if (p.id === child.id) {
      if (newParent && parent.openerTabId === child.id) {
        await tst({ type: 'detach', tab: parent.id }, config);
        await browser.tabs.update(parent.id, { openerTabId: -1 });
        break;
      }
      return;
    }
    visited.add(p.id);
    p = Number.isInteger(p.openerTabId) ? await getTab(p.openerTabId) : null;
  }
  // A browser tree manager may reject attachments even when opener ancestry is valid.
  if (newParent && !Number.isInteger(parent.openerTabId)) await tst({ type: 'detach', tab: parent.id }, config);
  try { await browser.tabs.update(child.id, { openerTabId: parent.id }); } catch { /* browser rejected */ }
  await tst({ type: 'attach', child: child.id, parent: parent.id }, config);
}
async function groupBranch(childInfo, parentInfo, childTab, config, reopen = false) {
  if (!childTab || C.chat(childTab.url)?.id !== childInfo.id) return;
  let parent = await findOpen(parentInfo, childTab, childTab.id);
  let created = false;
  if (!parent && reopen && config.keepParent) {
    parent = await createTab(parentInfo.url, childTab, { index: childTab.index, active: false });
    created = true;
  }
  if (parent) await attach(childTab, parent, config, created);
}
async function complete(s, intent, event, tab, config) {
  if (!C.candidate(intent, event)) return false;
  const t = await tree();
  // Never overwrite a relationship the user has already explicitly corrected.
  if (Object.hasOwn(t, event.chat.id) && t[event.chat.id].parent && t[event.chat.id].parent !== intent.parent.id) {
    delete s.intents[intent.source]; await saveState(s); return false;
  }
  if (C.wouldCycle(t, event.chat.id, intent.parent.id)) {
    delete s.intents[intent.source]; await saveState(s); return false;
  }
  const updated = C.link(t, event.chat, intent.parent, { parentTitle: intent.title, childTitle: event.title, point: intent.point, method: 'observed' });
  await saveTree(updated);
  delete s.intents[intent.source];
  delete s.targets[event.tabId];
  await saveState(s);
  // Branch already opened in a new tab: attach if the parent is still open.
  // Branch navigated in-place: reopen the original, if enabled.
  try { await groupBranch(event.chat, intent.parent, tab, config, event.tabId === intent.source); }
  catch (e) { console.warn('[CGW] Branch saved; tab grouping unavailable:', e.message); }
  return true;
}
async function observe(tabId, url, suppliedTitle, sourceHint) {
  const info = C.chat(url);
  if (!info) return;
  const config = await settings();
  if (!config.branches) return;
  const tab = await getTab(tabId);
  if (!tab || tab.incognito || C.chat(tab.url)?.id !== info.id) return;
  const s = await state();
  const target = s.targets[tabId];
  const source = sourceHint ?? target?.source ?? tab.openerTabId;
  const event = { chat: info, title: suppliedTitle, tabId, source, at: Date.now() };
  if (target) { target.chat = info; target.title = suppliedTitle; }
  const intents = [s.intents[tabId], s.intents[source]].filter(Boolean);
  for (const intent of intents) {
    // Opener alone may refer to a long-existing tab. Require a recent creation
    // event for a different target, rather than guessing from a history entry.
    if (tabId !== intent.source && (!target || target.at < intent.at - 1000)) continue;
    if (await complete(s, intent, event, tab, config)) return;
  }
  if (target) await saveState(s);
  const t = await tree();
  if (Object.hasOwn(t, info.id) && suppliedTitle) {
    const n = C.node(t, info, suppliedTitle);
    if (n.title !== t[info.id].title || n.url !== t[info.id].url) await saveTree({ ...t, [info.id]: n });
  }
}
async function targetCreated(tabId, source, url) {
  if (!Number.isInteger(source) || tabId === source) return;
  const originTab = await getTab(source);
  const s = await state();
  if (!originTab || originTab.incognito || (!C.chat(originTab.url) && !s.intents[source])) return;
  // Ignore destinations outside ChatGPT; blank windows may navigate there later.
  if (url && url !== 'about:blank' && url !== 'about:newtab' && !C.safeUrl(url)) return;
  const old = s.targets[tabId];
  s.targets[tabId] = { source, at: old?.at ?? Date.now(), chat: C.chat(url) || old?.chat || null, title: old?.title };
  await saveState(s);
  if (C.chat(url)) await observe(tabId, url, null, source);
}
async function arm(msg, sender, config) {
  if (!config.branches) return;
  const parent = C.chat(msg.url);
  if (!parent || !Number.isFinite(msg.at) || Math.abs(Date.now() - msg.at) > C.TTL) return;
  const s = await state();
  const intent = { parent, source: sender.tab.id, title: C.title(msg.title, parent.id), point: C.messageKey(msg.point), at: msg.at };
  s.intents[intent.source] = intent;
  await saveState(s);
  // Race recovery: the new-tab event may have reached the event page first.
  for (const [id, t] of Object.entries(s.targets)) {
    if (t.source !== intent.source || t.at < intent.at - 1000 || !t.chat) continue;
    const tab = await getTab(Number(id));
    if (tab && C.chat(tab.url)?.id === t.chat.id && await complete(s, intent, { ...t, tabId: tab.id }, tab, config)) return;
  }
  const source = await getTab(intent.source), info = C.chat(source?.url);
  if (info && info.id !== parent.id) await complete(s, intent, { chat: info, tabId: intent.source, at: Date.now() }, source, config);
}
async function cancel(source) {
  const s = await state();
  if (Object.hasOwn(s.intents, source)) { delete s.intents[source]; await saveState(s); }
}
async function open(msg, sender, config) {
  const url = C.navigable(msg.url) || C.pageUrl(msg.url);
  if (!url) throw new Error('Unsupported ChatGPT link.');
  const source = sender.tab;
  const info = C.chat(url), t = await tree();
  let opener = source;
  if (config.branches && info && Object.hasOwn(t, info.id)) {
    const parentId = t[info.id].parent;
    if (parentId && Object.hasOwn(t, parentId)) opener = await findOpen(t[parentId], source) || null;
    // Opening an ancestor from its descendant must not invert the conversation tree.
    const from = C.chat(source.url);
    if (from && C.wouldCycle(t, info.id, from.id)) opener = opener?.id === source.id ? null : opener;
  }
  if (msg.reuse && info) {
    const existing = await findOpen(info, source);
    if (existing) {
      if (config.branches && opener && t[info.id]?.parent === C.chat(opener.url)?.id && existing.openerTabId !== opener.id) await attach(existing, opener, config);
      if (msg.active) await browser.tabs.update(existing.id, { active: true });
      return;
    }
  }
  await createTab(url, source, { active: !!msg.active, opener });
}
// One-shot, tab-bound branch handoffs. Legacy prompt jobs are discarded.
// The blank tab avoids a startup race.
async function handoffs() {
  const jobs = await read(session, C.HANDOFF, {});
  let changed = false;
  for (const [id, job] of Object.entries(jobs)) if (!job || job.kind !== 'branch' || Date.now() >= job.expires) { delete jobs[id]; changed = true; }
  if (changed) await saveHandoffs(jobs);
  return jobs;
}
async function saveHandoffs(jobs) {
  if (Object.keys(jobs).length) await session.set({ [C.HANDOFF]: jobs });
  else await session.remove(C.HANDOFF);
}
async function startHandoff(msg, sender, config) {
  const source = sender.tab;
  const active = msg.active !== false;
  if (!config.newTabs) throw new Error('New-tab navigation is disabled.');
  const parent = C.chat(sender.url), record = C.bookmarkRecord(msg.record);
  if (!parent || C.chat(msg.url)?.id !== parent.id || !record || !['chat','work'].includes(msg.branch)) throw new Error('Cannot identify the exact branch point.');
  const url = C.safeUrl(sender.url).href;
  const job = { kind: 'branch', parent, record: { ...record, label: 'Branch point' }, branch: msg.branch };
  await cancel(source.id);
  const tab = await createTab('about:blank', source, { active, opener: source });
  const jobs = await handoffs();
  jobs[tab.id] = { ...job, expires: Date.now() + C.HANDOFF_TTL, windowId: tab.windowId, cookieStoreId: tab.cookieStoreId };
  await saveHandoffs(jobs);
  try { await browser.tabs.update(tab.id, { url }); }
  catch (e) { delete jobs[tab.id]; await saveHandoffs(jobs); throw new Error('Could not open the new ChatGPT tab: ' + e.message); }
  return { tabId: tab.id };
}
async function takeHandoff(sender, config) {
  const jobs = await handoffs(), job = jobs[sender.tab.id];
  if (!job) return null;
  // Consume even on a mismatched route or disabled feature: never retry
  // a branch after a reload/navigation, or deliver to another tab.
  delete jobs[sender.tab.id]; await saveHandoffs(jobs);
  if (job.windowId !== sender.tab.windowId || job.cookieStoreId !== sender.tab.cookieStoreId) return null;
  if (job.kind === 'branch' && config.newTabs && C.chat(sender.url)?.url === job.parent.url) {
    return { kind: 'branch', parent: job.parent, record: job.record, branch: job.branch, expires: job.expires };
  }
  return null;
}
async function groupOpen(info, source, config) {
  const family = C.family(await tree(), info.id);
  const openTabs = (await browser.tabs.query({ windowId: source.windowId, url: 'https://chatgpt.com/*' })).filter(t => sameContainer(t, source));
  let count = 0;
  for (const n of family) {
    if (!n.parent) continue;
    const parent = openTabs.find(t => C.chat(t.url)?.id === n.parent);
    if (!parent) continue;
    for (const child of openTabs.filter(t => C.chat(t.url)?.id === n.id)) {
      if (child.pinned || parent.pinned) continue;
      await attach(child, parent, config); count++;
    }
  }
  return count;
}
function verifySender(sender) {
  if (!sender.tab || sender.tab.incognito || sender.frameId !== 0 || !C.safeUrl(sender.url)) throw new Error('Unsupported sender.');
}
async function handle(msg, sender) {
  if (!msg || typeof msg.type !== 'string') throw new Error('Invalid message.');
  if (msg.type === 'diagnostics') {
    if (!sender.url?.startsWith(browser.runtime.getURL(''))) verifySender(sender);
    await settings();
    return { version: browser.runtime.getManifest?.().version || '0.4.15', sessionStorage: !!session };
  }
  if (msg.type === 'settings' && sender.url?.startsWith(browser.runtime.getURL(''))) {
    if (msg.values) {
      const s = await settings();
      for (const key of Object.keys(C.DEFAULTS)) if (typeof msg.values[key] === 'boolean') s[key] = msg.values[key];
      await local.set({ [C.SETTINGS]: s });
      if (!s.branches) await session.remove(C.SESSION);
      return s;
    }
    return settings();
  }
  verifySender(sender);
  const config = await settings();
  switch (msg.type) {
    case 'branch-new-tab': return startHandoff(msg, sender, config);
    case 'take-handoff': return takeHandoff(sender, config);
    case 'open': await cancel(sender.tab.id); await open(msg, sender, config); return true;
    case 'branch-intent': await arm(msg, sender, config); return true;
    case 'cancel-branch': await cancel(sender.tab.id); return true;
    case 'visit': await observe(sender.tab.id, msg.url, msg.title); return true;
    case 'resolve': {
      const info = C.sessionInfo(msg.url);
      if (!info || C.sessionInfo(sender.url)?.id !== info.id || !config.messages) throw new Error('Message resolution is unavailable.');
      const key = C.resolvedKey(info.id);
      const keys = Array.isArray(msg.keys) ? msg.keys.slice(0, 20000) : [];
      const next = C.updateResolved(await read(local, key, []), msg.mode, keys);
      if (msg.mode === 'add') {
        const wpKey = C.workpointKey(info.id), wp = C.readWorkpoint(await read(local, wpKey, null));
        const updated = C.clearCompletedResume(wp, next);
        if (wp.resume && !updated.resume) { await local.set({ [key]: next, [wpKey]: updated }); return next; }
      }
      if (next.length) await local.set({ [key]: next }); else await local.remove(key);
      return next;
    }
    case 'bookmark': {
      const info = C.sessionInfo(msg.url);
      if (!info || C.sessionInfo(sender.url)?.id !== info.id || !config.bookmarks) throw new Error('Bookmarking is unavailable for this conversation.');
      const key = C.bookmarksKey(info.id);
      const next = C.updateBookmarks(await read(local, key, []), msg.mode, msg.record);
      if (next.length) await local.set({ [key]: next }); else await local.remove(key);
      return next;
    }
    case 'workpoint': {
      const info = C.sessionInfo(msg.url);
      if (!info || C.sessionInfo(sender.url)?.id !== info.id || !config.workpoints) throw new Error('Resume point and next action are unavailable for this conversation.');
      const key = C.workpointKey(info.id);
      const next = C.updateWorkpoint(await read(local, key, null), msg.mode, msg.value, msg.expected);
      if (msg.mode === 'set-resume' && C.resumeBlocked(next.resume, await read(local, C.resolvedKey(info.id), []), await read(local, C.completedKey(info.id), [])))
        throw new Error('Reopen the resolved message or completed section before setting a resume point.');
      if (next.resume || next.note) await local.set({ [key]: next }); else await local.remove(key);
      return next;
    }
    case 'complete-section': {
      const info = C.sessionInfo(msg.url);
      if (!info || C.sessionInfo(sender.url)?.id !== info.id || !config.sections) throw new Error('Section completion is unavailable.');
      const key = C.completedKey(info.id);
      const keys = Array.isArray(msg.keys) ? msg.keys.slice(0, 20000).filter(C.validSectionKey) : [];
      const next = C.updateResolved(await read(local, key, []), msg.mode, keys).filter(C.validSectionKey);
      if (msg.mode === 'add') {
        const wpKey = C.workpointKey(info.id), wp = C.readWorkpoint(await read(local, wpKey, null));
        const updated = C.clearCompletedResume(wp, [], next);
        if (wp.resume && !updated.resume) { await local.set({ [key]: next, [wpKey]: updated }); return next; }
      }
      if (next.length) await local.set({ [key]: next }); else await local.remove(key);
      return next;
    }
    case 'group-open': {
      const info = C.chat(msg.url);
      if (!info || !config.branches) throw new Error('No tracked conversation selected.');
      return groupOpen(info, sender.tab, config);
    }
    case 'link-parent': {
      const child = C.chat(msg.url), parent = C.chat(msg.parent);
      if (!child || !parent || !config.branches) throw new Error('Paste a valid parent conversation URL.');
      const t = C.link(await tree(), child, parent, { childTitle: msg.title, method: 'manual' });
      await saveTree(t);
      try { await groupBranch(child, parent, await getTab(sender.tab.id), config); } catch { /* metadata is saved */ }
      return true;
    }
    case 'unlink-parent': {
      const child = C.chat(msg.url);
      if (!child || !config.branches) throw new Error('No conversation selected.');
      const old = await tree(); await saveTree(C.unlink(old, child.id));
      const tab = await getTab(sender.tab.id);
      if (tab && Number.isInteger(tab.openerTabId)) {
        const parent = await getTab(tab.openerTabId);
        if (parent && C.chat(parent.url)?.id === old[child.id]?.parent) {
          await tst({ type: 'detach', tab: tab.id }, config);
          try { await browser.tabs.update(tab.id, { openerTabId: -1 }); } catch { /* optional */ }
        }
      }
      return true;
    }
    default: throw new Error('Unknown operation.');
  }
}
browser.runtime.onMessage.addListener((msg, sender) => serial(() => handle(msg, sender)).then(value => ({ ok: true, value }), error => ({ ok: false, error: error.message })));
function watch(fn) { return serial(fn).catch(error => console.warn('[CGW event]', error.message)); }
browser.webNavigation.onCreatedNavigationTarget.addListener(e => {
  if (e.sourceFrameId === 0) return watch(() => targetCreated(e.tabId, e.sourceTabId, e.url));
});
const filter = { url: [{ hostEquals: 'chatgpt.com', schemes: ['https'] }] };
function navigation(e) { if (e.frameId === 0) return watch(() => observe(e.tabId, e.url)); }
browser.webNavigation.onCommitted.addListener(navigation, filter);
browser.webNavigation.onHistoryStateUpdated.addListener(navigation, filter);
browser.tabs.onCreated.addListener(t => {
  if (Number.isInteger(t.openerTabId) && !t.incognito) return watch(() => targetCreated(t.id, t.openerTabId, t.url));
});
browser.tabs.onUpdated.addListener((id, changes) => {
  if (changes.url) return watch(() => observe(id, changes.url));
}, { urls: ['https://chatgpt.com/*'], properties: ['url'] });
browser.tabs.onRemoved.addListener(id => watch(async () => {
  const jobs = await handoffs();
  if (Object.hasOwn(jobs, id)) delete jobs[id];
  await saveHandoffs(jobs);
  const s = await state();
  if (Object.hasOwn(s.intents, id) || Object.hasOwn(s.targets, id)) { delete s.intents[id]; delete s.targets[id]; await saveState(s); }
}));

// A visible installation confirmation, independent of the ChatGPT content DOM.
console.info('[CGW] Background started (0.4.15)');
if (browser.browserAction) {
  browser.browserAction.setBadgeText({ text: 'ON' }).catch(console.warn);
  browser.browserAction.setBadgeBackgroundColor({ color: '#236a44' }).catch(console.warn);
}
browser.runtime.onInstalled?.addListener(details => {
  if (details.reason === 'install' || details.reason === 'update') {
    watch(async () => { await saveHandoffs(await handoffs()); });
    browser.tabs.create({ url: browser.runtime.getURL('src/popup.html?welcome=1'), active: true })
      .catch(error => console.warn('[CGW] Welcome page:', error.message));
  }
});
