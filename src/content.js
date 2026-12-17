/* ChatGPT workflow content script. Cleanup is an opt-in, separate module. */
(function () {
  'use strict';
  const C = CGW, D = CGWDOM, B = CGWBookmarkNav;
  const boot = globalThis.CGW_BOOT;
  const S = { config: { ...C.DEFAULTS }, info: null, route: null, resolved: new Set(), completed: new Set(), expandedSections: new Set(), sections: [], revealSections: false, sectionBusy: false, sectionReady: false, tree: {}, rows: [], bookmarks: [], bookmarkReady: false, bookmarkBusy: false, workpoint: C.readWorkpoint(null), workpointReady: false, workpointBusy: false, noteDraft: null, jumpKey: null, navReport: null, seeking: false, rangeStart: null, reveal: false, busy: false, notice: '', epoch: 0, visit: '', ready: false };
  let timer = null, observer, widget, ui, panelOpen = false, navigationOpen = false, lastPoint = null, resolutionRevision = 0, completionRevision = 0, treeRevision = 0, settingsRevision = 0, bookmarkRevision = 0, workpointRevision = 0, jumpToken = 0;
  let highlighted = null, highlightTimer = null, settingsLoaded = false;
  const bars = new Map(), sectionControls = new Map();
  let hiddenSectionNodes = new Set(), paintedShells = new Set(), hiddenAux = new Set(), compactWrappers = new Set();
  function el(tag, attrs = {}, text) {
    const node = document.createElement(tag);
    for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
    if (text != null) node.textContent = text;
    return node;
  }
  function button(text, fn, title) {
    const b = el('button', { type: 'button' }, text);
    if (title) b.title = title;
    b.addEventListener('click', e => { e.stopPropagation(); fn(e); });
    return b;
  }
  async function send(type, data = {}) {
    const result = await browser.runtime.sendMessage({ type, ...data });
    if (!result?.ok) throw new Error(result?.error || 'Extension background unavailable. Reload this tab.');
    return result.value;
  }
  function notify(text) { S.notice = text; updatePanel(); }
  function fire(type, data = {}) { send(type, data).catch(e => notify(e.message)); }
  function queue(delay = 90) {
    if (timer != null) return;
    timer = setTimeout(() => { timer = null; scan(); }, delay);
  }
  const models = globalThis.CGWModelLabels?.controller({current: () => C.sessionInfo(location.href)?.id, repaint: () => queue(0)});
  const analyses = globalThis.CGWAnalysisCollapse?.controller();
  const handoff = globalThis.CGWHandoff;
  let handoffStarted = false;
  function beginHandoff() {
    if (!handoff || !settingsLoaded || handoffStarted || !document.body) return;
    handoffStarted = true;
    handoff.consume({ send, config:()=>S.config, current:()=>location.href, report:handoff.toast, reveal:key=>{ routeCheck(); S.jumpKey=key; renderRows(); } });
  }
  function cleanRow(node) {
    const item = bars.get(node);
    item?.model.remove(); item?.bar.remove(); bars.delete(node);
  }
  function clearShell(node) {
    node.removeAttribute('data-cgw-turn'); node.removeAttribute('data-cgw-collapsed'); node.removeAttribute('data-cgw-start');
  }
  function cleanAll() {
    for (const node of [...bars.keys()]) cleanRow(node);
    for (const node of paintedShells) clearShell(node);
    for (const node of hiddenAux) node.removeAttribute('data-cgw-aux-hidden');
    for (const node of compactWrappers) node.removeAttribute('data-cgw-compact-wrapper');
    paintedShells.clear(); hiddenAux.clear(); compactWrappers.clear(); S.rows = [];
  }
  function routeCheck() {
    const next = C.sessionInfo(location.href), signature = next?.id || null;
    if (S.route === signature && S.ready) { S.info = next; return; }
    S.route = signature; S.info = next; S.epoch++; S.ready = true;
    S.resolved = new Set(); S.rangeStart = null; S.reveal = false; S.busy = false; S.notice = ''; S.visit = ''; lastPoint = null;
    cancelJump(); clearHighlight(); S.jumpKey = null; S.navReport = null; S.bookmarks = []; S.bookmarkBusy = false; S.bookmarkReady = !next;
    S.workpoint = C.readWorkpoint(null); S.workpointReady = !next; S.workpointBusy = false; S.noteDraft = null;
    navigationOpen=false;
    if (ui) ui.more.open = false;
    D.setContext(null); cleanAll(); cleanSections();
    S.completed = new Set(); S.expandedSections = new Set(); S.revealSections = false; S.sectionBusy = false; S.sectionReady = !next;
    if (next) {
      const wpEpoch = S.epoch, wpRevision = workpointRevision, wpKey = C.workpointKey(next.id);
      browser.storage.local.get(wpKey).then(data => {
        if (wpEpoch === S.epoch && wpRevision === workpointRevision) { S.workpoint = C.readWorkpoint(data[wpKey]); S.workpointReady = true; queue(0); }
      }).catch(e => { if (wpEpoch === S.epoch) notify(e.message); });
      const bookmarkEpoch = S.epoch, bRevision = bookmarkRevision, bKey = C.bookmarksKey(next.id);
      browser.storage.local.get(bKey).then(data => {
        if (bookmarkEpoch === S.epoch && bRevision === bookmarkRevision) { S.bookmarks = C.readBookmarks(data[bKey]); S.bookmarkReady = true; queue(0); }
      }).catch(e => { if (bookmarkEpoch === S.epoch) notify(e.message); });
      const epoch = S.epoch, completedRevision = completionRevision, completedKey = C.completedKey(next.id);
      browser.storage.local.get(completedKey).then(data => {
        if (epoch === S.epoch && completedRevision === completionRevision) {
          S.completed = new Set((data[completedKey] || []).filter(C.validSectionKey)); S.sectionReady = true; queue(0);
        }
      }).catch(e => notify(e.message));
      const revision = resolutionRevision, key = C.resolvedKey(next.id);
      browser.storage.local.get(key).then(data => {
        if (epoch === S.epoch && revision === resolutionRevision) { S.resolved = new Set(data[key] || []); queue(0); }
      }).catch(e => notify(e.message));
    }
  }
  function resumeButton(handler) {
    const resume = button('', handler);
    resume.setAttribute('data-cgw-resume', '');
    const flag = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    flag.setAttribute('viewBox', '0 0 24 24'); flag.setAttribute('width', '14'); flag.setAttribute('height', '14'); flag.setAttribute('aria-hidden', 'true');
    const pole = document.createElementNS(flag.namespaceURI, 'path');
    pole.setAttribute('d', 'M5 21V3'); pole.setAttribute('stroke', 'currentColor'); pole.setAttribute('stroke-width', '1.8'); pole.setAttribute('stroke-linecap', 'round'); pole.setAttribute('fill', 'none');
    const cloth = document.createElementNS(flag.namespaceURI, 'path');
    cloth.setAttribute('d', 'M5 4h14l-4 5 4 5H5z'); cloth.setAttribute('stroke', 'currentColor'); cloth.setAttribute('stroke-width', '1.6'); cloth.setAttribute('stroke-linejoin', 'round'); cloth.setAttribute('fill', 'none'); cloth.setAttribute('data-cgw-flag', '');
    flag.append(pole, cloth); resume.append(flag);
    return resume;
  }
  function createBar(row) {
    const bar = el('div', { 'data-cgw-ui': '', 'data-cgw-bar': '', role: 'group', 'aria-label': 'Message workflow controls' });
    const summary = el('span');
    const model = el('span', {'data-cgw-ui': '', 'data-cgw-model-label': '', role: 'group', 'aria-label': 'Message metadata', hidden: ''});
    const primary = inlineButton('Resolve', e => primaryAction(row.el, e.shiftKey));
    const secondary = inlineButton('Start range', e => rangeAction(row.el, e.shiftKey));
    const bookmark = button('', () => toggleBookmark(row.el));
    bookmark.setAttribute('data-cgw-bookmark', '');
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('width', '14'); svg.setAttribute('height', '14'); svg.setAttribute('aria-hidden', 'true');
    const path = document.createElementNS(svg.namespaceURI, 'path');
    path.setAttribute('d', 'M6 4h12v17l-6-4-6 4z'); path.setAttribute('stroke', 'currentColor'); path.setAttribute('stroke-width', '1.7'); path.setAttribute('stroke-linejoin', 'round'); path.setAttribute('fill', 'none'); svg.append(path); bookmark.append(svg);
    const resume = resumeButton(() => toggleResume(row.el));
    bar.append(model, summary, primary, secondary, bookmark, resume);
    // React still owns its original children. Do not wrap, move, or clone them.
    row.shell.prepend(bar);
    const record = { bar, model, summary, primary, secondary, bookmark, resume, key: row.key, group: [row.key] };
    bars.set(row.el, record);
    return record;
  }
  function setText(node, text) { if (node.textContent !== text) node.textContent = text; }
  function inlineButton(text, fn, title) {
    const node = button('', fn, title);
    D.setInlineText(node, text);
    return node;
  }
  function setAttr(node, key, value) {
    if (value == null) { if (node.hasAttribute(key)) node.removeAttribute(key); }
    else if (node.getAttribute(key) !== value) node.setAttribute(key, value);
  }
  function renderMetadata(item) {
    const fields = [];
    if (item.meta) fields.push(['model', item.meta.modelText, item.meta.title], ['effort', item.meta.effortText, item.meta.title]);
    if (item.time) fields.push(['time', item.time.text, item.time.title]);
    // Preserve the wrapper and its placement. Only change the distinct
    // noninteractive pills; no contenteditable or composer changes.
    const existing = new Map([...item.model.children].map(n => [n.getAttribute('data-cgw-meta-pill'), n]));
    const wanted = new Set(fields.map(([kind]) => kind));
    for (const n of [...item.model.childNodes]) {
      if (n.nodeType !== 1 || !wanted.has(n.getAttribute('data-cgw-meta-pill')) || existing.get(n.getAttribute('data-cgw-meta-pill')) !== n) n.remove();
    }
    for (const [index, [kind, text, title]] of fields.entries()) {
      const pill = existing.get(kind) || el('span', {'data-cgw-meta-pill': kind});
      D.setInlineText(pill, text); setAttr(pill, 'title', title);
      const at = item.model.children[index] || null;
      if (pill !== at) item.model.insertBefore(pill, at);
    }
    setAttr(item.model, 'title', [item.meta?.title, item.time?.title].filter(Boolean).join('\n\n') || null);
  }
  const countBadges=new Map();
  function renderCount() {
    const count=settingsLoaded && S.config.messageCount && S.info ? models?.countFor(S.info.id) : null;
    const hosts=count ? D.countTitleHosts(S.info,count.title) : [];
    const wanted=new Set(hosts);
    for(const [host,badge] of countBadges) if(!wanted.has(host)||badge.parentElement!==host) { badge.remove();countBadges.delete(host); }
    if(count) {
      const title=`${count.pairs} ${count.pairs===1?'exchange':'exchanges'} in the active conversation branch (${count.user} prompts, ${count.assistant} replies; ${count.user-count.pairs} unanswered prompts). One exchange per prompt with at least one visible reply. Includes resolved and unloaded history; excludes hidden tool/reasoning records and alternate branches. Count reflects the latest full history response, not remaining context.`;
      for(const host of hosts) {
        let badge=countBadges.get(host);
        if(!badge) { badge=el('span',{'data-cgw-ui':'','data-cgw-message-count':''});countBadges.set(host,badge);host.append(badge); }
        D.setInlineText(badge,count.pairs.toLocaleString(),title);setAttr(badge,'title',title);
      }
      if(ui) { setText(ui.countBadge, count.pairs.toLocaleString()+(count.pairs===1?' exchange':' exchanges'));setAttr(ui.countBadge,'title',title+' Click to open the exchange navigator.'); }
    }
    if(ui) {
      ui.countBadge.hidden=!count && !navigationOpen;
      if(!count && navigationOpen) setText(ui.countBadge,'Exchanges');
    }
    return !!count || navigationOpen;
  }
  function renderRows() {
    const cloud = S.info?.surface === 'codex-cloud';
    D.setContext(S.info ? {surface:S.info.surface || 'chat', records:cloud?models?.recordsFor(S.info.id):null} : null);
    const enabled = (S.config.messages || (cloud && S.config.sections) || S.config.bookmarks || S.config.workpoints || (S.config.modelLabels || S.config.messageTimes) && models) && S.info;
    const countEnabled=!!(settingsLoaded && S.config.messageCount && S.info && !cloud);
    if (!enabled && !countEnabled) { models?.sync(null, [], false); cleanAll(); return; }
    const rows=D.turns();
    models?.sync(S.info.id, rows, S.config.modelLabels || S.config.messageTimes || cloud || countEnabled, S.config.messageTimes, cloud?D.cloudProbe():null,countEnabled);
    if(!enabled) { cleanAll(); return; }
    S.rows=rows;
    const wanted = new Set(S.rows.map(r => r.el));
    for (const node of [...bars.keys()]) if (!wanted.has(node)) cleanRow(node);
    const keys = S.rows.map(r => r.key);
    const groups = new Map(), nextShells = new Set(S.rows.map(r => r.shell)), nextAux = new Set();
    const breaks = new Set(S.rows.filter(r => !r.adjacentToPrevious).map(r => r.key));
    for (const node of paintedShells) if (!nextShells.has(node)) clearShell(node);
    const bookmarked = new Set(S.bookmarks.map(b => b.key));
    const effective = new Set(S.resolved); if (S.jumpKey) effective.delete(S.jumpKey);
    if (S.config.messages && !S.reveal && !S.rangeStart) for (const run of C.runs(keys, effective, breaks)) {
      for (let i = 0; i < run.length; i++) groups.set(run[i], { head: i === 0, run });
    }
    for (const row of S.rows) {
      let item = bars.get(row.el);
      if (!item || item.bar.parentElement !== row.shell || item.key !== row.key) {
        if (item) cleanRow(row.el);
        item = createBar(row);
      }
      const resolved = S.config.messages && S.resolved.has(row.key), group = groups.get(row.key);
      item.group = group?.run || [row.key];
      const showModel = !!models && S.config.modelLabels && row.role === 'assistant' && !group;
      const time = models && S.config.messageTimes && !group ? models.timeForRow(row) : null;
      item.meta = showModel ? models.forRow(row) : null;
      item.time = time;
      // Keep each field in its own pill. A user prompt only has a timestamp.
      setAttr(item.model, 'data-cgw-model-label', !showModel && time ? null : '');
      setAttr(item.model, 'data-cgw-time-only', !showModel && time ? '' : null);
      setAttr(item.model, 'data-cgw-prompt-time', time && row.role === 'user' ? '' : null);
      item.model.hidden = !item.meta && !item.time;
      if (item.model.hidden) {
        // The collapsed placeholder must be the only visible item in a run,
        // including when a native action strip lives outside its shell.
        if (item.model.parentElement !== item.bar) item.bar.append(item.model);
        setAttr(item.model, 'data-cgw-model-placement', null);
      }
      item.bar.hidden = !S.config.messages && !S.config.bookmarks && !S.config.workpoints;
      setAttr(row.shell, 'data-cgw-turn', '');
      setAttr(row.shell, 'data-cgw-collapsed', group ? (group.head ? 'head' : 'tail') : null);
      setAttr(row.shell, 'data-cgw-start', S.rangeStart === row.key ? '' : null);
      if (group) for (const node of row.aux) nextAux.add(node);
      item.summary.hidden = !group?.head && !resolved;
      D.setInlineText(item.summary, group?.head ? `${group.run.length} resolved ${group.run.length === 1 ? 'message' : 'messages'}` : resolved ? 'Resolved (shown)' : '');
      D.setInlineText(item.primary, resolved ? 'Restore' : 'Resolve');
      item.summary.title = group?.head ? 'Consecutive currently loaded resolved messages' : '';
      item.primary.title = resolved ? 'Remove the resolved mark and show the message(s)' : S.config.pairResolve ? 'Resolve this prompt/response pair when both are adjacent and loaded. Shift-click to resolve just this message.' : 'Collapse this message locally';
      item.primary.disabled = S.busy;
      item.primary.hidden = !S.config.messages;
      item.secondary.hidden = !S.config.messages || !!group;
      // A collapsed run represents several messages, so never offer a
      // bookmark button that could ambiguously bookmark just its first row.
      item.bookmark.hidden = !S.config.bookmarks || !!group;
      item.bookmark.disabled = !S.bookmarkReady || S.bookmarkBusy;
      const marked = bookmarked.has(row.key);
      const bookmarkLabel = marked ? 'Remove bookmark' : 'Bookmark message';
      setAttr(item.bookmark, 'aria-label', bookmarkLabel); setAttr(item.bookmark, 'aria-pressed', String(marked));
      item.bookmark.title = bookmarkLabel;
      item.resume.hidden = !S.config.workpoints || !!group;
      item.resume.disabled = !S.workpointReady || S.workpointBusy || S.resolved.has(row.key) || S.busy;
      const isResume = C.resumeIdentity(S.workpoint.resume) === row.key;
      const resumeLabel = isResume ? 'Clear resume point' : 'Set resume point here';
      setAttr(item.resume, 'aria-label', resumeLabel); setAttr(item.resume, 'aria-pressed', String(isResume));
      item.resume.title = isResume ? 'Resume point (click to clear)' : 'Resume here later';
      item.secondary.disabled = S.busy;
      D.setInlineText(item.secondary, S.rangeStart === row.key ? 'Cancel range' : S.rangeStart ? 'Resolve to here' : 'Start range');
      item.secondary.title = S.rangeStart ? 'Select the other end of the loaded range. Shift-click to keep the exact endpoints.' : 'Select the first message of a range';
    }
    for (const node of hiddenAux) if (!nextAux.has(node)) node.removeAttribute('data-cgw-aux-hidden');
    for (const node of nextAux) setAttr(node, 'data-cgw-aux-hidden', '');
    paintedShells = nextShells; hiddenAux = nextAux;
    compactExchanges(groups, nextAux);
    // Resolve native placement after all collapse/restore styles are applied.
    // Otherwise a just-restored toolbar can still have display:none and the
    // label may land inside an individual button wrapper or the fallback.
    for (const row of S.rows) {
      const item = bars.get(row.el);
      if (item.model.hidden) continue;
      renderMetadata(item);
      const host = D.modelLabelHost(row);
      setAttr(item.model, 'data-cgw-model-placement', host ? 'native' : 'footer');
      const parent = host || row.shell;
      if (item.model.parentElement !== parent) parent.append(item.model);
    }
  }
  function compactExchanges(groups, aux) {
    const states = new Map(), candidates = new Set(), next = new Set();
    for (const node of aux) states.set(node, 'tail');
    for (const row of S.rows) {
      const group = groups.get(row.key);
      if (!group) continue;
      states.set(row.shell, group.head ? 'head' : 'tail');
      for (const wrapper of row.compactAncestors) candidates.add(wrapper);
    }
    // A fully resolved explicit exchange can be collapsed as a unit, even
    // when ChatGPT inserts unlabeled actions, reasoning, selection UI,
    // accessibility markers or reserved height in its surrounding wrappers.
    // Keep only the path to the ONE run header. All native nodes stay intact.
    const exchanges = new Set(S.rows.map(r => r.exchange).filter(Boolean));
    for (const exchange of exchanges) {
      const { envelope, members } = exchange;
      const run = groups.get(members[0].key)?.run;
      if (!run || members.some(r => groups.get(r.key)?.run !== run)) continue;
      const head = members.find(r => groups.get(r.key)?.head);
      if (!head) {
        if (!states.has(envelope)) {
          states.set(envelope, 'tail'); next.add(envelope);
          setAttr(envelope, 'data-cgw-compact-wrapper', 'tail');
        }
      } else if (envelope.contains(head.shell)) {
        for (let node = head.shell.parentElement; node && envelope.contains(node); node = node.parentElement) {
          states.set(node, 'head'); next.add(node);
          setAttr(node, 'data-cgw-compact-wrapper', 'head');
          if (node === envelope) break;
        }
      }
    }
    // Evaluate inner wrappers first. A wrapper qualifies only if every native
    // child is part of a resolved group; unknown content is a hard boundary.
    const depth = node => { let d = 0; for (let p = node; p; p = p.parentElement) d++; return d; };
    for (const wrapper of [...candidates].sort((a,b) => depth(b) - depth(a))) {
      if (states.has(wrapper) || [...wrapper.childNodes].some(n => n.nodeType === 3 && n.nodeValue.trim())) continue;
      const children = [...wrapper.children].filter(n => !n.matches('[data-cgw-ui]'));
      if (!children.length || children.some(n => !states.has(n))) continue;
      const state = children.some(n => states.get(n) === 'head') ? 'head' : 'tail';
      states.set(wrapper, state); next.add(wrapper);
      setAttr(wrapper, 'data-cgw-compact-wrapper', state);
    }
    for (const node of compactWrappers) if (!next.has(node)) node.removeAttribute('data-cgw-compact-wrapper');
    compactWrappers = next;
  }
  function cleanSectionControl(heading) {
    sectionControls.get(heading)?.controls.remove(); sectionControls.delete(heading);
    heading.removeAttribute('data-cgw-section-done');
  }
  function cleanSections() {
    for (const heading of sectionControls.keys()) cleanSectionControl(heading);
    for (const node of hiddenSectionNodes) node.removeAttribute('data-cgw-section-hidden');
    hiddenSectionNodes.clear(); S.sections = [];
  }
  function createSectionControl(section) {
    const heading = section.heading;
    const controls = el('span', { 'data-cgw-ui': '', 'data-cgw-section-controls': '', role: 'group', 'aria-label': 'Section workflow controls' });
    const primary = inlineButton('Complete', () => sectionAction(heading, false));
    const reopen = inlineButton('Reopen', () => sectionAction(heading, true), 'Mark this section incomplete and show its body');
    const resume = resumeButton(() => toggleSectionResume(heading));
    resume.setAttribute('data-cgw-section-resume', '');
    controls.append(primary, reopen, resume); heading.append(controls);
    const record = { key: section.key, controls, primary, reopen, resume };
    sectionControls.set(heading, record); return record;
  }
  function renderSections(rows) {
    if ((!S.config.sections && !S.config.workpoints) || !S.info) { cleanSections(); return; }
    S.sections = (rows || D.turns()).flatMap(row => D.sections(row, { includeEmpty: S.config.workpoints }));
    const wanted = new Set(S.sections.map(s => s.heading));
    for (const heading of sectionControls.keys()) if (!wanted.has(heading)) cleanSectionControl(heading);
    const hidden = new Set();
    for (const section of S.sections) {
      const heading = section.heading;
      let item = sectionControls.get(heading);
      if (!item || item.controls.parentElement !== heading || item.key !== section.key) {
        if (item) cleanSectionControl(heading);
        item = createSectionControl(section);
      }
      const done = S.config.sections && S.completed.has(section.key);
      const expanded = S.revealSections || S.expandedSections.has(section.key);
      setAttr(heading, 'data-cgw-section-done', done ? '' : null);
      D.setInlineText(item.primary, !done ? 'Complete' : expanded ? '✓ Done · Collapse' : '✓ Done · Expand');
      item.primary.title = !done ? 'Mark this section complete and collapse its contents' : expanded ? 'Collapse this completed section' : 'Temporarily show this completed section';
      setAttr(item.primary, 'aria-expanded', done ? String(expanded) : null);
      item.primary.hidden = !S.config.sections || !section.body.length;
      item.primary.disabled = !S.sectionReady || S.sectionBusy || (done && S.revealSections);
      item.reopen.hidden = !done || !section.body.length;
      const active = C.resumeIdentity(S.workpoint.resume) === section.key;
      item.resume.hidden = !S.config.workpoints;
      item.resume.disabled = !S.workpointReady || !S.sectionReady || S.workpointBusy || S.sectionBusy || S.busy || C.resumeBlocked({ key: section.message, section: section.key, ancestors: section.ancestors }, S.resolved, S.completed);
      setAttr(item.resume, 'aria-pressed', String(active));
      setAttr(item.resume, 'aria-label', active ? 'Clear section resume point' : 'Set section resume point');
      item.resume.title = active ? 'Resume point (click to clear)' : 'Resume at this heading';
      item.reopen.disabled = !S.sectionReady || S.sectionBusy;
      if (done && !expanded) for (const node of section.body) hidden.add(node);
    }
    // Use a union of hidden nodes, so expanding a child cannot unhide a
    // collapsed parent's body. Do not overwrite any native hidden/style state.
    for (const node of hiddenSectionNodes) if (!hidden.has(node)) node.removeAttribute('data-cgw-section-hidden');
    for (const node of hidden) setAttr(node, 'data-cgw-section-hidden', '');
    hiddenSectionNodes = hidden;
  }
  async function changeCompleted(mode, keys = []) {
    if (!validCurrent() || !S.sectionReady || S.sectionBusy) return;
    const epoch = S.epoch, url = S.info.url, revision = completionRevision;
    S.sectionBusy = true; S.notice = ''; renderSections(); updatePanel();
    try {
      const next = await send('complete-section', { url, mode, keys });
      if (epoch === S.epoch) {
        if (revision === completionRevision) S.completed = new Set(next.filter(C.validSectionKey));
        if (mode === 'clear') S.expandedSections.clear();
        else for (const key of keys) S.expandedSections.delete(key);
        if (mode === 'add') S.revealSections = false;
      }
    } catch (e) { if (epoch === S.epoch) S.notice = e.message; }
    finally { if (epoch === S.epoch) { S.sectionBusy = false; renderSections(); updatePanel(); } }
  }
  function sectionAction(heading, reopen) {
    if (!validCurrent() || !S.config.sections || !S.sectionReady || S.sectionBusy) return;
    const before = sectionControls.get(heading)?.key;
    renderSections(D.turns());
    const section = S.sections.find(s => s.heading === heading);
    if (!section || section.key !== before) return;
    if (reopen) { changeCompleted('remove', [section.key]); return; }
    if (!S.completed.has(section.key)) { changeCompleted('add', [section.key]); return; }
    if (S.revealSections) return;
    if (S.expandedSections.has(section.key)) S.expandedSections.delete(section.key);
    else S.expandedSections.add(section.key);
    renderSections(); updatePanel();
  }
  async function changeBookmark(mode, record) {
    if (!validCurrent() || !S.config.bookmarks || !S.bookmarkReady || S.bookmarkBusy) return;
    const epoch = S.epoch, url = S.info.url, revision = bookmarkRevision;
    S.bookmarkBusy = true; S.notice = ''; renderRows(); updatePanel();
    try {
      const next = await send('bookmark', { url, mode, record });
      if (epoch === S.epoch && revision === bookmarkRevision) S.bookmarks = C.readBookmarks(next);
    } catch (e) { if (epoch === S.epoch) S.notice = e.message; }
    finally { if (epoch === S.epoch) { S.bookmarkBusy = false; renderRows(); updatePanel(); } }
  }
  function toggleBookmark(node) {
    if (!validCurrent()) return;
    const before = bars.get(node)?.key;
    renderRows();
    const row = currentRow(node);
    if (!row || before !== row.key) return;
    if (S.bookmarks.some(b => b.key === row.key)) changeBookmark('remove', { key: row.key });
    else changeBookmark('add', B.capture(row, S.rows));
  }
  async function changeWorkpoint(mode, value, expected) {
    if (!validCurrent() || !S.config.workpoints || !S.workpointReady || S.workpointBusy) return false;
    const epoch = S.epoch, url = S.info.url, revision = workpointRevision;
    S.workpointBusy = true; S.notice = ''; renderRows(); renderSections(S.rows); updatePanel();
    try {
      const next = await send('workpoint', { url, mode, value, expected });
      if (epoch !== S.epoch || !validCurrent()) return false;
      if (revision === workpointRevision) S.workpoint = C.readWorkpoint(next);
      return true;
    } catch (e) { if (epoch === S.epoch) S.notice = e.message; return false; }
    finally { if (epoch === S.epoch) { S.workpointBusy = false; renderRows(); renderSections(S.rows); updatePanel(); } }
  }
  function toggleResume(node) {
    if (!validCurrent() || !S.config.workpoints || !S.workpointReady || S.workpointBusy) return;
    const before = bars.get(node)?.key;
    renderRows();
    const row = currentRow(node);
    if (!row || before !== row.key) return;
    if (C.resumeIdentity(S.workpoint.resume) === row.key) changeWorkpoint('clear-resume', null, row.key);
    else if (!S.resolved.has(row.key)) changeWorkpoint('set-resume', B.capture(row, S.rows));
  }
  function toggleSectionResume(heading) {
    if (!validCurrent() || !S.config.workpoints || !S.workpointReady || S.workpointBusy) return;
    const before = sectionControls.get(heading)?.key;
    renderRows(); renderSections(S.rows);
    const section = S.sections.find(s => s.heading === heading && s.key === before);
    if (!section || !sectionControls.get(heading) || sectionControls.get(heading).resume.disabled) return;
    const row = S.rows.find(r => r.key === section.message);
    if (!row) return;
    if (C.resumeIdentity(S.workpoint.resume) === section.key) changeWorkpoint('clear-resume', null, section.key);
    else changeWorkpoint('set-resume', C.resumeRecord({ ...B.capture(row, S.rows, heading), label: section.text, section: section.key, ancestors: section.ancestors }));
  }
  function editNote() {
    if (!validCurrent() || !S.workpointReady || S.workpointBusy || !S.config.workpoints) return;
    S.notice = ''; S.noteDraft = { base: S.workpoint.note, text: S.workpoint.note };
    updatePanel(); ui.noteInput.focus();
  }
  async function saveNote() {
    if (!S.noteDraft || !validCurrent() || !S.config.workpoints) return;
    const draft = S.noteDraft, epoch = S.epoch;
    if (await changeWorkpoint('set-note', draft.text, draft.base)) {
      if (epoch === S.epoch && S.noteDraft === draft) { S.noteDraft = null; updatePanel(); }
    }
  }
  function clearHighlight() {
    clearTimeout(highlightTimer); highlightTimer = null;
    highlighted?.removeAttribute('data-cgw-jump-highlight'); highlighted = null;
  }
  function cancelJump() { jumpToken++; S.seeking = false; }
  function jumpToBookmark(key) {
    if (!S.config.bookmarks || !S.bookmarkReady) return;
    return jumpToRecord(S.bookmarks.find(b => b.key === key), 'bookmarks');
  }
  function jumpToResume() {
    if (!S.config.workpoints || !S.workpointReady) return;
    return jumpToRecord(S.workpoint.resume, 'workpoints');
  }
  async function jumpToRecord(record, feature) {
    if (!validCurrent() || !record || S.seeking || !S.config[feature]) return;
    const key = record.key, saved = B.snapshot(D.turns()), priorReveal = S.jumpKey;
    const historyRecords = feature==='messageCount' ? models?.recordsFor(S.info.id) : null;
    const match = rows => historyRecords ? CGWModelLabels.historyRow(historyRecords,rows,key) : B.exactRow(rows,key);
    if(feature==='messageCount' && !historyRecords) return;
    const newlyExpanded = new Set();
    clearHighlight(); S.rangeStart = null;
    // Keep the destination visible as soon as it mounts. Do not collapse it
    // between locating its DOM identity and aligning its actual message body.
    S.jumpKey = S.config.messages && S.resolved.has(key) && !S.reveal ? key : null;
    const token = ++jumpToken, epoch = S.epoch;
    const alive = () => token === jumpToken && epoch === S.epoch && validCurrent() && S.config[feature];
    const report = S.navReport = { version: '0.4.15', kind: record.section ? 'heading' : feature === 'workpoints' ? 'resume-message' : feature==='messageCount'?'navigator':'bookmark', status: 'searching', probes: 0, landChecks: 0 };
    const started = performance.now(), deadline = started + 32000;
    S.seeking = true; S.notice = ''; updatePanel();
    let success = false;
    const targetNow = () => {
      if (!alive()) return null;
      if (!historyRecords && S.config.messages && S.resolved.has(key) && !S.reveal) S.jumpKey = key;
      renderRows(); renderSections(S.rows);
      const row = match(feature==='messageCount'?D.turns():S.rows);
      if(row && S.config.messages && S.resolved.has(row.key) && !S.reveal && S.jumpKey!==row.key) {
        S.jumpKey=row.key; renderRows(); renderSections(S.rows);
      }
      if (!row) return { reason:'target-unmounted' };
      let destination = B.messageNode(row), highlight = row.shell;
      if (record.section) {
        const section = D.sections(row, { includeEmpty: true }).find(s => s.key === record.section);
        if (!section) return { reason:'heading-missing' };
        if (S.config.sections) {
          for (const ancestor of section.ancestors) if (S.completed.has(ancestor) && !S.expandedSections.has(ancestor)) {
            S.expandedSections.add(ancestor); newlyExpanded.add(ancestor);
          }
          renderSections(S.rows);
        }
        destination = highlight = section.heading;
      }
      return { row, node:destination, highlight };
    };
    try {
      renderRows(); renderSections(S.rows);
      let failure = 'message-not-found';
      // A target may be remounted while its reserved height is changing.
      // Reacquire it by exact ID rather than scrolling a stale DOM node.
      for (let attempt=0; attempt<2 && alive() && performance.now()<deadline-1200; attempt++) {
        report.attempts = attempt+1;
        const row = await B.seek(record, { alive, report, match, timeout:Math.min(attempt ? 8000 : 23000, Math.max(100,deadline-performance.now()-4500)) });
        if (!alive()) return;
        if (!row) { failure='message-not-found'; break; }
        report.status = 'aligning';
        const result = await B.land(targetNow, { alive, report, timeout:Math.min(4500,Math.max(100,deadline-performance.now())) });
        if (!alive()) return;
        if (result.ok && result.target.highlight.isConnected) {
          highlighted = result.target.highlight;
          highlighted.setAttribute('data-cgw-jump-highlight', '');
          highlightTimer = setTimeout(clearHighlight, 3600);
          success = true; report.status = 'landed'; panelOpen = false; navigationOpen=false; updatePanel();
          break;
        }
        failure=result.reason || 'layout-shift';
        if (failure==='heading-missing') break;
      }
      if (!success && alive()) {
        report.status = failure;
        S.notice = failure==='heading-missing' ? 'Saved heading not found. It may have been edited or regenerated.' : failure==='message-not-found' ? 'Message not found in the available history. Try the original response branch or load older history.' : 'Could not verify the message position. Try jumping again after the conversation finishes loading.';
      }
    } catch (e) { if (alive()) { report.status='navigation-error'; S.notice = 'Could not jump to message: ' + e.message; } }
    finally {
      if (!success && alive()) {
        // Failure must not strand the user at an unrelated message. Restore
        // the original reading anchor and any temporary reveal state.
        S.jumpKey = priorReveal;
        for (const section of newlyExpanded) S.expandedSections.delete(section);
        renderRows(); renderSections(S.rows);
        try { report.readingPositionRestored = await B.restore(saved,{alive}); } catch { report.readingPositionRestored=false; }
      }
      if (!alive() && !success) report.status='cancelled';
      report.elapsedMs = Math.round(performance.now()-started);
      if (token === jumpToken && epoch === S.epoch) { S.seeking = false; updatePanel(); }
    }
  }
  function currentRow(node) { return S.rows.find(r => r.el === node); }
  function validCurrent() { return S.info && C.sessionInfo(location.href)?.id === S.info.id; }
  async function changeResolved(mode, keys = []) {
    if (!validCurrent() || S.busy) return;
    const epoch = S.epoch, url = S.info.url, revision = resolutionRevision;
    S.jumpKey = null; S.busy = true; S.notice = ''; renderRows(); updatePanel();
    try {
      const next = await send('resolve', { url, mode, keys });
      if (epoch === S.epoch) { if (revision === resolutionRevision) S.resolved = new Set(next); S.rangeStart = null; }
    } catch (e) { if (epoch === S.epoch) S.notice = e.message; }
    finally { if (epoch === S.epoch) { S.busy = false; renderRows(); renderSections(S.rows); updatePanel(); } }
  }
  function primaryAction(node, single = false) {
    if (!validCurrent()) return;
    // Re-scan because a virtualized row can be recycled without navigation.
    const before = bars.get(node)?.key;
    renderRows();
    const row = currentRow(node), item = bars.get(node);
    if (!row || before !== row.key || !item) return;
    if (S.resolved.has(row.key)) changeResolved('remove', item.group);
    else changeResolved('add', S.config.pairResolve && !single ? C.expandPairs(S.rows, [row.key]) : [row.key]);
  }
  function rangeAction(node, exact = false) {
    if (!validCurrent() || S.busy) return;
    const before = bars.get(node)?.key;
    renderRows();
    const row = currentRow(node);
    if (!row || before !== row.key) return;
    if (!S.rangeStart) { S.rangeStart = row.key; S.notice = 'Select “Resolve to here” on the other end. Only currently loaded messages are included.'; }
    else if (S.rangeStart === row.key) { S.rangeStart = null; S.notice = ''; }
    else {
      const keys = C.range(S.rows.map(r => r.key), S.rangeStart, row.key);
      if (!keys) { S.rangeStart = null; notify('The starting message is no longer loaded. Choose a shorter range or load it again.'); }
      else { changeResolved('add', S.config.pairResolve && !exact ? C.expandPairs(S.rows, keys) : keys); return; }
    }
    renderRows(); updatePanel();
  }
  const STYLE = `
  :host { all: initial; font: 13px/1.4 system-ui, sans-serif; color: CanvasText; color-scheme: light dark; }
  * { box-sizing: border-box; } button,input,textarea { font: inherit; color: inherit; }
  button { appearance:none; background:Canvas; border:1px solid color-mix(in srgb,CanvasText 22%,transparent); border-radius:7px; cursor:pointer; padding:5px 9px; }
  button:hover { background:color-mix(in srgb,CanvasText 8%,Canvas); } button:focus-visible,input:focus-visible,a:focus-visible { outline:2px solid #60a5fa; outline-offset:2px; }
  button:disabled { opacity:.45; cursor:default; } [hidden] { display:none !important; }
  .shell { display:flex; flex-direction:column; align-items:flex-end; gap:8px; max-height:calc(100vh - 88px); max-height:calc(100dvh - 88px); }
  .launcher-row { display:flex; gap:6px; align-items:center; }
  .navigator-panel.navigator { padding:10px; width:min(320px,calc(100vw - 32px)); display:flex; flex-direction:column; }
  .navigator-list { display:flex; flex-direction:column; gap:2px; min-height:0; max-height:min(52vh,480px); overflow:auto; overscroll-behavior:contain; }
  .navigator-row { display:flex; align-items:center; flex:0 0 auto; min-width:0; gap:2px; border-radius:7px; }
  .navigator-row[data-resolved="true"] { opacity:.62; }
  .navigator-list button { display:flex; gap:6px; align-items:center; min-width:0; border:0; padding:6px 5px; text-align:left; }
  .navigator-main { flex:1; }
  .navigator-reply { flex:none; }
  .navigator-index { font-size:11px; font-variant-numeric:tabular-nums; min-width:24px; text-align:right; opacity:.75; }
  .navigator-preview { flex:1; min-width:0; overflow:hidden; white-space:nowrap; text-overflow:ellipsis; }
  .navigator-status { display:inline-flex; align-items:center; flex:none; padding:2px; }
  .navigator-pending { font-size:10px; opacity:.7; padding-right:5px; flex:none; }
  .navigator-icon { flex:none; width:14px; height:14px; }
  .navigator-row .navigator-reply { padding:6px; }
  .navigator-row .navigator-main:focus-visible,.navigator-row .navigator-reply:focus-visible { outline-offset:-2px; }
  .count-badge { color:CanvasText; background:Canvas; border:1px solid color-mix(in srgb,CanvasText 35%,transparent); font-size:12px; font-weight:600; border-radius:999px; padding:4px 8px; white-space:nowrap; }
  .launcher { flex:none; max-width:100%; overflow-wrap:anywhere; border-radius:999px; padding:8px 13px; box-shadow:0 3px 16px #0002; font-weight:600; }
  .panel, .navigator-panel { background:Canvas; border:1px solid color-mix(in srgb,CanvasText 18%,transparent); border-radius:12px; width:min(345px,calc(100vw - 32px)); max-height:min(73vh,620px); min-height:0; max-width:100%; flex:0 1 auto; overflow:auto; padding:14px; box-shadow:0 8px 32px #0003; }
  .header { display:flex; justify-content:space-between; align-items:center; gap:8px; margin-bottom:10px; } .header strong { font-size:15px; }
  .section { border-top:1px solid color-mix(in srgb,CanvasText 12%,transparent); padding-top:12px; margin-top:12px; }
  .muted { opacity:.68; font-size:11px; } p { margin:5px 0 8px; } h3 { font-size:12px; font-weight:650; margin:0 0 6px; }
  .actions { display:flex; gap:6px; flex-wrap:wrap; } .notice { overflow-wrap:anywhere; font-size:11px; margin-top:8px; }
  .tree { display:flex; flex-direction:column; gap:3px; margin:8px 0; max-height:230px; overflow:auto; }
  .node { display:flex; gap:5px; align-items:center; min-height:24px; } .node a { display:block; color:inherit; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; text-decoration:none; }
  .node a:hover { text-decoration:underline; } .node.current { font-weight:650; } .node .arrow { opacity:.5; flex:none; }
  .report { display:block; width:100%; height:110px; margin-top:8px; font:11px/1.3 monospace; resize:vertical; background:Canvas; color:CanvasText; border:1px solid currentColor; border-radius:6px; }
  .workpoint { display:grid; gap:8px; margin-bottom:12px; padding-bottom:10px; border-bottom:1px solid color-mix(in srgb,CanvasText 12%,transparent); }
  .workpoint-heading { display:flex; align-items:center; justify-content:space-between; gap:6px; }
  .workpoint-heading h3 { margin:0; }
  .note-view { white-space:pre-wrap; overflow-wrap:anywhere; text-align:left; width:100%; max-height:145px; overflow:auto; padding:7px 9px; border-radius:7px; }
  .note-view.empty-note { color:color-mix(in srgb,CanvasText 72%,Canvas); }
  .note-editor { display:grid; gap:6px; }
  .note-editor textarea { width:100%; min-height:68px; max-height:200px; resize:vertical; padding:8px; border:1px solid color-mix(in srgb,CanvasText 30%,transparent); border-radius:7px; background:Canvas; color:CanvasText; }
  .note-editor textarea:focus-visible { outline:2px solid #60a5fa; outline-offset:2px; }
  .resume-row { display:flex; align-items:center; gap:4px; min-width:0; }
  .resume-link { flex:1; min-width:0; text-align:left; overflow:hidden; white-space:nowrap; text-overflow:ellipsis; }
  .resume-clear { flex:none; padding:4px 8px; }
  .bookmarks h3 { margin-bottom:6px; } .bookmark-list { display:flex; flex-direction:column; gap:2px; max-height:min(42vh,340px); overflow:auto; }
  .bookmark-row { display:flex; align-items:center; gap:2px; min-width:0; }
  .bookmark-row button { border:0; } .bookmark-link { flex:1; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; text-align:left; padding:7px 6px; }
  .bookmark-remove { flex:none; padding:3px 7px; opacity:.55; font-size:16px; } .bookmark-remove:hover { opacity:1; }
  .empty { padding:3px 0; margin:0; } .quick { display:grid; gap:6px; margin-top:10px; }
  .compact-actions { align-items:center; } .more { border-top:1px solid color-mix(in srgb,CanvasText 12%,transparent); margin-top:10px; padding-top:8px; } .more > summary, details.section > summary { cursor:pointer; color:CanvasText; opacity:.8; padding:4px 0; }
  .more[open] > summary { margin-bottom:8px; } .seek { display:flex; justify-content:space-between; align-items:center; gap:6px; margin-top:8px; }
  .form { display:flex; gap:5px; } input { min-width:0; width:100%; background:Canvas; border:1px solid color-mix(in srgb,CanvasText 24%,transparent); border-radius:6px; padding:6px; }
  `;
  function ensureWidget() {
    if (widget?.isConnected) return;
    if (!document.body) return;
    widget = el('div', { id: 'cgw-widget', 'data-cgw-ui': '' });
    const shadow = widget.attachShadow({ mode: 'open' });
    const style = el('style', {}, STYLE), shell = el('div', { class: 'shell' });
    const panel = el('section', { class: 'panel', 'aria-label': 'ChatGPT Workflow', hidden: '' });
    const header = el('div', { class: 'header' });
    const close = button('Close', () => { cancelJump(); panelOpen = false; updatePanel(); ui.launcher.focus(); });
    header.append(el('strong', {}, 'Workflow'), close);
    const workpointSection = el('div', { class: 'workpoint' });
    const noteHeading = el('div', { class: 'workpoint-heading' });
    const noteEdit = button('Edit', editNote, 'Edit your private next-action note');
    noteHeading.append(el('h3', {}, 'Next action'), noteEdit);
    const noteView = button('Add next action', editNote, 'Edit your private next-action note'); noteView.className = 'note-view';
    const noteEditor = el('div', { class: 'note-editor', hidden: '' });
    const noteInput = el('textarea', { 'aria-label': 'Next action note', placeholder: 'What needs doing next?', maxlength: String(C.NOTE_LIMIT), rows: '3' });
    noteInput.addEventListener('input', e => { e.stopPropagation(); if (S.noteDraft && validCurrent()) S.noteDraft.text = noteInput.value; });
    // Keep note editing out of site-level bubble-phase keyboard shortcuts.
    for (const event of ['keydown','keypress','keyup','beforeinput']) noteInput.addEventListener(event, e => e.stopPropagation());
    const noteSave = button('Save', saveNote, 'Save locally in this extension');
    const noteCancel = button('Cancel', () => { S.noteDraft = null; S.notice = ''; updatePanel(); noteView.focus(); });
    const noteActions = el('div', { class: 'actions' }); noteActions.append(noteSave, noteCancel); noteEditor.append(noteInput, noteActions);
    const resumeRow = el('div', { class: 'resume-row', hidden: '' });
    const resumeLink = button('Resume', jumpToResume, 'Jump to your saved resume point'); resumeLink.className = 'resume-link';
    const resumeClear = button('×', () => { if (S.workpoint.resume) changeWorkpoint('clear-resume', null, C.resumeIdentity(S.workpoint.resume)); }, 'Clear resume point');
    resumeClear.className = 'resume-clear'; resumeClear.setAttribute('aria-label', 'Clear saved resume point');
    resumeRow.append(resumeLink, resumeClear);
    const resumeHint = el('p', {class: 'muted empty'}, 'Use the flag on a message or heading to set a resume point.');
    workpointSection.append(noteHeading, noteView, noteEditor, el('h3', {style:'margin:0'}, 'Resume point'), resumeRow, resumeHint);
    const bookmarkSection = el('div', { class: 'bookmarks' });
    const bookmarkList = el('div', { class: 'bookmark-list', 'aria-label': 'Bookmarks in this conversation' });
    bookmarkSection.append(el('h3', {}, 'Bookmarks'), bookmarkList);
    const seekingRow = el('div', { class: 'seek', hidden: '', role: 'status' });
    const cancelSeek = button('Cancel', () => { cancelJump(); S.notice = ''; updatePanel(); });
    seekingRow.append(el('span', {}, 'Finding message…'), cancelSeek);
    // Shared by bookmark and resume searches, including when bookmarks are disabled.
    const messageSection = el('div');
    const stats = el('span', { class: 'muted' });
    const reveal = button('Show resolved', () => { S.reveal = S.jumpKey ? false : !S.reveal; S.jumpKey = null; renderRows(); updatePanel(); });
    const clear = button('Restore all', () => { if (confirm('Restore every resolved message in this conversation?')) changeResolved('clear'); });
    const cancelRange = button('Cancel range', () => { S.rangeStart = null; S.notice = ''; renderRows(); updatePanel(); });
    const report = el('textarea', { class: 'report', readonly: '', hidden: '', 'aria-label': 'Layout report (no conversation contents)' });
    const layout = button('Copy layout report', async () => {
      if (validCurrent()) renderRows();
      report.value = JSON.stringify(D.layoutReport(validCurrent()?S.rows:D.turns(), S.resolved), null, 1);
      try {
        await navigator.clipboard.writeText(report.value);
        report.hidden = true; notify('Layout report copied. It contains structural information only.');
      } catch (_) {
        report.hidden = false; report.focus(); report.select(); notify('Copy the selected layout report manually.');
      }
    }, 'Copy anonymous layout diagnostics for troubleshooting. No chat text, conversation URLs or message identifiers.');
    const actions = el('div', { class: 'actions compact-actions' }); actions.append(reveal, cancelRange, stats);
    messageSection.append(actions);
    const completedSection = el('div');
    const sectionStats = el('span', { class: 'muted' });
    const revealCompleted = button('Show completed', () => { S.revealSections = !S.revealSections; S.expandedSections.clear(); renderSections(); updatePanel(); });
    const clearCompleted = button('Clear completion marks', () => { if (confirm('Mark all completed sections in this conversation incomplete?')) changeCompleted('clear'); });
    const sectionActions = el('div', { class: 'actions compact-actions' }); sectionActions.append(revealCompleted, sectionStats);
    completedSection.append(sectionActions);
    const branchSection = el('div', { class: 'section' });
    const treeList = el('div', { class: 'tree', 'aria-label': 'Conversation branch tree' });
    const parentInput = el('input', { type: 'url', placeholder: 'Paste parent chat URL', 'aria-label': 'Parent chat URL' });
    const link = button('Link', () => setParent());
    const form = el('div', { class: 'form' }); form.append(parentInput, link);
    const groupOpen = button('Group open tabs', () => { if (validCurrent()) send('group-open', { url: S.info.url }).then(n => notify(n ? `Requested grouping for ${n} open branch tab${n === 1 ? '' : 's'}.` : 'No open parent/child pairs in this window.')).catch(e => notify(e.message)); });
    const unlink = button('Unlink parent', () => { if (validCurrent()) send('unlink-parent', { url: S.info.url }).then(() => notify('Parent relationship removed.')).catch(e => notify(e.message)); });
    parentInput.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); setParent(); } });
    function setParent() {
      if (!validCurrent()) return;
      const parent = parentInput.value.trim();
      if (!C.chat(parent)) { notify('Paste a valid ChatGPT conversation URL.'); return; }
      send('link-parent', { url: S.info.url, parent, title: document.title }).then(() => { parentInput.value = ''; notify('Parent linked.'); }).catch(e => notify(e.message));
    }
    const treeActions = el('div', { class: 'actions' }); treeActions.append(groupOpen, unlink);
    branchSection.append(el('h3', {}, 'Conversation tree'), treeList, form, el('p', {}, ''), treeActions);
    const notice = el('div', { class: 'notice', role: 'status', 'aria-live': 'polite' });
    const health = el('p', { class: 'muted', role: 'status' }, 'Content script active · checking background…');
    const cleanupSection = el('div', { class: 'section' });
    cleanupSection.append(button('Bulk cleanup', () => {
      if (globalThis.CGWCleanup) { panelOpen = false; updatePanel(); CGWCleanup.open(); }
      else notify('Bulk cleanup unavailable. Refresh ChatGPT.');
    }));
    const more = el('details', { class: 'more' });
    const maintenance = el('div', { class: 'actions' }); maintenance.append(clear, clearCompleted);
    const modelHealth = el('p', { class: 'muted', role: 'status' });
    const modelReport = button('Copy model report', async () => {
      if (!models || !validCurrent()) return;
      report.value = JSON.stringify(models.report(S.rows), null, 2);
      try { await navigator.clipboard.writeText(report.value); report.hidden = true; notify('Model report copied. No message contents, IDs or credentials.'); }
      catch (_) { report.hidden = false; report.focus(); report.select(); notify('Copy the selected model report manually.'); }
    }, 'Copy anonymous model metadata diagnostics (no IDs, tokens, or conversation content).');
    const navReport = button('Copy navigation report', async () => {
      report.value = JSON.stringify(S.navReport || {version:'0.4.15',status:'no-jump-yet'}, null, 2);
      try { await navigator.clipboard.writeText(report.value); report.hidden = true; notify('Navigation report copied. No message contents or IDs.'); }
      catch (_) { report.hidden = false; report.focus(); report.select(); notify('Copy the selected navigation report manually.'); }
    }, 'Copy anonymous results of the last bookmark or resume jump.');
    const sidebarReport = button('Copy sidebar report', async () => {
      report.value=JSON.stringify({version:'0.4.15',attempts:sidebarReports},null,2);
      try { await navigator.clipboard.writeText(report.value); report.hidden=true;notify('Sidebar report copied. No titles, URLs or IDs.'); }
      catch (_) { report.hidden=false;report.focus();report.select();notify('Copy the selected sidebar report manually.'); }
    },'Copy anonymous structure and outcome of the last modified-click attempts.');
    const diagnostics = el('details', { class: 'section' }); diagnostics.append(el('summary', {}, 'Diagnostics'), health, layout, modelHealth, modelReport, navReport, sidebarReport, report);
    diagnostics.addEventListener('toggle', () => updatePanel());
    const refreshModels = button('Refresh model labels', () => { models?.retry(); notify('Refreshing model metadata…'); }, 'Reload reported metadata for this conversation (read-only).');
    more.append(el('summary', {}, 'More'), refreshModels, maintenance, branchSection, cleanupSection, diagnostics);
    const quick = el('div', { class: 'quick' }); quick.append(messageSection, completedSection);
    const noChat = el('p', { class: 'muted', hidden: '' }, 'Open a conversation to use message and tree controls.');
    panel.append(header, workpointSection, bookmarkSection, seekingRow, quick, noChat, notice, more);
    const launcher = button('Workflow', () => { if (panelOpen || navigationOpen) cancelJump(); navigationOpen=false; panelOpen = !panelOpen; updatePanel(); }); launcher.className = 'launcher'; launcher.setAttribute('aria-expanded', 'false');
    const countBadge=button('Exchanges',()=>{cancelJump();panelOpen=false;navigationOpen=!navigationOpen;S.notice='';updatePanel();});
    countBadge.className='count-badge';countBadge.hidden=true;countBadge.setAttribute('aria-expanded','false');
    const navigation=el('section',{class:'navigator-panel navigator','aria-label':'Conversation exchanges',hidden:''});
    const navHeading=el('div',{class:'header'}), navTitle=el('strong',{},'Exchanges');
    const navClose=button('Close',()=>{cancelJump();navigationOpen=false;updatePanel();countBadge.focus();});
    const navList=el('div',{class:'navigator-list','aria-label':'Exchanges in conversation order'});
    const navNotice=el('p',{class:'muted',role:'status',hidden:''});
    navHeading.append(navTitle,navClose);navigation.append(navHeading,navList,navNotice);
    const launcherRow=el('div',{class:'launcher-row'});launcherRow.append(countBadge,launcher);
    shell.append(launcherRow, panel, navigation); shadow.append(style, shell); document.body.append(widget);
    ui = { panel, launcher, countBadge, navigation,navTitle,navList,navNotice,navSig:null,navBusy:null, refreshModels, modelHealth, modelReport, diagnostics, stats, reveal, clear, cancelRange, messageSection, completedSection, sectionStats, revealCompleted, clearCompleted, branchSection, treeList, parentInput, groupOpen, unlink, notice, health, more, maintenance, noChat, bookmarkSection, bookmarkList, seekingRow, quick, workpointSection, noteView, noteEdit, noteEditor, noteInput, noteSave, noteCancel, resumeRow, resumeLink, resumeClear, resumeHint, bookmarkSig: '', treeSig: '' };
  }
  function navigatorIcon(kind) {
    const paths={reply:'M4 4h16v12H9l-5 4z',resolved:'m5 12 4 4L19 6',bookmark:'M6 4h12v17l-6-4-6 4z',resume:'M5 21V3m0 1h14l-4 5 4 5H5'};
    const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
    for(const [name,value] of Object.entries({viewBox:'0 0 24 24',class:'navigator-icon','aria-hidden':'true'}))svg.setAttribute(name,value);
    const path=document.createElementNS(svg.namespaceURI,'path');
    for(const [name,value] of Object.entries({d:paths[kind],fill:'none',stroke:'currentColor','stroke-width':'1.7','stroke-linecap':'round','stroke-linejoin':'round'}))path.setAttribute(name,value);
    svg.append(path);return svg;
  }
  function navigatorStatus(kind,label) {
    const span=el('span',{class:'navigator-status','data-status':kind,title:label,'aria-label':label,role:'img'});
    span.append(navigatorIcon(kind));return span;
  }
  function renderNavigator() {
    if(!S.config.messageCount || !S.info) navigationOpen=false;
    ui.navigation.hidden=!navigationOpen;
    setAttr(ui.countBadge,'aria-expanded',String(navigationOpen));
    if(!navigationOpen) {
      if(ui.navSig!==null){ui.navList.replaceChildren();ui.navSig=null;ui.navBusy=null;}
      return;
    }
    const exchanges=models?.exchangesFor(S.info.id);
    const records=models?.recordsFor(S.info.id);
    // Preserve the previous verified list and reading position during a
    // metadata refresh, but prevent navigation from a stale branch.
    if(exchanges && records) {
      const M=CGWModelLabels, rows=S.rows;
      const resolved=M.historyMarks(records,rows,S.resolved);
      const bookmarked=M.historyMarks(records,rows,new Set(S.bookmarks.map(b=>b.key)));
      const flagged=M.historyMarks(records,rows,new Set(S.workpoint.resume?[S.workpoint.resume.key]:[]));
      const view=exchanges.map(group=>{
        const messages=[group.prompt,...group.replies].filter(Boolean);
        const identities=messages.map(e=>M.historyRecord(records,e.key));
        return {group,resolved:identities.length>0&&identities.every(r=>resolved.has(r)),bookmarked:identities.some(r=>bookmarked.has(r)),flagged:identities.some(r=>flagged.has(r))};
      });
      const sig=JSON.stringify(view);
      const total=exchanges.filter(x=>x.prompt&&x.replies.length).length;
      setText(ui.navTitle,total.toLocaleString()+(total===1?' exchange':' exchanges'));
      if(sig!==ui.navSig) {
        const list=ui.navList, oldTop=list.scrollTop;
        const follow=ui.navSig===null||list.scrollHeight-list.clientHeight-oldTop<=16;
        // Use geometry relative to the scroll viewport; offsetTop alone can
        // refer to a different positioned ancestor.
        const listTop=list.getBoundingClientRect().top;
        const first=follow?null:[...list.children].find(n=>n.getBoundingClientRect().bottom>listTop);
        const anchorKey=first?.dataset.exchangeKey, anchorOffset=first?first.getBoundingClientRect().top-listTop:0;
        const fragment=document.createDocumentFragment();
        for(const {group,resolved,bookmarked,flagged} of view) {
          const reply=group.replies.at(-1), primary=group.prompt||reply;
          if(!primary)continue;
          const number=group.number===null?'—':String(group.number);
          const row=el('div',{class:'navigator-row','data-exchange-key':group.key,'data-resolved':String(resolved)});
          const name=(group.prompt?'Prompt: ':'Reply: ')+primary.label;
          const jump=target=>jumpToRecord(C.bookmarkRecord(target),'messageCount');
          const b=button('',()=>jump(primary),name);
          b.className='navigator-main';b.setAttribute('aria-label',`${number}. ${name}`);
          b.append(el('span',{class:'navigator-index'},number),el('span',{class:'navigator-preview'},primary.label));
          row.append(b);
          if(resolved)row.append(navigatorStatus('resolved','Resolved exchange'));
          if(bookmarked)row.append(navigatorStatus('bookmark','Contains bookmarked message'));
          if(flagged)row.append(navigatorStatus('resume','Contains resume point'));
          if(group.prompt&&reply) {
            const label='Reply: '+reply.label;
            const r=button('',()=>jump(reply),label+(group.replies.length>1?' (last of '+group.replies.length+' reply records)':''));
            r.className='navigator-reply';r.setAttribute('aria-label',`${number}. ${label}`);r.append(navigatorIcon('reply'));row.append(r);
          } else if(group.prompt)row.append(el('span',{class:'navigator-pending',title:'Awaiting a visible response'},'Pending'));
          fragment.append(row);
        }
        list.replaceChildren(fragment);ui.navSig=sig;ui.navBusy=null;
        if(follow)list.scrollTop=list.scrollHeight;
        else {
          const next=[...list.children].find(n=>n.dataset.exchangeKey===anchorKey);
          if(next)list.scrollTop+=next.getBoundingClientRect().top-list.getBoundingClientRect().top-anchorOffset;
          else list.scrollTop=oldTop;
        }
      }
    }
    const disabled=S.seeking||!exchanges;
    if(ui.navBusy!==disabled){ui.navBusy=disabled;for(const b of ui.navList.querySelectorAll('button'))b.disabled=disabled;}
    const notice=S.seeking?'Finding message… (Close to cancel)':S.notice||(!exchanges?'Full active-branch history updating or unavailable.':'');
    setText(ui.navNotice,notice);ui.navNotice.hidden=!notice;
  }
  function updatePanel() {
    if (!ui) return;
    if(!S.config.messageCount || !S.info) navigationOpen=false;
    const fallbackCount=renderCount();
    renderNavigator();
    widget.hidden = !fallbackCount && !S.config.messages && !S.config.bookmarks && !S.config.workpoints && !S.config.sections && !S.config.branches && !((S.config.modelLabels || S.config.messageTimes) && models);
    ui.refreshModels.hidden = !(S.config.modelLabels || S.config.messageTimes || S.config.messageCount) || !models || !S.info;
    ui.modelHealth.hidden = ui.modelReport.hidden = ui.refreshModels.hidden;
    // Only compute the structural diagnostics while its panel is open.
    if (!ui.modelHealth.hidden && ui.diagnostics.open && panelOpen) {
      const d = models.report(S.rows);
      setText(ui.modelHealth, d.blocked ? `Model lookup: ${d.stage} / ${d.code}${d.status ? ' (HTTP '+d.status+')' : ''}` : d.busy ? 'Model lookup in progress…' : d.stage === 'complete' ? `Models matched: ${d.matchedWithModel}/${d.assistantRows} · Effort: ${d.matchedWithEffort}/${d.assistantRows} · Times: ${d.userRowsWithTime + d.assistantRowsWithTime}/${d.userRows + d.assistantRows}` : 'Model lookup waiting');
    }
    const background = boot?.status.background || 'not checked';
    setText(ui.health, `Content script active · Background: ${background}${S.info ? '' : ' · Open a conversation to use message and tree controls.'}`);
    ui.panel.hidden = !panelOpen;
    setAttr(ui.launcher, 'aria-expanded', String(panelOpen));
    ui.workpointSection.hidden = !S.config.workpoints || !S.info;
    const wpDisabled = !S.workpointReady || S.workpointBusy || S.seeking;
    const editing = !!S.noteDraft;
    ui.noteEditor.hidden = !editing; ui.noteView.hidden = editing; ui.noteEdit.hidden = editing || !S.workpoint.note;
    ui.noteView.disabled = ui.noteEdit.disabled = wpDisabled;
    ui.noteInput.disabled = ui.noteSave.disabled = ui.noteCancel.disabled = wpDisabled;
    setText(ui.noteView, !S.workpointReady ? 'Loading…' : S.workpoint.note || 'Add next action');
    ui.noteView.classList.toggle('empty-note', !S.workpoint.note);
    if (editing && ui.noteInput.value !== S.noteDraft.text) ui.noteInput.value = S.noteDraft.text;
    if (!editing && ui.noteInput.value) ui.noteInput.value = '';
    const resume = S.workpoint.resume;
    ui.resumeRow.hidden = !resume; ui.resumeHint.hidden = !!resume;
    setText(ui.resumeHint, S.workpointReady ? 'Use the flag on a message or heading to set a resume point.' : 'Loading…');
    setText(ui.resumeLink, resume ? resume.label : 'Resume');
    setAttr(ui.resumeLink, 'title', resume ? 'Jump to resume point: ' + resume.label : 'Jump to resume point');
    ui.resumeLink.disabled = ui.resumeClear.disabled = wpDisabled;
    ui.bookmarkSection.hidden = !S.config.bookmarks || !S.info;
    ui.noChat.hidden = !!S.info;
    ui.seekingRow.hidden = !S.seeking;
    const bookmarkSig = JSON.stringify([S.info?.id, S.bookmarks, S.bookmarkReady, S.bookmarkBusy, S.seeking]);
    if (ui.bookmarkSig !== bookmarkSig) {
      ui.bookmarkSig = bookmarkSig; ui.bookmarkList.replaceChildren();
      if (!S.bookmarks.length) ui.bookmarkList.append(el('p', { class: 'muted empty' }, S.bookmarkReady ? 'Use the bookmark icon on a message.' : 'Loading bookmarks…'));
      for (const record of S.bookmarks) {
        const row = el('div', { class: 'bookmark-row' });
        const jump = button(record.label, () => jumpToBookmark(record.key), record.label);
        jump.className = 'bookmark-link'; jump.disabled = S.seeking;
        const remove = button('×', () => changeBookmark('remove', { key: record.key }), 'Remove bookmark');
        remove.className = 'bookmark-remove'; remove.setAttribute('aria-label', 'Remove bookmark: ' + record.label); remove.disabled = S.bookmarkBusy || S.seeking;
        row.append(jump, remove); ui.bookmarkList.append(row);
      }
    }
    ui.messageSection.hidden = !S.config.messages || !S.info || (!S.resolved.size && !S.rangeStart);
    ui.completedSection.hidden = !S.config.sections || !S.info || !S.completed.size;
    ui.quick.hidden = ui.messageSection.hidden && ui.completedSection.hidden;
    ui.branchSection.hidden = !S.config.branches || !C.chat(location.href);
    setText(ui.sectionStats, `${S.completed.size} completed`);
    setText(ui.revealCompleted, S.revealSections ? 'Collapse completed' : 'Show completed');
    ui.revealCompleted.disabled = !S.completed.size || !S.sectionReady || S.sectionBusy;
    ui.clearCompleted.hidden = ui.completedSection.hidden;
    ui.clearCompleted.disabled = ui.revealCompleted.disabled;
    setText(ui.stats, S.resolved.size ? `${S.resolved.size} resolved` : '');
    setText(ui.reveal, S.reveal || S.jumpKey ? 'Collapse resolved' : 'Show resolved');
    ui.reveal.disabled = !S.resolved.size || S.busy; ui.reveal.hidden = !S.resolved.size;
    ui.clear.hidden = !S.config.messages || !S.info || !S.resolved.size;
    ui.clear.disabled = ui.reveal.disabled;
    ui.maintenance.hidden = ui.clear.hidden && ui.clearCompleted.hidden;
    ui.cancelRange.hidden = !S.rangeStart;
    setText(ui.notice, S.notice);
    ui.notice.hidden = !S.notice;
    const family = S.info ? C.family(S.tree, S.info.id) : [];
    const sig = JSON.stringify([S.info?.id, family]);
    if (ui.treeSig !== sig) {
      ui.treeSig = sig; ui.treeList.replaceChildren();
      if (!family.length) ui.treeList.append(el('div', { class: 'muted' }, 'No tracked branches for this chat.'));
      for (const n of family) {
        const current = n.id === S.info.id;
        const row = el('div', { class: current ? 'node current' : 'node' });
        row.style.paddingLeft = `${Math.min(n.depth, 12) * 12}px`;
        row.append(el('span', { class: 'arrow', 'aria-hidden': 'true' }, n.depth ? '↳' : '•'));
        const a = el('a', { href: n.url, title: n.title || n.url }, n.title || n.url);
        if (current) a.setAttribute('aria-current', 'page');
        a.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); if (!current) fire('open', { url: n.url, active: !(e.metaKey || e.ctrlKey) || e.shiftKey, reuse: !(e.metaKey || e.ctrlKey) }); });
        a.addEventListener('auxclick', e => { if (e.button === 1) { e.preventDefault(); e.stopPropagation(); fire('open', { url: n.url, active: e.shiftKey }); } });
        row.append(a); ui.treeList.append(row);
      }
    }
    ui.groupOpen.disabled = family.length < 2;
    ui.unlink.hidden = !(S.info && Object.hasOwn(S.tree, S.info.id) && S.tree[S.info.id].parent);
  }
  function scan() {
    routeCheck(); ensureWidget(); renderRows(); renderSections(S.config.messages ? S.rows : undefined);
    beginHandoff();
    analyses?.scan(settingsLoaded && S.config.collapseAnalyzed, location.href);
    updatePanel();
    if (widget?.isConnected) boot?.ready(S.rows.length, !!S.info, S.config.messages, S.sections.length, S.config.sections);
    if (S.info && C.chat(location.href) && S.config.branches) {
      const sig = S.info.url + '|' + document.title;
      if (S.visit !== sig) { S.visit = sig; fire('visit', { url: S.info.url, title: document.title }); }
    }
  }
  window.addEventListener('cgw-health-change', () => queue(0));
  let branchDown = null, branchReleased = null, navDown = null, navReleased = null;
  const sidebarReports = [];
  function gestureTarget(e) {
    const path=e.composedPath();
    if (path.some(n=>n?.matches?.('[data-cgw-ui]'))) return null;
    return path.find(n=>n?.nodeType===1) || e.target;
  }
  function recordSidebar(e,target,status) {
    const report={event:e.type,button:e.button,meta:!!e.metaKey,ctrl:!!e.ctrlKey,shift:!!e.shiftKey,enabled:!!S.config.newTabs,settingsLoaded,status,...D.sidebarGestureReport(target,location.href)};
    sidebarReports.push(report); if(sidebarReports.length>8)sidebarReports.shift(); return report;
  }
  function suppress(e) { e.preventDefault(); e.stopImmediatePropagation(); }
  function openNavigation(nav,active,report) {
    report.status='opening';
    send('open',{url:nav.url,active:!!active}).then(()=>{report.status='opened';}).catch(error=>{report.status='background-error'; if(handoff)handoff.toast(error.message); else notify(error.message);});
  }
  function sameNavigation(nav,target) {
    if(!target?.closest) return false;
    const current=D.navigationTarget(target,location.href);
    return !!current && current.url===nav.url && (current.control===nav.control || nav.control.contains(current.control) || current.control.contains(nav.control));
  }
  function releaseMatches(released,e,target) {
    return released && Date.now()-released.at<1000 && e.button===released.button && target && (released.control===target || released.control.contains(target) || D.destination(target,location.href)===released.url);
  }
  function modifiedGesture(e) { return !e.altKey && ((e.button === 0 && (e.metaKey || e.ctrlKey)) || e.button === 1); }
  function branchControl(target) { return target?.closest?.('button,a,[role="menuitem"],[role="button"],[data-testid]'); }
  function handleClick(e) {
    if (!e.isTrusted) return;
    if (e.type !== 'pointerup' && branchReleased && Date.now() - branchReleased.at < 700 && branchControl(e.target) === branchReleased.control && modifiedGesture(e)) {
      branchReleased = null; e.preventDefault(); e.stopImmediatePropagation(); return;
    }
    const target = gestureTarget(e);
    if (!target?.closest || target.closest('[data-cgw-ui]')) return;
    if(e.type!=='pointerup' && e.type!=='mouseup' && releaseMatches(navReleased,e,target)) { navReleased=null; suppress(e); return; }
    const modified = modifiedGesture(e);
    const branch = D.branchKind(target);
    if (branch && (e.button === 0 || modified)) {
      const info = C.chat(location.href);
      const rows = D.turns();
      const owners = rows.filter(r => r.shell.contains(target) || r.aux.some(node=>node.contains(target)));
      const direct = owners.length === 1 ? owners[0] : null;
      const menu = target.closest('[role="menu"]'), trigger = lastPoint?.trigger;
      const controlled = trigger?.getAttribute('aria-controls'), labelled = menu?.getAttribute('aria-labelledby');
      const compatible = !(controlled && menu?.id && controlled !== menu.id) && !(labelled && trigger?.id && !labelled.split(/\s+/).includes(trigger.id));
      const prior = compatible && lastPoint && lastPoint.chat === info?.id && Date.now() - lastPoint.at < 30000 && trigger?.isConnected ? rows.find(r=>r.key === lastPoint.key && (r.shell.contains(trigger) || r.aux.some(n=>n.contains(trigger)))) : null;
      const row = direct || prior;
      if (S.config.newTabs && modified && handoff) {
        e.preventDefault(); e.stopImmediatePropagation();
        if (!info || !row) { handoff.toast('Could not identify the exact branch point. Use the normal Branch action.'); return; }
        const record = B.capture(row, rows);
        send('branch-new-tab',{url:location.href,record,branch,active:e.shiftKey}).catch(error=>handoff.toast(error.message));
        return;
      }
      if (S.config.branches && info && e.button === 0) fire('branch-intent', { url: info.url, title: document.title, at: Date.now(), point: row?.key || null });
      return;
    }
    if ((S.config.branches || S.config.newTabs) && e.button === 0 && D.isMore(target)) {
      const owners = D.turns().filter(r => r.shell.contains(target) || r.aux.some(node => node.contains(target)));
      const row = owners.length === 1 ? owners[0] : null;
      const info = C.chat(location.href);
      lastPoint = row && info ? { key: row.key, chat: info.id, at: Date.now(), trigger: target.closest('button,[role="button"]') } : null;
    }
    const nav = D.navigationTarget(target,location.href);
    if (modified) {
      const report=recordSidebar(e,target,nav?'click-fallback':'unrecognized');
      if (S.config.newTabs && nav) { suppress(e); openNavigation(nav,e.shiftKey,report); }
      else if(!S.config.newTabs)report.status='disabled';
    } else if (nav && S.config.branches && e.type === 'click' && e.button === 0) fire('cancel-branch');
  }
  // Shadow-DOM-aware light dismiss. Do not consume the click or react to
  // programmatic disclosure toggles: the user's intended page action proceeds.
  window.addEventListener('click', e => {
    if ((!panelOpen && !navigationOpen) || !e.isTrusted || e.composedPath().includes(widget)) return;
    cancelJump(); panelOpen = false; navigationOpen=false; updatePanel();
  }, true);
  // Capture at press time, before the app's pointerdown/mousedown handlers
  // navigate the current tab. Commit only on release over the same target.
  // A subsequent compatibility click/auxclick is consumed, not opened twice.
  function press(e) {
    if(!e.isTrusted) return;
    // Mouse events can follow pointer events for the same physical gesture.
    if(e.type==='mousedown' && (navDown || branchDown)) { suppress(e); return; }
    navDown=null; branchDown=null; navReleased=null; branchReleased=null;
    const target=gestureTarget(e);
    if(!target?.closest || !modifiedGesture(e))return;
    if(handoff && S.config.newTabs && D.branchKind(target)) {
      branchDown={control:branchControl(target),pointerId:e.pointerId,button:e.button}; suppress(e); return;
    }
    const nav=D.navigationTarget(target,location.href);
    const report=recordSidebar(e,target,!S.config.newTabs?'disabled':nav?'pressed':'unrecognized');
    if(!S.config.newTabs || !nav)return;
    navDown={...nav,pointerId:e.pointerId,button:e.button,active:e.shiftKey,report}; suppress(e);
  }
  function release(e) {
    if(!e.isTrusted)return;
    const target=gestureTarget(e);
    if(navDown && (e.type==='mouseup' || e.pointerId===navDown.pointerId) && e.button===navDown.button) {
      const down=navDown; navDown=null; suppress(e);
      navReleased={...down,at:Date.now()};
      if(S.config.newTabs && sameNavigation(down,target)) openNavigation(down,down.active||e.shiftKey,down.report);
      else down.report.status='cancelled';
      return;
    }
    if(e.type==='mouseup' && releaseMatches(navReleased,e,target)) { suppress(e); return; }
    const down=branchDown;
    if(!down || e.type==='pointerup' && e.pointerId!==down.pointerId || e.button!==down.button)return;
    branchDown=null;
    if(branchControl(target)!==down.control || !modifiedGesture(e))return;
    branchReleased={control:down.control,at:Date.now()}; handleClick(e);
  }
  window.addEventListener('pointerdown',press,true);
  window.addEventListener('mousedown',press,true);
  window.addEventListener('pointerup',release,true);
  window.addEventListener('mouseup',release,true);
  window.addEventListener('pointercancel', () => { if(navDown)navDown.report.status='cancelled';navDown=null;branchDown=null; }, true);
  window.addEventListener('click', handleClick, true);
  window.addEventListener('auxclick', handleClick, true);
  window.addEventListener('popstate', () => { if (S.config.branches) fire('cancel-branch'); queue(0); });
  window.addEventListener('pageshow', () => queue(0));
  window.addEventListener('wheel', e => { if (S.seeking && e.isTrusted && !e.composedPath().includes(widget)) { cancelJump(); S.notice = 'Search cancelled.'; updatePanel(); } }, { capture: true, passive: true });
  window.addEventListener('keydown', e => { if (S.seeking && e.isTrusted && (e.key === 'Escape' || !e.composedPath().includes(widget) && ['ArrowUp','ArrowDown','PageUp','PageDown','Home','End',' '].includes(e.key))) { cancelJump(); S.notice = ''; updatePanel(); } }, true);
  window.addEventListener('pointerdown', e => { if (S.seeking && e.isTrusted && !e.composedPath().includes(widget)) { cancelJump(); S.notice = ''; updatePanel(); } }, true);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) queue(0); });
  browser.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    if (changes[C.SETTINGS]) { settingsLoaded = true; settingsRevision++; S.config = { ...C.DEFAULTS, ...changes[C.SETTINGS].newValue }; S.visit = ''; if (!S.config.messages) { S.rangeStart = null; S.reveal = false; S.jumpKey = null; } if (!S.config.bookmarks && !S.config.workpoints && !S.config.messageCount) { cancelJump(); clearHighlight(); S.jumpKey = null; } if (!S.config.workpoints) S.noteDraft = null; if(!S.config.messageCount && navigationOpen) {navigationOpen=false;cancelJump();} if (!S.config.sections) { S.expandedSections.clear(); S.revealSections = false; } }
    if (changes[C.TREE]) { treeRevision++; S.tree = changes[C.TREE].newValue || {}; }
    if (S.info && changes[C.resolvedKey(S.info.id)]) { resolutionRevision++; S.resolved = new Set(changes[C.resolvedKey(S.info.id)].newValue || []); if (!S.resolved.has(S.jumpKey)) S.jumpKey = null; }
    if (S.info && changes[C.bookmarksKey(S.info.id)]) {
      bookmarkRevision++; S.bookmarkReady = true; S.bookmarks = C.readBookmarks(changes[C.bookmarksKey(S.info.id)].newValue);
    }
    if (S.info && changes[C.workpointKey(S.info.id)]) {
      workpointRevision++; S.workpointReady = true; S.workpoint = C.readWorkpoint(changes[C.workpointKey(S.info.id)].newValue);
    }
    if (S.info && changes[C.completedKey(S.info.id)]) {
      completionRevision++; S.sectionReady = true;
      S.completed = new Set((changes[C.completedKey(S.info.id)].newValue || []).filter(C.validSectionKey));
      for (const key of S.expandedSections) if (!S.completed.has(key)) S.expandedSections.delete(key);
    }
    queue(0);
  });
  const initialTree = treeRevision, initialSettings = settingsRevision;
  browser.storage.local.get([C.SETTINGS, C.TREE]).then(data => {
    if (initialSettings === settingsRevision) S.config = { ...C.DEFAULTS, ...data[C.SETTINGS] };
    settingsLoaded = true;
    if (initialTree === treeRevision) S.tree = data[C.TREE] || {};
    queue(0);
  }).catch(e => notify(e.message));
  function start() {
    if (observer || !document.documentElement) return;
    observer = new MutationObserver(records => {
      // Ignore extension UI writes, but not removal of our controls by React.
      if (records.some(r => {
        const target = r.target.nodeType === 3 ? r.target.parentElement : r.target;
        if (target?.closest?.('[data-cgw-ui]')) return false;
        if (r.type === 'characterData') return !!(S.info?.surface==='codex-cloud' && target?.closest?.('main,[data-codex-transcript]') && !target?.closest?.('form,[contenteditable="true"],nav,aside,pre,code')) || !!target?.closest?.('h1,h2,h3,h4,h5,h6') || !!(S.config.collapseAnalyzed && analyses?.labelChanged(target)) || !!(S.resolved.size && !target?.closest?.('[data-message-author-role],[data-content-search-unit-key]')); 
        return r.type === 'attributes' || [...r.addedNodes, ...r.removedNodes].some(n => !n.matches?.('[data-cgw-ui]')) || [...r.removedNodes].some(n => n.matches?.('[data-cgw-bar],[data-cgw-section-controls],[data-cgw-model-label],[data-cgw-time-only],[data-cgw-message-count],#cgw-widget'));
      })) queue();
    });
    observer.observe(document.documentElement, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['href','data-href','data-url','data-to','data-route','data-navigation-url','data-navigation-href','data-route-href','data-target-url','data-destination','data-path','to','data-message-role','data-role','data-item-id','data-item-type','data-test-id','data-message-actions','data-assistant-markdown','data-markdown-text-style','data-model-slug','data-model','data-effort','data-created-at','data-message-created-at','data-message-create-time','data-message-timestamp','data-dil-source-message-id', 'data-dil-message-id', 'data-chatgpt-selection-message-id', 'data-message-model-slug', 'data-message-thinking-effort', 'data-thinking-effort', 'data-reasoning-effort', 'data-chatgpt-search-message-ids', 'data-message-id', 'data-turn-id', 'data-turn-key', 'data-content-search-unit-key', 'data-message-author-role', 'data-turn', 'data-testid', 'aria-label', 'aria-busy', 'aria-expanded', 'aria-labelledby', 'aria-controls', 'aria-disabled', 'disabled', 'open', 'data-state', 'data-virtual-spacer', 'data-measured-turn', 'data-content-search-turn-key', 'data-chatgpt-search-unit-key', 'data-conversation-role', 'hidden', 'aria-hidden'] });
    // History API calls made in the page's JS realm are not guaranteed to be
    // visible to isolated content scripts. A cheap URL/title check covers them.
    let last = location.href + '|' + document.title;
    setInterval(() => { const next = location.href + '|' + document.title; if (last !== next) { last = next; queue(0); } }, 700);
    queue(0);
  }
  if (document.documentElement) start(); else document.addEventListener('DOMContentLoaded', start, { once: true });
})();
