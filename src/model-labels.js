/* Per-message attribution and creation timestamps. Read-only, conversation-scoped, memory-only.
 * Values are reported by the web app, not independently verified inference.
 */
(function (root) {
  'use strict';
  const uuid = x => typeof x === 'string' && /^[a-f\d]{8}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{12}$/i.test(x);
  const cloudId = x => typeof x === 'string' && /^codex-task:task_[A-Za-z0-9_-]{1,150}$/.test(x);
  const readable = x => uuid(x) || cloudId(x);
  const id = x => typeof x === 'string' && /^[A-Za-z0-9_-]{1,200}$/.test(x) ? x : null;
  const token = x => typeof x === 'string' && /^[A-Za-z0-9_.-]{1,120}$/.test(x.trim()) ? x.trim() : null;
  const object = x => !!x && typeof x === 'object' && !Array.isArray(x);
  function metadata(m) {
    if (!object(m)) return {};
    const effort = token(m.thinking_effort) || token(m.reasoning_effort) || token(m.reasoning?.effort);
    return { resolved:token(m.resolved_model_slug), model:token(m.model_slug), requested:token(m.requested_model_slug), selected:token(m.default_model_slug), effort, effortField:token(m.thinking_effort) ? 'thinking_effort' : token(m.reasoning_effort) ? 'reasoning_effort' : effort ? 'reasoning.effort' : null };
  }
  function failure(stage, code, status = null, wait = 0) {
    return Object.assign(new Error(code), { stage, code, status, wait });
  }
  // The history API reports message creation time in Unix seconds, including
  // fractions. Missing or invalid values must never be replaced by load time.
  function creationTime(value) {
    if (typeof value === 'string' && /^\d+(?:\.\d+)?$/.test(value)) value = Number(value);
    if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) return null;
    const ms = Math.trunc(value * 1000);
    const date = new Date(ms);
    return Number.isFinite(date.getTime()) && date.getUTCFullYear() <= 9999 ? ms : null;
  }
  // Reuse formatters across DOM scans; local timezone is read on page load.
  const dayFormat = new Intl.DateTimeFormat('en-GB', {day:'numeric', month:'short', year:'numeric'});
  const clockFormat = new Intl.DateTimeFormat('en-GB', {hour:'2-digit', minute:'2-digit', second:'2-digit', hourCycle:'h23'});
  const localFormat = new Intl.DateTimeFormat('en-GB', {dateStyle:'full', timeStyle:'long'});
  function formatTime(ms, source = 'conversation message create_time') {
    if (!Number.isFinite(ms)) return null;
    const date = new Date(ms);
    if (!Number.isFinite(date.getTime())) return null;
    const day = dayFormat.format(date);
    const clock = clockFormat.format(date);
    const local = localFormat.format(date);
    return {text: `${day} · ${clock}`, title: `Message created: ${local} (browser local time)\nUTC: ${date.toISOString()}\nSource: ${source}; not generation completion time.`};
  }
  function isImageTool(m) {
    if (m?.author?.role !== 'tool' || m.metadata?.is_visually_hidden_from_conversation === true) return false;
    const parts=Array.isArray(m.content?.parts)?m.content.parts:[];
    const media=parts.some(x=>object(x) && (x.content_type==='image_asset_pointer' || x.content_type==='image_url') && (x.asset_pointer||x.image_url));
    const aggregate=Array.isArray(m.metadata?.aggregate_result?.messages)&&m.metadata.aggregate_result.messages.some(x=>x?.image_url);
    if (!media&&!aggregate) return false;
    const generated=/^(?:image_gen|dalle)(?:[._-]|$)/i.test(m.author?.name||'')||object(m.metadata?.image_generation)||object(m.metadata?.dalle);
    // Non-image tool messages can contain page screenshots plus substantive
    // tool instructions. Only treat media-only output as a reply otherwise.
    return generated || !parts.some(x=>typeof x==='string'&&x.trim()||object(x)&&typeof x.text==='string'&&x.text.trim());
  }
  function imageInvocation(node, mapping) {
    const seen=new Set();
    for (let parent=node?.parent, i=0; id(parent)&&i<12&&!seen.has(parent); i++) {
      seen.add(parent); const n=mapping[parent], m=n?.message;
      if (!n || m?.author?.role==='user') break;
      if (m?.author?.role==='assistant' && /^(?:image_gen|dalle)(?:[._-]|$)/i.test(m.recipient||'')) return metadata(m.metadata);
      parent=n.parent;
    }
    return null;
  }
  const summaries = new WeakMap();
  function completeBranch(payload) {
    const page = payload.page_info;
    if (page != null && (!object(page) || page.has_previous_page !== false || page.has_next_page !== false)) return null;
    if (!object(payload.mapping)) return null;
    const path = [], seen = new Set();
    let key = payload.current_node;
    if (!id(key)) return null;
    while (key !== null) {
      if (!id(key) || seen.has(key) || !Object.hasOwn(payload.mapping,key)) return null;
      const node = payload.mapping[key];
      if (!object(node) || !Object.hasOwn(node,'parent') || !Object.hasOwn(node,'message')) return null;
      seen.add(key); path.push([key,node]); key = node.parent;
    }
    return path.reverse();
  }
  function visibleMessage(m, rec, node, mapping) {
    if (!m || !rec || rec.hidden) return false;
    if (['user_editable_context','model_editable_context','context','system_error','thoughts','reasoning_recap'].includes(m.content?.content_type)) return false;
    if (m.author?.role === 'tool') {
      // Count actual generated images, not web/browser screenshots.
      return isImageTool(m) && (/^(?:image_gen|dalle)(?:[._-]|$)/i.test(m.author?.name||'') || object(m.metadata?.image_generation) || object(m.metadata?.dalle) || !!imageInvocation(node,mapping));
    }
    if (m.author?.role !== 'user' && m.author?.role !== 'assistant') return false;
    const parts = m.content?.parts;
    // Empty assistant placeholders often follow image tools. Attachment-only
    // prompts, nonempty multimodal parts and other answer formats still count.
    if (Array.isArray(parts)) return parts.some(x=>typeof x==='string'?!!x.trim():object(x)&&Object.keys(x).length>0) || !!m.metadata?.attachments?.length;
    if (typeof m.content?.text==='string') return !!m.content.text.trim() || !!m.metadata?.attachments?.length;
    return !!m.content || !!m.metadata?.attachments?.length;
  }
  // An exchange starts with a visible user prompt. Multiple visible reply
  // records (e.g. generated images plus text) belong to that same exchange.
  // Pending prompts and leading assistant-only content remain navigable but
  // do not inflate the count of prompt/reply pairs.
  function groupExchanges(entries) {
    const groups = [];
    let current = null, number = 0;
    for (const [i,entry] of entries.entries()) {
      const target = {...entry, fraction: entries.length > 1 ? i/(entries.length-1) : 0};
      if (entry.role === 'user' || !current) {
        current = {key:entry.key, number:entry.role==='user'?++number:null, prompt:entry.role==='user'?target:null, replies:[]};
        groups.push(current);
      }
      if (entry.role === 'assistant') current.replies.push(target);
    }
    return groups;
  }
  function summarize(payload, records) {
    const path = completeBranch(payload);
    if (!path) return null;
    const active = new Set(), counted = new Set();
    let user = 0, assistant = 0;
    const entries = [];
    for (const [key,node] of path) {
      const m = node.message;
      if (m === null) continue;
      if (!object(m) || !id(m.id) || typeof m.author?.role !== 'string') return null;
      const rec = records.get(m.id);
      if (rec) active.add(rec);
      if (!visibleMessage(m,rec,node,payload.mapping) || counted.has(m.id)) continue;
      counted.add(m.id);
      if (rec.role==='user') user++; else assistant++;
      // Retain only a small preview, in memory, for the optional navigator.
      // It is never written to extension storage or diagnostics.
      const fragments = Array.isArray(m.content?.parts) ? m.content.parts : [m.content?.text];
      let preview = '';
      for (const part of fragments) {
        const text = typeof part==='string' ? part : typeof part?.text==='string' ? part.text : '';
        if (text) preview += ' '+text.slice(0,240);
        if (preview.length>=240) break;
      }
      preview=preview.replace(/\s+/g,' ').trim();
      if(preview.length>120) preview=preview.slice(0,119)+'…';
      entries.push({key:rec.role+':'+m.id,role:rec.role,label:preview || (m.author.role==='tool'?'Generated image':rec.role==='user'?'Prompt with attachment or media':'Assistant response')});
    }
    const exchanges = groupExchanges(entries);
    const pairs = exchanges.filter(x=>x.prompt && x.replies.length).length;
    return {user,assistant,total:user+assistant,active,entries,exchanges,pairs,title:typeof payload.title==='string'?payload.title.slice(0,500):null};
  }
  // Flat history is ordered by the selected branch. Preserve its metadata
  // even when paginated, but never call a single page the full conversation.
  function normalizeHistory(payload) {
    if (object(payload.mapping) || !Array.isArray(payload.messages)) return payload;
    const mapping = Object.create(null);
    let parent = null;
    for (const m of payload.messages) {
      if (!object(m) || !id(m.id) || Object.hasOwn(mapping,m.id) || typeof m.author?.role!=='string') throw failure('parse','invalid-flat-history');
      mapping[m.id] = {id:m.id,message:m,parent}; parent=m.id;
    }
    // Require explicit pagination flags for a total on the flat endpoint.
    const complete = payload.page_info?.has_previous_page===false && payload.page_info?.has_next_page===false;
    return {...payload,mapping,current_node:complete?parent:null};
  }
  function history(payload, chatId) {
    if (!object(payload)) throw failure('parse','invalid-history-object');
    // A successful exact-path GET may omit the redundant conversation ID.
    // Never accept a conflicting explicit ID. This does not alter cleanup's
    // stricter identity checks for destructive actions.
    const explicit = [payload.conversation_id, payload.id].filter(v => v != null);
    if (explicit.some(v => v !== chatId)) throw failure('parse','conversation-id-mismatch');
    payload = normalizeHistory(payload);
    if (!object(payload.mapping)) throw failure('parse','mapping-missing');
    const records = new Map(), aliases = [], exchanges = new Map();
    for (const [key,node] of Object.entries(payload.mapping)) {
      const m = node?.message;
      const image = isImageTool(m);
      const role = image ? 'assistant' : m?.author?.role;
      if (!id(m?.id) || !['user','assistant'].includes(role)) continue;
      const value = role === 'assistant' ? metadata(m.metadata) : {};
      const invocation = image ? imageInvocation(node,payload.mapping) : null;
      // An explicit parent image-generation call identifies the orchestrating
      // model, not necessarily the image renderer. Never infer an image-engine slug.
      const inherited = image && !value.resolved && !value.model && !!(invocation?.resolved || invocation?.model);
      if (inherited) { value.resolved=invocation.resolved; value.model=invocation.model; value.requested=invocation.requested; value.selected=invocation.selected; }
      if (image && !value.effort && invocation?.effort) { value.effort=invocation.effort; value.effortField='image invocation: '+invocation.effortField; }
      const hidden = !image && (m.metadata?.is_visually_hidden_from_conversation === true || ['thoughts','reasoning_recap','code','execution_output','tether_browsing_display'].includes(m.content?.content_type) || (typeof m.recipient === 'string' && m.recipient !== 'all'));
      const exchange = role === 'assistant' ? id(m.metadata?.turn_exchange_id) : null;
      const rec = { ...value, role, createdAt:creationTime(m.create_time), source:image ? inherited ? 'image-invocation' : 'image-tool' : 'history', complete:role === 'user' || m.status === 'finished_successfully' || m.end_turn === true, hidden };
      records.set(m.id, rec);
      if (exchange) {
        if (!exchanges.has(exchange)) exchanges.set(exchange, []);
        exchanges.get(exchange).push(rec);
      }
      for (const alias of [key,node.id]) if (id(alias) && alias !== m.id) aliases.push([alias,rec]);
    }
    // Final answers can omit effort even when the same exchange's reasoning
    // nodes report it. Accept only an explicit exchange ID and consensus;
    // do not inherit model or settings across adjacent turns.
    for (const group of exchanges.values()) {
      const values = [...new Set(group.map(r=>r.effort).filter(Boolean))];
      if (values.length === 1) {
        const field = group.find(x=>x.effort===values[0])?.effortField;
        for (const r of group) if (!r.hidden && !r.effort) { r.effort = values[0]; r.effortField = 'same exchange: '+field; }
      }
    }
    const aliasMap = new Map();
    for (const [alias,rec] of aliases) if (!records.has(alias)) {
      aliasMap.set(alias, aliasMap.has(alias) && aliasMap.get(alias)!==rec ? null : rec);
    }
    for (const [alias,rec] of aliasMap) if (rec) records.set(alias,rec);
    const summary=summarize(payload,records); if(summary) summaries.set(records,summary);
    return records;
  }
  function fingerprint(text) {
    if (typeof text!=='string') return null;
    const norm=text.normalize('NFC').replace(/\s+/g,' ').trim();
    if (!norm || norm.length>200000) return null;
    // 64-bit identity check for matching already-known backend IDs. A hash
    // never becomes a saved message ID, and ambiguous matches are rejected.
    let hash=0xcbf29ce484222325n;
    for(let i=0;i<norm.length;i++) hash=BigInt.asUintN(64,(hash^BigInt(norm.charCodeAt(i)))*0x100000001b3n);
    return norm.length+':'+hash.toString(16);
  }
  function renderedMarkdown(text) {
    // Match common simple rendered Markdown without doing fuzzy/substring
    // matching. Complex markup can safely fail rather than target the wrong row.
    return text.replace(/^\s{0,3}#{1,6}\s+/gm,'').replace(/^\s*[-*+]\s+/gm,'')
      .replace(/^\s*>\s?/gm,'').replace(/\[([^\]\n]+)\]\([^\n)]+\)/g,'$1')
      .replace(/\*\*([^*\n]+)\*\*|__([^_\n]+)__/g,(_m,a,b)=>a||b)
      .replace(/`([^`\n]+)`/g,'$1');
  }
  function taskTime(value) {
    if (typeof value==='string' && /^\d{4}-\d\d-\d\dT/.test(value) && /(?:Z|[+-]\d\d:\d\d)$/.test(value)) {
      const t=Date.parse(value); return Number.isFinite(t)&&t>0?t:null;
    }
    if ((typeof value==='number'||typeof value==='string'&&/^\d+$/.test(value)) && Number(value)>=1e12 && Number(value)<253402300800000) return Math.trunc(Number(value));
    return creationTime(value);
  }
  function taskHistory(payload, taskId) {
    if (!object(payload)) throw failure('parse','invalid-task-object');
    if ([payload.task_id,payload.task?.id].filter(v=>v!=null).some(v=>v!==taskId)) throw failure('parse','task-id-mismatch');
    if (!object(payload.turn_mapping)&&!Object.hasOwn(payload,'current_user_turn')&&!Object.hasOwn(payload,'current_assistant_turn')) throw failure('parse','task-turns-missing');
    const records=new Map(), ambiguous=new Set();
    function save(key,rec) {
      if (!id(key)||ambiguous.has(key)) return;
      const old=records.get(key);
      if (old&&old!==rec) {
        if (old.role!==rec.role || old.recordId!==rec.recordId) { records.delete(key); ambiguous.add(key); }
        return;
      }
      records.set(key,rec);
    }
    const messageRole=item=>item?.role || item?.author?.role || (item?.type==='userMessage'||item?.type==='user_message'?'user':item?.type==='agentMessage'||item?.type==='assistant_message'?'assistant':null);
    function itemText(item) {
      if(typeof item?.text==='string') return item.text;
      const content=Array.isArray(item?.content)?item.content:Array.isArray(item?.content?.parts)?item.content.parts:[];
      return content.map(c=>typeof c==='string'?c:typeof c?.text==='string'?c.text:'').filter(Boolean).join('\n');
    }
    function add(turn, fallbackId, forcedRole=null) {
      if (!object(turn)) return;
      const turnId=id(turn.id)||id(turn.turn_id)||id(fallbackId);
      if (!turnId || turn.task_id!=null&&turn.task_id!==taskId) return;
      const input=Array.isArray(turn.input_items)?turn.input_items:[];
      const output=Array.isArray(turn.output_items)?turn.output_items:[];
      const items=Array.isArray(turn.items)?turn.items:[];
      // input_items on an assistant turn may contain copied context; never
      // attribute those to the current response. Only explicit turn role or
      // output/input message roles identify the rendered side.
      const turnRole=forcedRole||(['user','assistant'].includes(turn.role)?turn.role:null)||
        (output.some(x=>messageRole(x)==='assistant')?'assistant':input.some(x=>messageRole(x)==='user')?'user':null);
      const roles=turnRole?[turnRole]:[...new Set(items.map(messageRole).filter(x=>['user','assistant'].includes(x)))];
      for(const role of roles) {
        const candidates=(items.length?items:role==='assistant'?output:input).filter(x=>messageRole(x)===role && (!x.type || ['message','userMessage','agentMessage','user_message','assistant_message'].includes(x.type)));
        const turnMeta=metadata(turn.metadata);
        if(role==='assistant') {
          turnMeta.model ||= token(turn.model_slug)||token(turn.model)||token(turn.metadata?.model);
          turnMeta.effort ||= token(turn.reasoning_effort)||token(turn.thinking_effort)||token(turn.reasoning?.effort)||token(turn.effort);
          if(turnMeta.effort&&!turnMeta.effortField)turnMeta.effortField='task turn effort';
        }
        const complete=role==='user'||/^(?:complete|completed|finished|finished_successfully|succeeded|success|failed|cancelled|canceled|interrupted)$/i.test(turn.turn_status||turn.status||'');
        const createdAt=taskTime(turn.create_time??turn.created_at??turn.createdAt??turn.started_at);
        const make=(recordId, parts, item=null)=>{
          const meta=role==='assistant'?metadata(item?.metadata):{};
          const text=parts.map(itemText).filter(Boolean).join('\n');
          return { ...(role==='assistant'?turnMeta:{}),...Object.fromEntries(Object.entries(meta).filter(([,v])=>v!=null)), role, recordId, source:'codex-turn', complete, hidden:false, createdAt:taskTime(item?.create_time??item?.created_at??item?.createdAt)??createdAt, fingerprints:[...new Set([fingerprint(text),fingerprint(renderedMarkdown(text))].filter(Boolean))] };
        };
        if(candidates.length>1&&candidates.every(x=>id(x.id)||id(x.item_id))) {
          for(const item of candidates){ const itemId=id(item.id)||id(item.item_id); save(itemId,make(itemId,[item],item)); }
        } else {
          const item=candidates.length===1?candidates[0]:null;
          const rec=make(turnId,candidates,item);
          save(turnId,rec);
          if(roles.length===1)save(fallbackId,rec);
          if(item)save(id(item.id)||id(item.item_id),rec);
        }
      }
    }
    if(object(payload.turn_mapping)) for(const [key,node] of Object.entries(payload.turn_mapping)) add(node?.turn||node,key);
    else {
      add(payload.current_user_turn,null,'user');
      add(payload.current_assistant_turn,null,'assistant');
    }
    return records;
  }
  function prettyModel(slug) {
    if (!slug) return 'Model unknown';
    const m = slug.match(/^gpt-(\d+)(?:-(\d+)|\.(\d+))?(o)?(?:-(.+))?$/i);
    if (!m) return slug;
    const suffix = m[5] ? ' ' + m[5].split('-').map(s => s ? s[0].toUpperCase() + s.slice(1) : '').join(' ') : '';
    return `GPT-${m[1]}${m[2] || m[3] ? '.' + (m[2] || m[3]) : ''}${m[4] || ''}${suffix}`;
  }
  function prettyEffort(effort, model) {
    if (!effort) return 'effort unknown';
    // The new thinking slider maps these wire values to the picker labels.
    // Older modes and Pro can have different names; preserve their raw values.
    if (/^gpt-(?:6(?:[-.]\d+)?|5[-.]6)-(?:auto-)?thinking(?:-|$)/i.test(model || '')) {
      const map = { standard:'Medium', extended:'High', max:'Extra High', min:'Low' };
      if (Object.hasOwn(map, effort)) return map[effort];
    }
    const map = { xhigh:'Extra High', 'extra_high':'Extra High', 'extra-high':'Extra High' };
    return Object.hasOwn(map, effort) ? map[effort] : effort[0].toUpperCase() + effort.slice(1);
  }
  function label(record, fallback = {}) {
    const historyModel = record?.resolved || record?.model;
    const reported = historyModel || fallback.model;
    const effort = record?.effort || fallback.effort;
    const modelSource = historyModel ? record?.source==='codex-turn' ? 'Codex task turn metadata' : record?.source==='image-invocation' ? 'Image invocation metadata (orchestrating chat model, not image engine)' : record?.source==='image-tool' ? 'Image tool record metadata (image engine not independently identified)' : 'Conversation metadata' : fallback.model ? 'Page attribute (may differ from server metadata)' : 'Unavailable';
    const effortSource = record?.effort ? `${record.source==='codex-turn'?'Codex task turn metadata':'Conversation metadata'}: ${record.effortField}=${record.effort}` : fallback.effort ? `Page attribute: ${fallback.effort}` : 'Unavailable; not inferred from duration or model picker';
    const modelForEffort = record?.requested || record?.selected || reported;
    const selected = record?.selected;
    const routed = reported && record?.requested && record.requested !== 'auto' && record.requested !== reported;
    return { modelText:prettyModel(reported), effortText:prettyEffort(effort, modelForEffort), text:`${prettyModel(reported)} · ${prettyEffort(effort, modelForEffort)}`, title:[`Reported model: ${reported || 'unknown'}`, `Model source: ${modelSource}`, record?.resolved ? `Resolved model: ${record.resolved}` : null, record?.model ? `Message model: ${record.model}` : null, record?.requested ? `Requested model: ${record.requested}` : null, selected ? `Default model at this turn: ${selected}` : null, `Effort: ${effortSource}`, routed ? 'Requested and reported models differ.' : null, 'Reported settings are not proof of the actual compute or backend model.'].filter(Boolean).join('\n') };
  }
  function unique(values) { return [...new Set(values.map(id).filter(Boolean))]; }
  function attrs(row, name) {
    // Never traverse the other half of a mixed user/assistant exchange.
    const nodes = [row.el, ...row.el.querySelectorAll(`[${name}]`)];
    for (let n = row.el.parentElement; n && row.shell.contains(n); n = n.parentElement) {
      nodes.push(n); if (n === row.shell) break;
    }
    // Some builds split a search unit over two nested nodes. The outer
    // explicitly assistant-scoped wrapper may be outside the collapse shell.
    const unit = row.el.closest(`[data-chatgpt-search-unit-key$=":${row.role}"]`);
    if (unit) nodes.push(unit);
    return [...new Set(nodes)].filter(n => !n.closest('[data-cgw-ui]')).map(n => n.getAttribute(name)).filter(Boolean);
  }
  function splitIds(value) {
    if (typeof value !== 'string') return [];
    if (value.trim().startsWith('[')) { try { const v=JSON.parse(value); return Array.isArray(v)?unique(v):[]; } catch { return []; } }
    return unique(value.split(/[\s,]+/));
  }
  function idGroups(row) {
    if (!['user','assistant'].includes(row.role)) return [];
    if (row.ids?.length) return [unique(row.ids)];
    const search = attrs(row, 'data-chatgpt-search-message-ids').flatMap(splitIds);
    const unit = row.key.replace(/^(?:user|assistant):/, '');
    const itemIds=attrs(row,'data-item-id');
    const transcriptIds=attrs(row,'id').filter(v=>v===unit && row.el.getAttribute('data-message-role'));
    const explicitTurns=attrs(row,'data-turn-id');
    // Quoted assistant selections embedded in a user prompt are not its ID.
    if (row.role === 'user') return [attrs(row,'data-message-id'),itemIds,transcriptIds,search,[unit.replace(/:\d+:user$/, '')],explicitTurns].map(unique).filter(x=>x.length);
    return [
      attrs(row,'data-message-id'),itemIds,transcriptIds,
      attrs(row,'data-dil-source-message-id'),
      attrs(row,'data-chatgpt-selection-message-id'),
      search,
      attrs(row,'data-dil-message-id'),
      [unit.replace(/:\d+:assistant$/, '')],explicitTurns
    ].map(unique).filter(x=>x.length);
  }
  function rowIds(row) { return idGroups(row)[0] || []; }
  function pageMetadata(row) {
    const singleton = name => {
      const values = [...new Set(attrs(row,name).map(token).filter(Boolean))];
      return values.length === 1 ? values[0] : null;
    };
    return { model: singleton('data-message-model-slug') || token(row.el.getAttribute('data-model-slug')) || token(row.el.getAttribute('data-model')), effort: singleton('data-message-thinking-effort') || singleton('data-thinking-effort') || singleton('data-reasoning-effort') || token(row.el.getAttribute('data-effort')) };
  }
  function recordFor(records, ids) {
    if (ids.length === 1) return records.get(ids[0]);
    // Ignore *identified* reasoning/tool nodes when a visible answer is also
    // identified. Missing or conflicting visible nodes remain ambiguous.
    const found = ids.map(i => records.get(i));
    if (!found.length || found.some(x=>!x)) return undefined;
    const visible = found.filter(x=>!x.hidden);
    const relevant = visible.length ? visible : found;
    if (relevant.every(x => x.model === relevant[0].model && x.resolved === relevant[0].resolved && x.effort === relevant[0].effort && x.requested === relevant[0].requested && x.selected === relevant[0].selected)) return relevant[0];
    return undefined;
  }
  function recordForRow(records,row) {
    for (const group of idGroups(row)) {
      if (group.some(key=>records.has(key))) {
        if (group.some(key=>records.get(key)?.role && records.get(key).role !== row.role)) return undefined;
        return recordFor(records,group);
      }
    }
  }
  function historyRecord(records,key) {
    if(typeof key!=='string') return null;
    const raw=key.slice(key.indexOf(':')+1), target=records.get(raw);
    return target && !target.hidden && key===target.role+':'+raw ? target : null;
  }
  function exactHistoryRecord(records,row) {
    if(!row.el.isConnected || row.el.closest('[hidden],[aria-hidden="true"],[inert]')) return null;
    for(const group of idGroups(row)) {
      if(!group.some(k=>records.has(k))) continue;
      const found=group.map(k=>records.get(k));
      if(found.some(r=>!r||r.role!==row.role)) return null;
      const visible=new Set(found.filter(r=>!r.hidden));
      return visible.size===1 ? visible.values().next().value : null;
    }
    return null;
  }
  function historyRow(records,rows,key) {
    const target=historyRecord(records,key);
    if(!target) return null;
    const matches=rows.filter(row=>row.role===target.role && exactHistoryRecord(records,row)===target);
    return matches.length===1?matches[0]:null;
  }
  // Match local marks by backend identity or an unambiguous mounted DOM alias.
  // Unknown aliases from unloaded history are intentionally not guessed.
  function historyMarks(records,rows,keys) {
    const marked=new Set();
    if(!records) return marked;
    for(const key of keys) { const rec=historyRecord(records,key); if(rec) marked.add(rec); }
    for(const row of rows) if(keys.has(row.key)) {
      const rec=exactHistoryRecord(records,row); if(rec) marked.add(rec);
    }
    return marked;
  }
  function timestampForRow(records,row) {
    for (const group of idGroups(row)) {
      if (!group.some(key=>records.has(key))) continue;
      const found = group.map(key=>records.get(key));
      if (found.some(r=>!r || r.role !== row.role)) return null;
      const visible = found.filter(r=>!r.hidden);
      if (!visible.length || visible.some(r=>!Number.isFinite(r.createdAt))) return null;
      // A rendered answer may represent several nodes. Do not arbitrarily
      // pick the first timestamp when visible messages have different times.
      return visible.every(r=>r.createdAt === visible[0].createdAt) ? visible[0].createdAt : null;
    }
    return null;
  }
  function transport() {
    // Firefox MV2's privileged fetch is not the same as a website request.
    // Prefer its documented page-context fetch, retaining the existing
    // authenticated tab/container and same-origin cookie behavior.
    if (typeof root.content?.fetch === 'function') return {name:'page-context',fetcher:root.content.fetch.bind(root.content)};
    return {name:'standard',fetcher:(...args)=>root.fetch(...args)};
  }
  async function load(chatId, trace=()=>{}, options={}) {
    if (!readable(chatId)) throw failure('route','invalid-chat-id');
    const t=options.fetcher?{name:'provided',fetcher:options.fetcher}:transport();
    const origin='https://chatgpt.com';
    const loc=options.href || root.location?.href || origin;
    const project=new URL(loc,origin).pathname.match(/^\/g\/(g-p-[a-f0-9]{32})\/c\//i)?.[1];
    const cookie = name=>{try{return decodeURIComponent((root.document?.cookie || '').split(';').map(s=>s.trim()).find(s=>s.startsWith(name+'='))?.slice(name.length+1)||'');}catch{return '';}};
    trace({transport:t.name, stage:'session'});
    async function get(path, stage, headers={}) {
      const controller=new AbortController(), timer=setTimeout(()=>controller.abort(),30000);
      try {
        let res;
        try { res=await t.fetcher(origin+path,{method:'GET',credentials:'include',cache:'no-store',redirect:'error',headers:{Accept:'application/json',...headers},signal:controller.signal}); }
        catch { throw failure(stage,'network-or-timeout',0); }
        trace({stage,status:res.status || (res.ok?200:0)});
        if(!res.ok){
          const raw=res.headers?.get?.('retry-after'); const seconds=raw==null?NaN:Number(raw);
          const date=raw?Date.parse(raw)-Date.now():NaN;
          const wait=Number.isFinite(seconds)&&seconds>=0?Math.max(1000,seconds*1000):Number.isFinite(date)?Math.max(1000,date):60000;
          throw failure(stage,'http-error',res.status,wait);
        }
        try{return await res.json();}catch{throw failure(stage,'invalid-json',res.status||200);}
      }finally{clearTimeout(timer);}
    }
    const session=await get('/api/auth/session','session');
    const access=session?.accessToken || session?.access_token;
    if(typeof access!=='string'||!access.trim()||/[\r\n]/.test(access))throw failure('session','token-unavailable');
    const account=[session?.account?.id,session?.accountId,session?.account_id,cookie('_account')].find(v=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,200}$/.test(v));
    const device=token(cookie('oai-did'));
    trace({accountHeader:!!account,deviceHeader:!!device,projectHeader:!!project});
    const headers={Authorization:'Bearer '+access,...(account?{'ChatGPT-Account-Id':account}:{}),...(device?{'OAI-Device-Id':device}:{}),...(project?{'ChatGPT-Project-Id':project}:{}),'OAI-Language':root.navigator?.language||'en-US'};
    if (cloudId(chatId)) {
      const taskId=chatId.slice('codex-task:'.length), base='/backend-api/wham/tasks/'+taskId;
      for (const suffix of ['/turns','']) {
        trace({route:suffix?'codex-task-turns':'codex-task-details',stage:'history',status:null});
        try {
          const payload=await get(base+suffix,'history',{...headers,'X-OpenAI-Target-Path':base+suffix,'X-OpenAI-Target-Route':'/backend-api/wham/tasks/{task_id}'+suffix});
          const result=taskHistory(payload,taskId); trace({stage:'complete',code:null}); return result;
        } catch(e) {
          if(!suffix||!(e.status===404||e.status===405||e.code==='task-turns-missing'))throw e;
        }
      }
    }
    // The documented-in-the-wild singular route is the primary reader.
    // Alternate route only for an unsupported route or missing mapping;
    // do not retry authentication, rate limits, or identity conflicts.
    for (const route of ['conversation','conversations']) {
      const path='/backend-api/'+route+'/'+chatId;
      trace({route,stage:'history',status:null});
      try {
        const payload=await get(path,'history',{...headers,'X-OpenAI-Target-Path':path,'X-OpenAI-Target-Route':'/backend-api/'+route+'/{conversation_id}'});
        trace({mapping:object(payload?.mapping),explicitId:payload?.conversation_id!=null||payload?.id!=null});
        const result=history(payload,chatId);
        trace({stage:'complete',code:null}); return result;
      } catch(e) {
        if(route==='conversations'||!(e.status===404||e.status===405||e.code==='mapping-missing'))throw e;
      }
    }
  }
  // No background polling: only visible current conversations, when new
  // assistant IDs arrive or an explicit refresh is requested. Retries are
  // bounded and rate limited. Route changes invalidate in-flight results.
  function controller({read=load, visible=()=>!document.hidden, current=()=>root.CGW.sessionInfo(location.href)?.id, repaint=()=>{}, now=Date.now, setTimer=setTimeout, clearTimer=clearTimeout, interval=8000}={}) {
    let chat=null, generation=0, records=new Map(), seen=new Set(), pending=new Set(), tries=0, timer=null, busy=false, last=-Infinity, retryAt=0, blocked=false, manual=false, diagnostic={stage:'idle'}, cloudCount=-1, countOn=false, countSeen=new Set(), countMismatch='', countStale=false, countLoaded=false;
    function cancelTimer(){ if(timer!==null) clearTimer(timer); timer=null; }
    function reset(next){ generation++; cancelTimer(); chat=next; records=new Map(); seen=new Set(); pending=new Set(); tries=0; busy=false; last=-Infinity; retryAt=0; blocked=false; manual=false; diagnostic={stage:'idle'}; cloudCount=-1; countOn=false; countSeen=new Set(); countMismatch=''; countStale=false; countLoaded=false; }
    function schedule(){
      if(!readable(chat)||busy||timer!==null||!visible()||blocked||current()!==chat||(!pending.size&&!manual)) return;
      const wait=Math.max(600,last+(cloudId(chat)?Math.max(interval,15000):interval)-now(),retryAt-now());
      timer=setTimer(()=>{timer=null;void refresh();},wait);
    }
    async function refresh(){
      if(!readable(chat)||busy||!visible()||blocked||current()!==chat) return;
      const epoch=generation, target=chat, batch=new Set(pending); busy=true; last=now(); manual=false;
      try {
        diagnostic={stage:'requesting'};
        const result=await read(target, patch=>{if(epoch===generation&&current()===target) diagnostic={...diagnostic,...patch};});
        if(epoch!==generation||current()!==target) return;
        if(!(result instanceof Map)) throw new Error('Invalid metadata response.');
        records=result; countLoaded=true; countStale=false; diagnostic={...diagnostic,stage:'complete',code:null}; tries++;
        for(const key of batch) if(records.get(key)?.complete || tries>=3) pending.delete(key);
        if(tries>=3 && pending.size===0) tries=0;
      } catch(e) {
        if(epoch!==generation||current()!==target) return;
        diagnostic={...diagnostic,stage:e?.stage||'request',code:e?.code||'request-failed',status:Number.isInteger(e?.status)?e.status:diagnostic.status??null};
        if(e?.status===429) { retryAt=now()+Math.max(60000,e.wait||0); pending.clear(); blocked=true; }
        else { pending.clear(); blocked=true; }
      } finally {
        if(epoch===generation&&current()===target){ busy=false; repaint(); schedule(); }
      }
    }
    function sync(chatId, rows, enabled, includeTimes=false, cloudProbe=null, includeCount=false){
      const next=enabled&&readable(chatId)?chatId:null;
      if(next!==chat) reset(next);
      if(!next) return;
      if(cloudId(next) && (cloudCount<0 || Number.isInteger(cloudProbe)&&cloudProbe>cloudCount)) { manual=true; cloudCount=Math.max(0,cloudProbe||0); }
      for(const row of rows) if(row.role==='assistant'||includeTimes) for(const key of rowIds(row)) if(!seen.has(key)){
        seen.add(key);
        if(!records.has(key)){ pending.add(key); tries=0; }
      }
      // The count is derived from the same history response. Fetch once even
      // in count-only mode (including a chat without mounted messages).
      const countEnabled=includeCount && uuid(next);
      if(countEnabled) {
        const summary=summaries.get(records);
        const novel=[]; const offBranch=[];
        for(const row of rows) {
          const groups=idGroups(row), keys=groups[0]||[];
          if(countOn && summary && row.role==='user' && !includeTimes && keys.some(k=>!countSeen.has(k)) && !groups.some(g=>g.some(k=>records.has(k)))) novel.push(...keys);
          keys.forEach(k=>countSeen.add(k));
          if(summary) {
            const matched=groups.find(g=>g.some(k=>records.get(k)?.role===row.role));
            if(matched && !matched.some(k=>summary.active.has(records.get(k)))) offBranch.push(...matched);
          }
        }
        if(!countOn && !countLoaded && !busy && !pending.size) manual=true;
        if(novel.length) { manual=true; countStale=true; }
        const signature=[...new Set(offBranch)].sort().join('|');
        if(signature && signature!==countMismatch) manual=true;
        countMismatch=signature;
      } else { countSeen.clear(); countMismatch=''; countStale=false; }
      countOn=countEnabled;
      schedule();
    }
    function countFor(target) {
      if(!countOn || target!==chat || current()!==chat || countMismatch || countStale || blocked) return null;
      const summary=summaries.get(records);
      if(!summary) return null;
      // Hide the previous total while a newly discovered message is being
      // reconciled with the backend. Historical remounts do not invalidate it.
      if([...pending].some(k=>!records.has(k))) return null;
      const {user,assistant,total,pairs,title}=summary; return {user,assistant,total,pairs,title};
    }
    function retry(){ if(!chat||!visible())return; blocked=false; manual=true; tries=0; schedule(); }
    function report(rows) {
      const assistant=rows.filter(r=>r.role==='assistant'), users=rows.filter(r=>r.role==='user'), uniqueRecords=[...new Set(records.values())].filter(r=>r.role!=='user');
      const attrCounts={};
      for(const name of ['data-message-id','data-chatgpt-search-message-ids','data-dil-source-message-id','data-dil-message-id','data-chatgpt-selection-message-id','data-message-model-slug']) attrCounts[name]=assistant.filter(r=>attrs(r,name).length).length;
      const matches=assistant.map(r=>recordForRow(records,r));
      return {version:'0.4.15',...diagnostic,blocked,busy,assistantRows:assistant.length,withIds:assistant.filter(r=>rowIds(r).length).length,records:uniqueRecords.length,recordsWithModel:uniqueRecords.filter(r=>r.resolved||r.model).length,recordsWithEffort:uniqueRecords.filter(r=>r.effort).length,matchedRows:matches.filter(Boolean).length,matchedWithModel:matches.filter(r=>r?.model||r?.resolved).length,matchedWithEffort:matches.filter(r=>r?.effort).length,userRows:users.length,assistantRowsWithTime:assistant.filter(r=>timestampForRow(records,r)!==null).length,userRowsWithTime:users.filter(r=>timestampForRow(records,r)!==null).length,attributeCounts:attrCounts};
    }
    function forRow(row){
      const result=label(recordForRow(records,row),pageMetadata(row));
      if(blocked) result.title+='\nHistory lookup failed: '+diagnostic.stage+' / '+diagnostic.code+(diagnostic.status?' (HTTP '+diagnostic.status+')':'')+'. See Workflow → More → Diagnostics.';
      else if(diagnostic.stage==='complete'&&!recordForRow(records,row)) result.title+='\nNo unambiguous message ID match in returned history.';
      return result;
    }
    return {sync,retry,reset,report,forRow,countFor,entriesFor:target=>countFor(target)?summaries.get(records).entries:null,exchangesFor:target=>countFor(target)?summaries.get(records).exchanges:null,recordsFor:target=>target===chat&&current()===chat?records:null,timeForRow:row=>{
      const ms=timestampForRow(records,row), rec=recordForRow(records,row);
      if(ms!==null)return formatTime(ms,rec?.source==='codex-turn'?'Codex task turn timestamp':rec?.source?.startsWith('image-')?'image tool message create_time':undefined);
      const times=[...new Set(['data-message-created-at','data-message-create-time','data-message-timestamp','data-created-at'].map(k=>taskTime(row.el.getAttribute(k))).filter(Number.isFinite))];
      return times.length===1?formatTime(times[0],'explicit message timestamp attribute'):null;
    }};
  }
  const api={metadata,history,taskHistory,historyRow,historyRecord,historyMarks,groupExchanges,exchangeEntries:records=>summaries.get(records)?.exchanges||null,exchangeCount:records=>summaries.get(records)?.pairs??null,messageEntries:records=>summaries.get(records)?.entries||null,messageCount:records=>{const s=summaries.get(records);return s?{user:s.user,assistant:s.assistant,total:s.total}:null;},fingerprint,taskTime,prettyModel,prettyEffort,label,rowIds,pageMetadata,recordFor,recordForRow,idGroups,creationTime,formatTime,timestampForRow,load,controller};
  if(typeof module==='object'&&module.exports)module.exports=api;
  root.CGWModelLabels=api;
})(globalThis);
