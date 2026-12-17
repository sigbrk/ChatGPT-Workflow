/* DOM adapters kept separate so site changes can be repaired in one place. */
(function (root) {
  'use strict';
  const C = root.CGW;
  const ROLES = ['user', 'assistant'];
  const TURN = '[data-turn="user"],[data-turn="assistant"],[data-testid^="conversation-turn-"],[data-turn-key]';
  const UNIT = '[data-message-author-role="user"],[data-message-author-role="assistant"],[data-content-search-unit-key$=":user"],[data-content-search-unit-key$=":assistant"],[data-chatgpt-search-unit-key$=":user"],[data-chatgpt-search-unit-key$=":assistant"],[data-message-role="user"],[data-message-role="assistant"],[data-role="user"][data-message-id],[data-role="assistant"][data-message-id],[data-role="user"][data-turn-id],[data-role="assistant"][data-turn-id],[data-item-type="userMessage"][data-item-id],[data-item-type="agentMessage"][data-item-id],[data-role="user"][data-item-id],[data-role="assistant"][data-item-id],[data-testid="user-message"][data-turn-id],[data-testid="assistant-message"][data-turn-id],[data-test-id="user-message"][data-turn-id],[data-test-id="assistant-message"][data-turn-id],[data-message-role="user"][data-item-id],[data-message-role="assistant"][data-item-id],[data-conversation-role="user"][data-message-id],[data-conversation-role="assistant"][data-message-id]';
  const GALLERY = '[data-testid="generated-image-gallery"],[data-test-id="generated-image-gallery"],[data-testid="generated-image-preview"],[data-test-id="generated-image-preview"]';
  const MEDIA = '[data-chatgpt-search-message-ids]';
  const CANDIDATES = TURN + ',' + UNIT + ',' + MEDIA;
  const BLOCK = /^(DIV|SECTION|ARTICLE|LI)$/;
  const OUTSIDE = '[data-cgw-ui],nav,aside,header,footer,form,[contenteditable="true"],[role="dialog"],[role="menu"],[hidden],[aria-hidden="true"],[inert],[data-virtual-spacer],[data-virtualized-spacer],pre,code';
  function idsFrom(value) {
    if (typeof value !== 'string') return [];
    let parts;
    try { parts = value.trim().startsWith('[') ? JSON.parse(value) : value.split(/[\s,]+/); } catch { return []; }
    return Array.isArray(parts) ? [...new Set(parts.filter(v => typeof v === 'string' && /^[A-Za-z0-9_-]{1,200}$/.test(v)))].slice(0, 100) : [];
  }
  function explicitRole(el) {
    for (const attr of ['data-turn','data-message-author-role','data-message-role','data-role','data-conversation-role']) {
      const v=el.getAttribute(attr); if (ROLES.includes(v)) return v;
      if (v === 'tool' || v === 'system' || v === 'developer') return null;
    }
    for (const attr of ['data-content-search-unit-key','data-chatgpt-search-unit-key']) {
      const v=(el.getAttribute(attr)||'').split(':').at(-1); if (ROLES.includes(v)) return v;
    }
    const kind=el.getAttribute('data-item-type');
    if (kind === 'userMessage') return 'user';
    if (kind === 'agentMessage') return 'assistant';
    const test=el.getAttribute('data-testid') || el.getAttribute('data-test-id');
    return test === 'user-message' ? 'user' : test === 'assistant-message' ? 'assistant' : null;
  }
  function isMedia(el) {
    if (!el.matches(MEDIA) || !idsFrom(el.getAttribute('data-chatgpt-search-message-ids')).length) return false;
    if (el.closest('[data-message-author-role="user"],[data-message-role="user"],[data-turn="user"],[data-user-message-bubble]')) return false;
    if (el.matches(GALLERY) || el.querySelector(GALLERY)) return true;
    // Actual signed-in layout: keyless tool-media unit follows a role heading.
    // Never treat a random image, attachment, icon or diff as an answer.
    return el.previousElementSibling?.matches('h4[data-conversation-role="assistant"]') && !!el.querySelector('img');
  }
  function roleOf(el) { return explicitRole(el) || (isMedia(el) ? 'assistant' : null); }
  function messageId(el, role) {
    const unit = [...el.querySelectorAll(UNIT)].find(n => roleOf(n) === role);
    const ownId = el.getAttribute('data-message-id');
    const innerId = unit?.getAttribute('data-message-id') || (unit?.querySelector('[data-message-id]') || el.querySelector('[data-message-id]'))?.getAttribute('data-message-id');
    const turnId = el.getAttribute('data-turn-id');
    const searchKey = el.getAttribute('data-content-search-unit-key') || unit?.getAttribute('data-content-search-unit-key');
    const turnKey = el.getAttribute('data-turn-key') || el.closest('[data-turn-key]')?.getAttribute('data-turn-key');
    const outerSearch = el.getAttribute('data-chatgpt-search-unit-key') || unit?.getAttribute('data-chatgpt-search-unit-key');
    const searchIds = idsFrom(el.getAttribute('data-chatgpt-search-message-ids') || unit?.getAttribute('data-chatgpt-search-message-ids'));
    const transcriptId = el.matches('li[data-message-role]') ? el.id : unit?.matches('li[data-message-role]') ? unit.id : null;
    const itemId = el.getAttribute('data-item-id') || unit?.getAttribute('data-item-id');
    const mediaUnit = isMedia(el) ? el : !unit ? [...el.querySelectorAll(MEDIA)].find(isMedia) : null;
    const mediaId = mediaUnit ? idsFrom(mediaUnit.getAttribute('data-chatgpt-search-message-ids'))[0] : null;
    // Preserve previous keys for recognized text messages; for keyless image
    // replies the record ID, not the enclosing prompt's turn key, is identity.
    const stable = [ownId, innerId, mediaId, transcriptId, itemId, turnId, searchKey, outerSearch, searchIds[0], turnKey].map(C.messageKey).find(Boolean);
    return stable ? C.messageKey(role + ':' + stable) : null;
  }
  function conversationScope(doc = document) {
    const main = doc.querySelector('main') || doc;
    const timelines = [...main.querySelectorAll('[data-app-action-timeline-scroll],[data-conversation-transcript],[data-codex-transcript],[data-work-transcript]')].filter(n => !n.closest('[hidden],[aria-hidden="true"],[inert]') && n.getClientRects().length);
    return timelines.find(n => n.getAttribute('role') === 'region') || timelines[0] || main;
  }
  // The cloud app does not necessarily expose per-message IDs. A fallback
  // matches uniquely identifiable task-turn text against the read-only task
  // history. No ordinal, arbitrary text hash or current picker is an ID.
  const CLOUD_CONTENT = '.markdown,.prose,[data-markdown-text-style],[data-assistant-markdown],[data-user-message-bubble],[data-message-content],[data-testid="user-message"],[data-testid="assistant-message"],[data-test-id="user-message"],[data-test-id="assistant-message"],[class~="whitespace-pre-wrap"],[class~="whitespace-pre-line"],p';
  function visibleText(el) {
    const ignored='[data-cgw-ui],button,[role="button"],svg,.sr-only,[aria-hidden="true"],[hidden],script,style';
    const block=/^(DIV|P|LI|SECTION|ARTICLE|H[1-6]|PRE|BLOCKQUOTE|UL|OL|BR)$/;
    let text='';
    function visit(n) {
      if (text.length>200000) return;
      if (n.nodeType===3) { text+=n.nodeValue; return; }
      if (n.nodeType!==1 || n.matches(ignored)) return;
      if (block.test(n.tagName)) text+=' ';
      for(const child of n.childNodes) visit(child);
      if (block.test(n.tagName)) text+=' ';
    }
    visit(el); return text.length<=200000?text:'';
  }
  const nativeChildren=n=>[...n.children].filter(x=>!x.matches('[data-cgw-ui]'));
  function cloudBlocks(scope) {
    const excluded=OUTSIDE+',table,[data-diff],[data-testid*="diff"],[data-test-id*="diff"],[data-tool-call],[data-tool-result],[data-message-author-role="tool"],[data-testid*="worklog"],[data-test-id*="worklog"]';
    return [...scope.querySelectorAll(CLOUD_CONTENT)].filter(n => !n.closest(excluded) && !n.matches('button,[role="button"]') && (nativeChildren(n).length || n.parentElement&&nativeChildren(n.parentElement).length===1));
  }
  function cloudProbe(doc = document) { return cloudBlocks(conversationScope(doc)).length; }
  function cloudRows(scope, records, recognized) {
    const M=root.CGWModelLabels;
    if (!M || !records?.size) return [];
    const fingerprints=new Map();
    for (const rec of new Set(records.values())) for (const fp of rec.fingerprints || []) {
      if (!fingerprints.has(fp)) fingerprints.set(fp,new Set());
      fingerprints.get(fp).add(rec);
    }
    const matches=new Map();
    for (const node of cloudBlocks(scope)) {
      if (recognized.some(r=>r.el.contains(node)||node.contains(r.el))) continue;
      const fp=M.fingerprint(visibleText(node));
      const group=fp && fingerprints.get(fp);
      if (!group || group.size !== 1) continue;
      const rec=[...group][0];
      if (explicitRole(node) && explicitRole(node)!==rec.role) continue;
      // The collapse stylesheet requires a safe block wrapper without loose
      // text nodes. Use a one-child parent only if it owns nothing else.
      let shell=node;
      if (!BLOCK.test(shell.tagName)||!shell.children.length||bareText(shell)) {
        const parent=shell.parentElement;
        if (!parent || parent===scope || !BLOCK.test(parent.tagName)||nativeChildren(parent).length!==1||bareText(parent)||parent.matches(PROTECTED+','+GAP)) continue;
        shell=parent;
      }
      if (shell.matches(PROTECTED+','+GAP)||shell.querySelector(PROTECTED)||recognized.some(r=>shell.contains(r.el)||r.el.contains(shell))) continue;
      if (!matches.has(rec)) matches.set(rec,new Set());
      matches.get(rec).add(shell);
    }
    const out=[];
    for (const [rec,nodes] of matches) {
      const outer=[...nodes].filter(n=>![...nodes].some(x=>x!==n&&x.contains(n)));
      // Repeated text in multiple independent blocks is ambiguous.
      if (outer.length!==1 || !rec.recordId || !ROLES.includes(rec.role)) continue;
      out.push({el:outer[0],role:rec.role,key:rec.role+':'+rec.recordId,ids:[rec.recordId],cloudMatch:true});
    }
    return out.filter(r=>!out.some(other=>other!==r&&(other.el.contains(r.el)||r.el.contains(other.el))));
  }
  let context=null;
  function setContext(value) { context=value; }
  function turns(doc = document) {
    const scope = conversationScope(doc);
    const candidates = [...scope.querySelectorAll(CANDIDATES)];
    const result = [], seen = new Set(), roots = new Set();
    for (const el of candidates) {
      if (el.closest(OUTSIDE) || !BLOCK.test(el.tagName)) continue;
      let ancestor = el.parentElement?.closest(CANDIDATES);
      let contained = false;
      while (ancestor) {
        if (roots.has(ancestor)) { contained = true; break; }
        ancestor = ancestor.parentElement?.closest(CANDIDATES);
      }
      if (contained) continue;
      // A generic search ID marker is not necessarily a message. Only an
      // explicitly role-bearing unit or generated media is independently eligible.
      if (!el.matches(TURN+','+UNIT) && !isMedia(el)) continue;
      const roles = new Set([roleOf(el), ...[...el.querySelectorAll(UNIT+','+MEDIA)].map(roleOf), ...[...el.querySelectorAll('[data-conversation-role]')].map(n => n.getAttribute('data-conversation-role')).filter(r => ROLES.includes(r))].filter(Boolean));
      if (!roles.size && el.matches('[data-turn-key]') && el.querySelector('[data-user-message-bubble="true"]')) roles.add('user');
      if (roles.size !== 1) continue;
      const role = [...roles][0];
      const key = messageId(el, role);
      if (!key || seen.has(key)) continue;
      if (!el.children.length || bareText(el)) continue;
      seen.add(key); roots.add(el); result.push({ el, role, key });
    }
    if (context?.surface==='codex-cloud') {
      for (const row of cloudRows(scope,context.records,result)) if (!seen.has(row.key)) {
        seen.add(row.key); result.push(row); candidates.push(row.el);
      }
      result.sort((a,b)=>a.el===b.el?0:a.el.compareDocumentPosition(b.el)&4?-1:1);
    }
    return messageLayout(scope, result, candidates);
  }
  // Keep the original row and ID for persistence/sections. Discover its visual
  // envelope separately: newer layouts place selection chips, work summaries
  // and message actions outside the role-bearing content node.
  const PROTECTED = 'main,header,footer,nav,aside,form,[data-app-action-timeline-scroll],[data-thread-user-message-navigation-content],[data-chatgpt-conversation-selection-target],[data-chatgpt-composer],[contenteditable="true"],[role="dialog"],[role="menu"],[role="listbox"],[role="textbox"],[role="log"],[role="feed"],[role="list"],[data-virtualizer],[data-virtual-list],[data-virtualized],#thread,#thread-scroll-container,#conversation-turns';
  const GAP = '[data-virtual-spacer],[data-virtualized-spacer],[data-spacer],[data-placeholder],[data-loading],[aria-busy="true"],[data-testid*="load-more"],[data-testid*="spacer"],[data-testid*="placeholder"]';
  const UI = '[data-cgw-ui]';
  const EXCHANGE = '[data-turn-key],[data-turn="user"],[data-turn="assistant"],[data-testid^="conversation-turn-"]';
  const META = 'h4[data-conversation-role],[data-message-attribution],h5.sr-only,[data-chatgpt-agent-turn-start],[data-chatgpt-agent-turn-end],span[hidden],.sr-only,[role="separator"]';
  const CONTROL = 'button,[role="button"]';
  function auxKind(node) {
    if (node.matches(PROTECTED + ',' + GAP + ',' + CANDIDATES + ',' + UI) || node.querySelector(PROTECTED + ',' + CANDIDATES + ',' + GAP)) return null;
    if (node.matches(META)) return 'metadata';
    const text = (node.textContent || '').replace(/\s+/g, ' ').trim();
    if (/^\d+ selections?$/i.test(text)) return 'selection';
    if (/^(?:worked|thought|reasoned) for (?:\d+\s*(?:h|m|s|hours?|minutes?|seconds?)(?:\s+\d+\s*(?:h|m|s|hours?|minutes?|seconds?))*|(?:a few|a couple of) seconds)$/i.test(text) || /^(?:stopped thinking|thinking\.{0,3})$/i.test(text)) return 'reasoning';
    const buttons = [...(node.matches(CONTROL) ? [node] : []), ...node.querySelectorAll(CONTROL)].filter(b => !b.closest(UI));
    const actionLabels = /^(?:copy(?: (?:message|response|text))?|read aloud|share(?: (?:message|response|prompt))?|more(?: actions| options)?|good response|bad response|thumbs up|thumbs down|edit(?: message)?|retry|regenerate(?: response)?|branch in new chat|(?:open |view )?sources|copy prompt|more actions for this response)$/i;
    const specific = /^(?:copy-turn-action-button|good-response-turn-action-button|bad-response-turn-action-button|read-aloud-turn-action-button|share-turn-action-button|edit-user-message-button|regenerate-turn-action-button|message-actions|turn-actions|assistant-message-actions|user-message-actions)$/i;
    if (node.matches('[data-message-actions],[data-message-content-controls]') || node.querySelector('[data-message-actions]')) return 'actions';
    const testIds = [node, ...node.querySelectorAll('[data-testid],[data-test-id]')].map(b => b.getAttribute('data-testid') || b.getAttribute('data-test-id') || '');
    if (testIds.some(t => specific.test(t))) return 'actions';
    const matches = buttons.filter(b => actionLabels.test(label(b)));
    // A single Share/More button could belong to the global header. Require
    // multiple familiar actions or an explicitly message-specific label.
    if ((matches.length >= 2 && matches.length >= buttons.length - 1) || matches.some(b => /^(?:copy message|copy response|edit message|read aloud|good response|bad response|regenerate response)$/i.test(label(b)))) return 'actions';
    return null;
  }
  function bareText(node) { return [...node.childNodes].some(n => n.nodeType === 3 && n.nodeValue.trim()); }
  function safeAux(node, role) {
    const kind = auxKind(node);
    return kind === 'metadata' || kind === 'actions' || kind === 'selection' && role === 'user' || kind === 'reasoning' && role === 'assistant';
  }
  function messageLayout(scope, rows, candidates) {
    // Count *all* candidate markers, even unrecognized/ID-less turns. A
    // wrapper with another marker must never be hidden with just one row.
    const counts = new Map();
    for (const candidate of candidates) {
      if (candidate.closest(UI + ',nav,aside,[role="dialog"],[contenteditable="true"]')) continue;
      for (let n = candidate; n; n = n.parentElement) {
        counts.set(n, (counts.get(n) || 0) + 1);
        if (n === scope) break;
      }
    }
    const count = n => counts.get(n) || 0;
    // An explicit turn wrapper is a stronger ownership boundary than the
    // button labels inside it. New ChatGPT turns contain both roles plus
    // arbitrarily nested UI, often inside a height-measured outer container.
    const byOwner = new Map();
    for (const row of rows) {
      const owner = row.el.closest(EXCHANGE);
      if (!owner || owner === scope || !scope.contains(owner)) continue;
      if (!byOwner.has(owner)) byOwner.set(owner, []);
      byOwner.get(owner).push(row);
    }
    for (const [owner, members] of byOwner) {
      const containsKnown = node => members.some(r => r.el.contains(node) || node.contains(r.el));
      const unknown = candidates.some(n => owner.contains(n) && !containsKnown(n));
      const roles = new Set(members.map(r => r.role));
      const missingRole = root => [...root.querySelectorAll('[data-conversation-role],[data-content-search-unit-key],[data-chatgpt-search-unit-key]')].some(n => {
        const role = n.getAttribute('data-conversation-role') || (n.getAttribute('data-content-search-unit-key') || n.getAttribute('data-chatgpt-search-unit-key') || '').split(':').at(-1);
        return ROLES.includes(role) && !roles.has(role);
      });
      // Never swallow unidentified turns, empty virtual rows, a nested
      // composer, or a second independent exchange.
      if (unknown || missingRole(owner) || owner.matches(PROTECTED + ',' + GAP) || owner.querySelector(EXCHANGE + ',[data-virtual-spacer],[data-virtualized-spacer],[data-chatgpt-composer],[role="textbox"][contenteditable="true"]')) continue;
      const measured = owner.closest('[data-measured-turn]');
      const measuredSafe = measured && measured !== owner && scope.contains(measured) && count(measured) === count(owner) && !missingRole(measured);
      let envelope = owner;
      for (let p = owner.parentElement, depth = 0; p && p !== scope && depth < 12; p = p.parentElement, depth++) {
        if (p.matches(PROTECTED + ',' + GAP) || !/^(DIV|SECTION|ARTICLE|LI)$/.test(p.tagName) || bareText(p) || count(p) !== count(owner)) break;
        const other = [...p.children].filter(n => n !== envelope && !n.matches(UI));
        if (other.some(n => n.matches(PROTECTED + ',' + GAP + ',[data-measured-turn]') || n.querySelector(PROTECTED + ',' + GAP + ',[data-measured-turn]'))) break;
        // Measured wrappers belong to the turn, even if an auxiliary strip
        // inside is unfamiliar. Other generic wrappers require proof.
        const insideMeasured = measuredSafe && measured.contains(p);
        if (!insideMeasured && !other.every(n => auxKind(n))) break;
        if (insideMeasured || other.length || count(scope) > count(p)) envelope = p;
        else break;
      }
      const exchange = { owner, envelope, members };
      for (const row of members) row.exchange = exchange;
    }
    for (const row of rows) {
      let shell = row.el, path = row.el;
      for (let depth = 0; depth < 16; depth++) {
        const parent = path.parentElement;
        if (!parent || parent === scope || parent.matches(PROTECTED + ',' + GAP) || !/^(DIV|SECTION|ARTICLE|LI)$/.test(parent.tagName) || bareText(parent)) break;
        if (count(parent) - count(path) > Number(parent.matches(CANDIDATES))) break;
        const siblings = [...parent.children].filter(n => n !== path && !n.matches(UI));
        const exchange = row.exchange;
        // Inside a positively identified exchange, a branch containing only
        // this one row owns its nested decorations. Avoid moving up into a
        // mixed-role branch or into a wrapper with a different role marker.
        const inside = exchange && exchange.owner.contains(parent) && parent !== exchange.owner &&
          siblings.every(n => !n.matches(PROTECTED + ',' + GAP) && !n.querySelector(PROTECTED + ',' + GAP) &&
            ![n, ...n.querySelectorAll('[data-conversation-role],[data-chatgpt-search-unit-key]')].some(x => {
              const role = x.getAttribute('data-conversation-role') || (x.getAttribute('data-chatgpt-search-unit-key') || '').split(':').at(-1);
              return ROLES.includes(role) && role !== row.role;
            }));
        if (!inside && !siblings.every(n => safeAux(n, row.role))) break;
        if (row.cloudMatch && siblings.some(n => !safeAux(n,row.role))) break;
        if (siblings.length || count(scope) > count(parent) || inside) shell = parent;
        path = parent;
        if (exchange && path === exchange.envelope) break;
      }
      row.shell = shell; row.aux = []; row.compactAncestors = [];
      for (let parent = shell.parentElement; parent && parent !== scope; parent = parent.parentElement) {
        if (parent.matches(PROTECTED + ',' + GAP) || !/^(DIV|SECTION|ARTICLE|LI)$/.test(parent.tagName)) break;
        if (count(scope) > count(parent) || parent.matches(TURN) || row.exchange?.envelope === parent) row.compactAncestors.push(parent);
        else break;
      }
    }
    // In a flat layout, some adjuncts are siblings of the turn wrappers.
    // Claim only consecutive recognized adjuncts, never a foreign message,
    // unknown element, virtual spacer, or global control.
    const owned = new Map();
    const shells = new Set(rows.map(row => row.shell));
    function claim(row, dir, kinds, anchor = row.shell) {
      for (let n = anchor[dir]; n; n = n[dir]) {
        if (n.matches(UI)) continue;
        if (shells.has(n) || count(n) || owned.has(n)) break;
        if (!kinds.includes(auxKind(n))) break;
        row.aux.push(n); owned.set(n, row);
      }
    }
    for (const row of rows) claim(row, 'previousElementSibling', row.role === 'user' ? ['selection','metadata'] : ['reasoning','metadata']);
    for (const row of rows) claim(row, 'nextElementSibling', row.role === 'user' ? ['actions','selection','metadata'] : ['actions','metadata']);
    for (const row of rows) {
      const exchange = row.exchange;
      if (!exchange || exchange.envelope === row.shell) continue;
      if (exchange.members[0] === row) claim(row, 'previousElementSibling', row.role === 'user' ? ['selection','metadata'] : ['reasoning','metadata'], exchange.envelope);
      if (exchange.members.at(-1) === row) claim(row, 'nextElementSibling', ['actions','metadata'], exchange.envelope);
    }
    for (let i = 0; i < rows.length; i++) {
      const prev = rows[i - 1], row = rows[i];
      row.adjacentToPrevious = !!prev && adjacent(prev, row, owned);
    }
    return rows;
  }
  // Find the bottom native message-action strip, not the message body or
  // global header. Use only the row's own shell and its claimed adjuncts.
  // Return null when uncertain; the caller then uses a local footer.
  function modelLabelHost(row) {
    if (row.role !== 'assistant') return null;
    const excluded = UI + ','+GALLERY+',.markdown,.prose,[data-markdown-text-style],[data-assistant-markdown],[data-response-body],pre,code,table,blockquote,[role="menu"],[role="dialog"],nav,header,footer,form,[contenteditable="true"]';
    const nativeId = /^(?:copy|share|read-aloud|good-response|bad-response|regenerate|retry|more|more-actions|sources)-turn-action-button$/i;
    const stripId = /^(?:message-actions|turn-actions|assistant-message-actions)$/i;
    const action = /^(?:copy(?: (?:message|response|text))?|read aloud|share(?: (?:message|response))?|more(?: actions| options)?|good response|bad response|thumbs up|thumbs down|retry|regenerate(?: response)?|(?:open |view )?sources|more actions for this response)$/i;
    const anchors = [...row.el.querySelectorAll('[data-response-body],.markdown,.prose,[data-markdown-text-style],[data-assistant-markdown],[data-message-author-role="assistant"],[data-content-search-unit-key$=":assistant"],'+GALLERY)].filter(n => !n.closest(UI));
    const body = anchors.at(-1) || row.el;
    const following = (a,b) => !a.contains(b) && !!(a.compareDocumentPosition(b) & 4);
    const roots = [row.shell, ...row.aux.filter(n => auxKind(n) === 'actions')];
    let best = null, bestScore = -1;
    for (const root of roots) {
      // The action row can contain tooltip wrappers around individual buttons.
      const candidates = new Set();
      for (const b of root.querySelectorAll(CONTROL)) {
        if (b.closest(excluded)) continue;
        for (let n = b.parentElement, depth = 0; n && root.contains(n) && depth < 8; n = n.parentElement, depth++) {
          if (n === row.shell || n === row.el) break;
          candidates.add(n);
        }
      }
      for (const host of candidates) {
        if (!/^(DIV|SPAN|SECTION)$/.test(host.tagName) || host.matches(CONTROL + ',' + CANDIDATES) || host.contains(row.el) || host.closest(excluded) || host.querySelector(CANDIDATES + ',[data-response-body],.markdown,.prose,pre,code,table,[role="dialog"],[role="menu"]')) continue;
        // Outside the role-bearing node, only trailing siblings qualify.
        // Within an older article, explicit action IDs/labels can suffice.
        if (!row.el.contains(host) && !following(row.el,host)) continue;
        if (body !== row.el && !body.contains(host) && !following(body,host)) continue;
        const controls = [...host.querySelectorAll(CONTROL)].filter(b => !b.closest(UI));
        if (!controls.length) continue;
        const known = controls.filter(b => nativeId.test(b.getAttribute('data-testid') || '') || action.test(label(b)));
        const specific = controls.filter(b => nativeId.test(b.getAttribute('data-testid') || '')).length;
        const explicit = host.hasAttribute('data-message-actions') || stripId.test(host.getAttribute('data-testid') || host.getAttribute('data-test-id') || '');
        // Avoid mistaking code-copy buttons, reasoning chips or one-off
        // controls for a toolbar. Newer icon-only groups may lack labels;
        // allow a trailing, controls-only strip of >=3 SVG buttons.
        const style = host.ownerDocument.defaultView.getComputedStyle(host);
        const display = style.display;
        const horizontal = /flex/.test(display) && style.flexDirection === 'row';
        const group = host.getAttribute('role') === 'group' || explicit;
        // Some DIL action rows use plain flex containers without role/labels.
        // Require a trailing, controls-only horizontal strip of SVG buttons;
        // do not mistake the surrounding answer, a card or a column for it.
        const controlsOnly = !bareText(host) && [...host.children].every(n =>
          n.matches(UI + ',[hidden],.sr-only,' + CONTROL) || !!n.querySelector(CONTROL));
        const iconOnly = (group || horizontal && controlsOnly) && following(body,host) && controls.length >= 3 && controls.every(b => b.querySelector('svg') && !b.textContent.trim());
        if (!(explicit || known.length >= 2 || specific && known.length >= 1 && following(body,host) || iconOnly)) continue;
        if (!explicit && (controls.length < 2 || !iconOnly && known.length < controls.length - 1)) continue;
        // A column/reverse/grid group does not guarantee a right-hand label.
        // Prefer a horizontal flex row, or inline button group. Do not modify
        // the host's layout or force a label into a hidden action bar.
        if (display === 'contents' || display === 'none' || /grid/.test(display) || /flex/.test(display) && !horizontal || style.visibility !== 'visible' || !host.getClientRects().length) continue;
        // An icon-only block group without a horizontal layout is ambiguous.
        if (iconOnly && !horizontal && !known.length && !explicit) continue;
        const score = known.length * 10 + specific * 2 + (explicit ? 12 : 0) + (horizontal ? 8 : 0) + (group ? 4 : 0) + (iconOnly ? 1 : 0);
        // On ties keep the narrower (first encountered) group.
        if (score > bestScore) { best = host; bestScore = score; }
      }
    }
    return best;
  }
  function turnOrdinal(row) {
    const tag = row.el.closest('[data-testid^="conversation-turn-"]')?.getAttribute('data-testid') || '';
    const m = /^conversation-turn-(\d+)$/.exec(tag);
    return m ? Number(m[1]) : null;
  }
  function adjacent(a, b, owned) {
    // Adjacency follows exchange order, not the inner body wrappers.
    if (a.exchange && a.exchange === b.exchange) return a.exchange.members.indexOf(b) === a.exchange.members.indexOf(a) + 1;
    const ai = turnOrdinal(a), bi = turnOrdinal(b);
    if (ai !== null && bi !== null && bi !== ai + 1) return false;
    const leftShell = a.exchange?.members.at(-1) === a ? a.exchange.envelope : a.shell;
    const rightShell = b.exchange?.members[0] === b ? b.exchange.envelope : b.shell;
    const ancestors = new Set();
    for (let n = leftShell; n; n = n.parentNode) ancestors.add(n);
    let common = rightShell;
    while (common && !ancestors.has(common)) common = common.parentNode;
    if (!common || common === leftShell || common === rightShell) return false;
    // Check every element between the two shells, including between wrapper
    // branches. Unrecognized turns and virtualization gaps break adjacency.
    const ignorable = n => n.nodeType === 8 || n.nodeType === 3 && !n.nodeValue.trim() || n.nodeType === 1 && (n.matches(UI) || auxKind(n) === 'metadata' || owned.get(n) === a || owned.get(n) === b);
    let left = leftShell, right = rightShell;
    while (left.parentNode !== common) {
      for (let n = left.nextSibling; n; n = n.nextSibling) if (!ignorable(n)) return false;
      left = left.parentNode;
    }
    while (right.parentNode !== common) {
      for (let n = right.previousSibling; n; n = n.previousSibling) if (!ignorable(n)) return false;
      right = right.parentNode;
    }
    for (let n = left.nextSibling; n; n = n.nextSibling) {
      if (n === right) return true;
      if (!ignorable(n)) return false;
    }
    return false;
  }
  const HEADING = 'h1,h2,h3,h4,h5,h6';
  const CONTENT = '.markdown,.prose,[data-markdown-text-style],[data-assistant-markdown],[data-response-body]';
  const EXCLUDED = '[data-cgw-ui],pre,code,table,blockquote,ul,ol,nav,aside,[role="dialog"],[role="menu"],[contenteditable="true"]';
  function sectionExcluded(node, scope) {
    const blocked = node.closest(EXCLUDED);
    return !!blocked && scope.contains(blocked);
  }
  function headingText(heading) {
    // Never include our own buttons in an identifier. Avoid cloning React DOM.
    const walker = heading.ownerDocument.createTreeWalker(heading, 4); // SHOW_TEXT
    let text = '', n;
    while ((n = walker.nextNode())) {
      if (!n.parentElement?.closest('[data-cgw-ui]')) text += n.nodeValue;
    }
    return text.replace(/\s+/g, ' ').trim().normalize('NFC');
  }
  function contentRoots(row) {
    const scope = row.el;
    const units = [scope, ...scope.querySelectorAll(UNIT)].filter(n => roleOf(n) === 'assistant' && n.matches(UNIT));
    // Outermost rendered Markdown containers (older and newer layouts).
    const markdown = [scope, ...scope.querySelectorAll(CONTENT)].filter(n => n.matches(CONTENT) && !sectionExcluded(n, scope));
    const roots = markdown.filter(n => !markdown.some(other => other !== n && other.contains(n)));
    if (row.cloudMatch && !roots.length && scope.querySelector(HEADING)) roots.push(scope);
    // A content unit without a Markdown wrapper can itself own rendered headings.
    // Avoid the entire conversation turn, where native message controls live.
    for (const unit of units) {
      if (roots.some(n => unit.contains(n) || n.contains(unit))) continue;
      if (sectionExcluded(unit, scope)) continue;
      if (units.some(other => other !== unit && unit.contains(other) && other.querySelector(HEADING))) continue;
      if (unit.querySelector(HEADING)) roots.push(unit);
    }
    return roots.sort((a, b) => a === b ? 0 : a.compareDocumentPosition(b) & 4 ? -1 : 1);
  }
  function sectionBody(root, heading, end) {
    // Walk the nodes following the heading, ascending through wrappers as
    // needed. Never move or wrap React nodes. If a wrapper contains the next
    // heading, take only its prefix, not the wrapper itself.
    const body = []; let unsafe = false;
    function collect(node) {
      if (node === end) return true;
      if (node.nodeType === 3) { if (node.nodeValue.trim()) unsafe = true; return false; }
      if (node.nodeType !== 1 || node.matches('[data-cgw-ui]')) return false;
      if (end && node.contains(end)) {
        for (const child of node.childNodes) if (collect(child)) return true;
        return false;
      }
      body.push(node); return false;
    }
    for (let current = heading; current && current !== root; current = current.parentNode) {
      for (let n = current.nextSibling; n; n = n.nextSibling) {
        if (collect(n)) return unsafe ? null : body;
      }
    }
    return unsafe ? null : body;
  }
  function sections(row, { includeEmpty = false } = {}) {
    if (row.role !== 'assistant') return [];
    const result = [], occurrences = new Map();
    for (const scope of contentRoots(row)) {
      const headings = [...scope.querySelectorAll(HEADING)].filter(h => !sectionExcluded(h, row.el) && headingText(h));
      const stack = [], ancestorKeys = [];
      for (let i = 0; i < headings.length; i++) {
        const heading = headings[i], level = Number(heading.tagName.slice(1)), text = headingText(heading);
        while (stack.length && stack.at(-1)[0] >= level) { stack.pop(); ancestorKeys.pop(); }
        stack.push([level, text]);
        const signature = JSON.stringify(stack);
        const occurrence = occurrences.get(signature) || 0;
        occurrences.set(signature, occurrence + 1);
        const boundary = headings.slice(i + 1).find(h => Number(h.tagName.slice(1)) <= level) || null;
        const body = sectionBody(scope, heading, boundary);
        const key = C.sectionKey(row.key, stack, occurrence);
        const ancestors = ancestorKeys.filter(Boolean);
        if (key && (body?.length || includeEmpty)) result.push({ heading, body: body || [], key, message: row.key, text, ancestors });
        ancestorKeys.push(key);
      }
    }
    return result;
  }
  // Current and legacy app shells. The shell may not use a <nav> element.
  const SIDEBAR = 'nav,aside,[role="navigation"],#stage-slideover-sidebar,#history,#sidebar,#chat-history,[data-testid="sidebar"],[data-testid="sidebar-nav"],[data-testid="chat-history"],[data-sidebar],[data-app-shell-sidebar],[data-app-shell-sidebar-content],[data-app-shell-navigation],[data-app-shell-side-panel],[data-app-shell-left-sidebar]';
  const ACTION = 'a[href],button,[role="button"],[role="link"],[role="menuitem"],[role="treeitem"],[role="tab"],summary,input,select,textarea';
  const ROUTE_ATTRS = ['href','data-href','data-url','data-to','data-route','data-navigation-url','data-navigation-href','data-route-href','data-target-url','data-destination','data-path','to'];
  const ROUTE_SELECTOR = ROUTE_ATTRS.map(k=>'['+k+']').join(',');
  const IDENT_ATTRS = ['data-testid','data-test-id','id'];
  const EXCLUDE_NAV = '[data-cgw-ui],form,[contenteditable="true"],[role="dialog"],[role="textbox"]';
  const MESSAGE_CONTENT = 'article[data-turn],[data-turn-key],[data-message-author-role],[data-response-body],.markdown,.prose,[data-chatgpt-conversation-selection-target]';
  // Global destinations, not arbitrary action labels or guessed conversation IDs.
  const GLOBAL_PAGES = [
    ['new-chat','/',/^(?:new chat|start (?:a )?new chat|create (?:a )?new chat)$/],
    ['codex','/codex',/^(?:open |go to )?codex(?: cloud)?$/],
    ['projects','/projects',/^(?:all |open |view )?projects$/],
    ['work','/work',/^(?:open |go to )?(?:chatgpt )?work$/],
    ['images','/images',/^(?:open |view )?images$/],
    ['apps','/apps',/^(?:open |view )?apps$/],
    ['plugins','/plugins?plugins_landing=1',/^(?:open |view |browse )?plugins$/],
    ['library','/library',/^(?:open |view )?library$/],
    ['space','/space',/^(?:open |view )?space$/],
    ['gpts','/gpts',/^(?:explore |browse |view )?gpts$/],
    ['atlas','/atlas',/^(?:open )?atlas$/],
    ['tasks','/tasks',/^(?:open |view )?tasks$/]
  ];
  function label(el) {
    return (el.getAttribute('aria-label') || el.getAttribute('title') || el.textContent || '').replace(/\s+/g, ' ').trim().toLowerCase();
  }
  function ids(el) { return IDENT_ATTRS.map(k=>el.getAttribute(k)).filter(Boolean).map(x=>x.toLowerCase()); }
  function globalPage(el, withText = true) {
    const names = ids(el), text = withText ? label(el).replace(/\s*\(opens? in (?:a )?new tab\)$/, '').replace(/\s*[↗⤢]$/, '').trim() : '';
    for (const [kind,path,pattern] of GLOBAL_PAGES) {
      // Anchored identifier patterns only. E.g. sidebar-codex-button,
      // codex-nav-item, create-new-chat-button (both test-id spellings).
      const idPattern = new RegExp('^(?:(?:app-shell|chatgpt|sidebar|navigation|nav|open|go-to|create|start|explore|view|browse|all|item|link|button|entry|tab|shortcut)-)*' + kind + '(?:-(?:sidebar|navigation|nav|link|button|item|entry|tab|trigger|shortcut|home|page))*$');
      if (names.some(n=>idPattern.test(n)) || pattern.test(text)) return {kind,path};
    }
    return null;
  }
  function sidebarRoot(el) {
    for (let n=el; n && n!==document.body && n!==document.documentElement; n=n.parentElement) {
      if (n.matches(SIDEBAR) || ids(n).some(id=>/^(?:(?:app-shell|chatgpt|desktop|left|main|primary|stage)-)*(?:sidebar|chat-history|side-nav|navigation)(?:-(?:content|panel|container|scroll|nav|navigation|menu|list|root))*$/.test(id))) return n;
      // Recognize app-shell sidebar wrappers even when their exact suffix changes.
      if ([...n.attributes].some(a=>/^data-(?:app-shell|chatgpt)-(?:sidebar|left-sidebar|left-panel|side-panel|navigation)(?:-(?:content|panel|container|scroll|nav|list|root|layout|region))*$/.test(a.name))) return n;
    }
    return null;
  }
  function navExcluded(el) {
    return el.matches('[disabled],[aria-disabled="true"],[download],input,select,textarea,summary,[role="menuitemcheckbox"],[role="menuitemradio"],button[type="submit"]') || !!el.closest('[hidden],[aria-hidden="true"],[inert]') || !!el.closest(EXCLUDE_NAV);
  }
  function toggle(el) {
    return el.hasAttribute('aria-expanded') || el.hasAttribute('aria-haspopup') && el.getAttribute('aria-haspopup')!=='false' || el.hasAttribute('aria-controls') || ids(el).some(id=>/(?:^|[-_])(?:toggle|expand|collapse|menu|more|delete|remove|rename|archive|unarchive|pin|unpin|share|settings|signout|logout|create-project|new-project)(?:$|[-_])/.test(id));
  }
  function explicitRoute(el) {
    for (const key of ROUTE_ATTRS) {
      const v=el.getAttribute(key)?.trim();
      if(!v || v==='#' || key==='href' && /^javascript:\s*(?:void\s*\(\s*0\s*\)|;?)\s*;?$/i.test(v))continue;
      if(key!=='href' && !/^(?:\/|https?:\/\/|\.\.?\/)/i.test(v))continue;
      return {key,value:v};
    }
    return null;
  }
  function idDestination(el) {
    // Only use explicit, correctly typed IDs from a navigation row, not
    // labels or arbitrary DOM IDs. Do not infer a project from its title.
    const project=el.getAttribute('data-project-id') || el.getAttribute('data-gizmo-id');
    if (/^g-p-[A-Za-z0-9_-]{1,220}$/.test(project||'')) return '/g/'+project+'/project';
    const conversation=el.getAttribute('data-conversation-id') || el.getAttribute('data-chat-id');
    if (/^[A-Za-z0-9_-]{1,160}$/.test(conversation||'')) return '/c/'+conversation;
    return null;
  }
  function navigationTarget(target, base) {
    if (!target?.closest || target.closest(EXCLUDE_NAV) || target.closest('[disabled],[aria-disabled="true"],[inert],[hidden]')) return null;
    const sidebar = sidebarRoot(target);
    // Walk upward from the actual hit node. Real URL attributes take
    // precedence, including on divs and custom tree items. Stop at an inner
    // action so a conversation's More/Delete control never opens its parent.
    for(let el=target; el && el!==document.body && el!==document.documentElement; el=el.parentElement) {
      if(el===sidebar || el.matches('main,[role="main"]')) break;
      const explicit=explicitRoute(el), action=el.matches(ACTION), tabstop=el.matches('[tabindex]:not([tabindex="-1"])');
      const identified=globalPage(el,false);
      // A label span or inner wrapper must not bypass a containing real link,
      // button, or menu/toggle. A plain custom row is considered only when
      // there is no such ancestor between it and the sidebar boundary.
      const parentControl=el.parentElement?.closest(ACTION+','+ROUTE_SELECTOR);
      const outsideMessage=!el.closest(MESSAGE_CONTENT);
      const insideControl=parentControl && parentControl!==sidebar && (!sidebar || sidebar.contains(parentControl));
      const textPage = sidebar && (action || tabstop || !insideControl && el.matches('[data-testid],[data-test-id],[aria-label],li,div')) ? globalPage(el) : null;
      const rowId = sidebar && (action || tabstop || !insideControl && el.matches('[data-testid],[data-test-id],[aria-label]')) && idDestination(el);
      const isToggle=toggle(el);
      if(isToggle && !(explicit && el.matches('a[href],[role="link"]'))) return null;
      if(!explicit && !action && !identified && !textPage && !rowId) continue;
      if(navExcluded(el)) return null;
      // Non-URL disclosure/menu triggers must retain their native action.
      // Actual links may also expose aria-expanded (e.g. project rows).
      if(explicit) {
        const href=explicit.value, u= !href.startsWith('#') && C.safeUrl(href,base);
        if(!u) return null; // external, javascript:, hash or malformed: native behavior
        const url=C.navigable(u.href) || ((sidebar || outsideMessage && el.matches('a[href]')) ? C.pageUrl(u.href) : null);
        if(url) return {control:el,url,source:explicit.key,sidebar:!!sidebar};
        return null;
      }
      if(toggle(el)) return null;
      if(rowId) return {control:el,url:C.ORIGIN+rowId,source:'typed-id',sidebar:true};
      // Global New Chat is already supported outside the sidebar. For a
      // new app-shell global navigation ID, also accept an exact known ID
      // outside a recognized sidebar, but never inside a message body.
      const page=sidebar ? ((!insideControl || action || tabstop ? identified : null)||textPage) : (outsideMessage && (!insideControl || action || tabstop) && (identified || (action && globalPage(el)?.kind==='new-chat' ? globalPage(el) : null)));
      if(page && insideControl && !toggle(parentControl) && explicitRoute(parentControl) && globalPage(parentControl)?.kind===page.kind) continue;
      if(page && (action || tabstop || !el.querySelector(ACTION+','+ROUTE_SELECTOR))) return {control:el,url:C.ORIGIN+page.path,source:'known-'+page.kind,sidebar:!!sidebar};
      // A real nested action is a hard boundary. A labelled decorative
      // span or wrapper may instead belong to a parent link/control.
      if(action || tabstop) return null;
    }
    return null;
  }
  function destination(target,base) { return navigationTarget(target,base)?.url || null; }
  function countTitleHosts(info, reportedTitle) {
    if(!info) return [];
    const result=[];
    // Only exact conversation-title controls within native headers. Never
    // insert into a response heading, the model picker, or an editable title.
    const norm=t=>String(t||'').replace(/\s+/g,' ').trim();
    const title=norm(reportedTitle);
    if(title) for(const n of document.querySelectorAll('header [data-testid="conversation-title"],header [data-testid="chat-title"],header [data-test-id="conversation-title"],header [data-test-id="chat-title"],header h1,[role="banner"] [data-testid="conversation-title"],[data-conversation-header] [data-conversation-title]')) {
      if(!visibleControl(n)||n.closest(MESSAGE_CONTENT+', [contenteditable],input,textarea,[data-cgw-ui]'))continue;
      const copy=n.cloneNode(true);copy.querySelectorAll('[data-cgw-ui]').forEach(x=>x.remove());
      if(norm(copy.textContent)===title)result.push(n);
    }
    // Sidebar links must carry the exact current conversation ID. Restrict
    // to the recognized sidebar and never attach counts to other chat rows.
    for(const n of document.querySelectorAll('a[href],[data-href],[data-url],[data-to],[data-route],[data-navigation-url],[data-navigation-href],[data-route-href],[data-target-url],[data-destination],[data-path],[to]')) {
      if(!sidebarRoot(n)||!visibleControl(n)||n.closest('[data-cgw-ui], [role="dialog"], form')||n.matches('input,textarea'))continue;
      const route=explicitRoute(n), target=route&&C.sessionInfo(C.safeUrl(route.value,info.url)?.href);
      if(target?.id!==info.id)continue;
      if(result.some(x=>x.contains(n)||n.contains(x)))continue;
      result.push(n);
    }
    return result;
  }
  function sidebarGestureReport(target,base) {
    const result=navigationTarget(target,base);
    const path=[];
    for(let n=target; n?.tagName && path.length<10; n=n.parentElement) {
      // No attribute values, visible text, titles, IDs, URLs or account data.
      path.push({tag:n.tagName.toLowerCase(), role:['button','link','menuitem','treeitem','tab','navigation','dialog','main'].includes(n.getAttribute('role'))?n.getAttribute('role'):undefined,
        attributes:[...ROUTE_ATTRS,...IDENT_ATTRS,'aria-label','aria-expanded','aria-haspopup','aria-controls','data-project-id','data-conversation-id','data-gizmo-id','data-chat-id','tabindex'].filter(k=>n.hasAttribute(k)),
        sidebar:n===sidebarRoot(target)||undefined, known:globalPage(n,false)?.kind, chosen:n===result?.control||undefined});
      if(n===document.body)break;
    }
    return {recognized:!!result,source:result?.source||null,sidebar:!!sidebarRoot(target),path};
  }
  function branchKind(target) {
    const action = target?.closest?.('button,a,[role="menuitem"],[role="button"],[data-testid]');
    if (!action || action.closest('[data-cgw-ui]') || action.matches('[disabled],[aria-disabled="true"]')) return null;
    const el = action.closest('button,a,[role="menuitem"],[role="button"]') || action;
    const text = label(el), test = el.getAttribute('data-testid') || '';
    if (/^branch (?:(?:in|into|to) )?(?:a )?new work(?: (?:session|chat|thread))?$/.test(text) || /^(?:branch-in-new-work|branch-work)(?:-button)?$/.test(test)) return 'work';
    if (/^branch (?:(?:in|into|to) )?(?:a )?new chat$/.test(text) || /^(?:branch-in-new-chat|branch-conversation|branch-chat)(?:-button)?$/.test(test)) return 'chat';
    return null;
  }
  function branchAction(target) { return !!branchKind(target); }
  function visibleControl(el) { return !!el?.isConnected && !!el.getClientRects().length && !el.closest('[hidden],[aria-hidden="true"],[inert]') && getComputedStyle(el).visibility === 'visible'; }
  function moreForRow(row) {
    const nodes = [...new Set([row.shell, ...row.aux].flatMap(n => [...(n.matches('button,[role="button"]') ? [n] : []), ...n.querySelectorAll('button,[role="button"]')]))];
    const matches = nodes.filter(n => !n.closest('[data-cgw-ui],form,[contenteditable="true"],.markdown,.prose,[data-response-body],[role="dialog"]') && visibleControl(n) && !n.matches('[disabled],[aria-disabled="true"]') && (
      /^(?:more(?: actions| options)?|more actions for this response|more message actions)$/.test(label(n)) || /^(?:more-actions-button|more-turn-action-button|more-actions-turn-action-button|message-more-actions-button|more-message-actions-button|turn-action-menu-trigger|assistant-message-more-actions|message-actions-menu-trigger)$/.test(n.getAttribute('data-testid') || '')));
    return matches.length === 1 ? matches[0] : null;
  }
  function isMore(target) {
    const el = target?.closest?.('button,[role="button"]');
    return !!el && (el.hasAttribute('aria-haspopup') || /more|menu|actions/.test(label(el) + ' ' + (el.getAttribute('data-testid') || '')));
  }
  function layoutReport(rows, resolved) {
    // Structure only: no chat text, selectors containing IDs, URLs, HTML,
    // class strings, labels, data attribute values, or conversation metadata.
    const markers = ['data-message-role','data-role','data-item-id','data-item-type','data-turn-id','data-message-actions','data-assistant-markdown','data-markdown-text-style','data-conversation-transcript','data-codex-transcript','data-work-transcript','data-test-id','data-turn-key','data-turn','data-turn-id','data-message-author-role','data-message-id','data-content-search-unit-key','data-content-search-turn-key','data-chatgpt-search-unit-key','data-chatgpt-search-message-ids','data-measured-turn','data-talvt-turn-state','data-response-body','data-conversation-role','data-chatgpt-agent-turn-start','data-virtualized-turn-content','data-app-action-timeline-scroll','data-thread-user-message-navigation-content','data-chatgpt-conversation-selection-target','data-virtual-spacer','data-virtualized-spacer','data-placeholder','data-testid','hidden','aria-hidden','aria-label','role','data-cgw-turn','data-cgw-bar','data-cgw-collapsed','data-cgw-compact-wrapper','data-cgw-aux-hidden'];
    function describe(n) {
      const style = n.ownerDocument.defaultView.getComputedStyle(n);
      return { tag: n.tagName.toLowerCase(), markers: markers.filter(k => n.hasAttribute(k)),
        height: Math.round(n.getBoundingClientRect().height), minHeight: style.minHeight, display: style.display,
        children: n.children.length, controls: n.querySelectorAll('button,[role="button"]').length,
        adjunct: auxKind(n) || undefined,
        collapse: n.getAttribute('data-cgw-collapsed') || n.getAttribute('data-cgw-compact-wrapper') || undefined };
    }
    const selected = rows.filter(r => resolved.has(r.key));
    const sample = (selected.length ? selected : rows).slice(0, 4);
    const scope=conversationScope();
    const markerCounts=Object.fromEntries([...new Set(markers)].map(k=>[k,scope.querySelectorAll(`[${k}]`).length]));
    const inventory={};
    for (const n of [...scope.querySelectorAll('*')].slice(0,12000)) for(const k of n.getAttributeNames()) {
      if (/^data-(?:message|turn|thread|conversation|task|item|codex|work|response|author|role|agent|transcript|markdown|content|chatgpt|test|app-shell)(?:-[a-z]+){0,9}$/.test(k) && k.length<=70) inventory[k]=(inventory[k]||0)+1;
    }
    return { version: '0.4.15', surface:context?.surface || 'chat', markerCounts, markerInventory:inventory, generatedImageGalleries:scope.querySelectorAll(GALLERY).length, cloudContentCandidates:context?.surface==='codex-cloud'?cloudProbe():undefined, loaded: rows.length, resolvedLoaded: selected.length, resolvedTotal: resolved.size,
      visiblePlaceholders: rows.filter(r => r.shell.getAttribute('data-cgw-collapsed') === 'head' && r.shell.getClientRects().length).length,
      rows: sample.map(r => {
        const path = [];
        for (let n = r.el; n && path.length < 16; n = n.parentElement) {
          const parent = n.parentElement;
          path.push({ ...describe(n), shell: n === r.shell || undefined, owner: n === r.exchange?.owner || undefined, envelope: n === r.exchange?.envelope || undefined,
            siblings: parent ? [n.previousElementSibling, n.nextElementSibling].filter(x => x && !x.matches(UI)).map(describe) : [] });
          if (n.matches('main,[data-app-action-timeline-scroll],[role="log"]')) break;
        }
        return { role: r.role, resolved: resolved.has(r.key), adjacent: r.adjacentToPrevious, exchangeSize: r.exchange?.members.length || null, path };
      }) };
  }
  // Keep labels visible and accessible, but out of textContent/innerText
  // when native copy actions read a message. CSS paints the attribute.
  // Only call this for extension-owned text-only leaves.
  function setInlineText(node, text, accessibleLabel = text) {
    if (node.getAttribute('data-cgw-inline-label') !== text) node.setAttribute('data-cgw-inline-label', text);
    if (accessibleLabel) {
      if (node.getAttribute('aria-label') !== accessibleLabel) node.setAttribute('aria-label', accessibleLabel);
    } else if (node.hasAttribute('aria-label')) node.removeAttribute('aria-label');
    if (node.textContent) node.textContent = '';
  }
  root.CGWDOM = { setInlineText, countTitleHosts, turns, conversationScope, setContext, cloudProbe, modelLabelHost, sections, headingText, destination, navigationTarget, sidebarGestureReport, branchAction, branchKind, moreForRow, visibleControl, isMore, label, layoutReport };
})(globalThis);
