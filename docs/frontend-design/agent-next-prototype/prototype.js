'use strict';
/* Lee's Agent v1.0 — core runtime of the local interactive prototype.
   No network APIs are used anywhere. State persists only under STORE_KEY. */

const STORE_KEY = 'lee-agent-prototype-v1';
let state = null;
let EV = {};
let storageOK = false;
const rt = {
  run: null, openExec: {}, openSub: {}, focus: {}, evSel: null, lastFocus: null, dlgToken: 0,
  popover: null, popReturn: null, sideOverlay: false, navOpen: false, toastTimer: null, indexTimer: null,
  pkg: null, composerConvId: undefined, inspReturn: null,
  skillFilter: { q: '', cat: '全部', status: 'all' }, docFilter: { q: '', lib: 'all', status: 'all' }, kbQuery: '', kbResults: null
};
let dlgState = null;

/* ---------- utils ---------- */
const $ = function (s, r) { return (r || document).querySelector(s); };
const $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
function esc(v) {
  return String(v == null ? '' : v).replace(/[&<>"'`]/g, function (c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;', '`': '&#96;' }[c];
  });
}
function uid(p) { return p + '-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }
function icon(name, cls) { return '<svg class="ic ' + (cls || '') + '" aria-hidden="true" focusable="false"><use href="#i-' + name + '"/></svg>'; }
function clone(o) { return JSON.parse(JSON.stringify(o)); }
function fmtTime(ts) { const d = new Date(ts); return pad2(d.getHours()) + ':' + pad2(d.getMinutes()) + ':' + pad2(d.getSeconds()); }
function fmtDT(ts) {
  if (!ts) return '—';
  const d = new Date(ts), now = new Date();
  if (d.toDateString() === now.toDateString()) return fmtTime(ts);
  return (d.getMonth() + 1) + '/' + d.getDate() + ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes());
}
function fmtDate(ts) { const d = new Date(ts); return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) + ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes()); }
function relTime(ts) {
  const diff = Date.now() - ts;
  if (diff < 60000) return '刚刚';
  if (diff < 3600000) return Math.floor(diff / 60000) + ' 分钟前';
  const d = new Date(ts), now = new Date();
  if (d.toDateString() === now.toDateString()) return pad2(d.getHours()) + ':' + pad2(d.getMinutes());
  const y = new Date(); y.setDate(y.getDate() - 1);
  if (d.toDateString() === y.toDateString()) return '昨天';
  return (d.getMonth() + 1) + '/' + d.getDate();
}
function fmtDur(ms) { if (ms == null || isNaN(ms)) return '—'; return ms < 1000 ? Math.round(ms) + 'ms' : (ms / 1000).toFixed(1) + 's'; }
function fmtNum(n) { return Number(n || 0).toLocaleString('en-US'); }
function fmtK(n) { return n >= 1000 ? (n / 1000).toFixed(n >= 100000 ? 0 : 1) + 'K' : String(n); }
function fmtSize(b) { if (b == null) return '—'; if (b < 1024) return b + ' B'; if (b < 1048576) return (b / 1024).toFixed(1) + ' KB'; return (b / 1048576).toFixed(1) + ' MB'; }

/* ---------- getters ---------- */
function getConv(id) { return state.convs.find(function (c) { return c.id === id; }) || null; }
function activeConv() { return getConv(state.ui.activeConvId); }
function getSkill(id) { return state.skills.find(function (s) { return s.id === id; }) || null; }
function chatModel(id) { return state.chatModels.find(function (m) { return m.id === id; }) || null; }
function embedModel(id) { return state.embedModels.find(function (m) { return m.id === id; }) || null; }
function getChannel(id) { return state.channels.find(function (c) { return c.id === id; }) || null; }
function curModel() { return chatModel(state.prefs.modelId); }
function enabledSkills() { return state.skills.filter(function (s) { return s.enabled && s.published; }); }
function enabledLibs() { return state.kb.libraries.filter(function (l) { return l.enabled; }); }
function availableKnowledgeEvidence() {
  if (!state.prefs.kbOn) return [];
  const ids = [];
  [['E4', 'd1'], ['E6', 'd3']].forEach(function (pair) {
    const doc = state.kb.docs.find(function (d) { return d.id === pair[1]; });
    const lib = doc && state.kb.libraries.find(function (l) { return l.id === doc.libId; });
    if (doc && doc.status === 'ready' && lib && lib.enabled) ids.push(pair[0]);
  });
  if (state.kb.products.some(function (p) { return p.sku === 'BTL-500-BLK'; })) ids.push('E5');
  return ids;
}

/* ---------- storage ---------- */
function storageAvailable() {
  try { const k = STORE_KEY + '-probe'; window.localStorage.setItem(k, '1'); window.localStorage.removeItem(k); return true; } catch (e) { return false; }
}
function normalize(s) {
  s.convs.forEach(function (c) {
    c.pendingAttach = c.pendingAttach || [];
    c.messages.forEach(function (m) {
      if (m.role !== 'assistant') return;
      m.versions.forEach(function (v) {
        if (v.status === 'running') {
          v.status = 'cancelled'; v.cancelReason = '页面刷新中断了本地模拟'; v.endedAt = v.endedAt || Date.now();
          delete v.pendingSub;
          v.steps.forEach(function (st) { if (st.status === 'running') st.status = 'cancelled'; else if (st.status === 'pending') st.status = 'skipped'; });
        }
      });
    });
  });
  s.skillRuns.forEach(function (r) { if (r.status === 'running') r.status = 'cancelled'; });
  const e = s.kb.embedding;
  if (e.state === 'indexing') {
    e.state = 'needs-rebuild'; e.lastError = '页面刷新中断了模拟索引，请重新点击重建';
    s.kb.docs.forEach(function (d) { if (d.status === 'indexing') d.status = 'stale'; });
  }
  return s;
}
function load() {
  storageOK = storageAvailable();
  if (storageOK) {
    try {
      const raw = window.localStorage.getItem(STORE_KEY);
      if (raw) { const s = JSON.parse(raw); if (s && s.schema === SCHEMA && s.convs && s.skills) return normalize(s); }
    } catch (e) { /* fall through to seed */ }
  }
  return normalize(seedState());
}
let saveTimer = null;
function save() {
  if (!storageOK) return;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveNow, 120);
}
function saveNow() {
  if (!storageOK) return;
  try { window.localStorage.setItem(STORE_KEY, JSON.stringify(state)); }
  catch (e) { storageOK = false; renderStorageNote(); }
}
function renderStorageNote() {
  const el = $('#storageNote');
  if (storageOK) { el.textContent = '本地保存：仅本浏览器（' + STORE_KEY + '）'; el.classList.remove('warn'); }
  else { el.textContent = '存储不可用：仅内存，刷新后丢失'; el.classList.add('warn'); }
}

/* ---------- toast / dialog / inspector ---------- */
function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.classList.add('show');
  clearTimeout(rt.toastTimer); rt.toastTimer = setTimeout(function () { t.classList.remove('show'); }, 2600);
}
function openDialog(o) {
  const dlg = $('#dlg');
  if (!dlg.open) rt.lastFocus = document.activeElement;
  rt.dlgToken++;
  dlgState = { o: o, token: rt.dlgToken };
  dlg.className = 'dlg' + (o.wide ? ' wide' : '');
  const acts = o.actions || [{ label: '关闭', value: 'close', kind: 'primary' }];
  dlg.innerHTML = '<form class="dlg-form" novalidate><div class="dlg-h"><h2 id="dlgTitle">' + esc(o.title) + '</h2>' +
    '<button type="button" class="icon-btn" data-dlg="close" aria-label="关闭对话框">' + icon('x') + '</button></div>' +
    '<div class="dlg-b">' + (o.body || '') + '</div><div class="dlg-f">' +
    acts.map(function (a) { return '<button type="' + (a.submit ? 'submit' : 'button') + '" class="btn ' + (a.kind || '') + '" data-dlg-val="' + esc(a.value) + '">' + esc(a.label) + '</button>'; }).join('') +
    '</div></form>';
  if (!dlg.open) { try { dlg.showModal(); } catch (e) { dlg.setAttribute('open', ''); } }
  const f = dlg.querySelector('[data-autofocus]') || dlg.querySelector('.dlg-b input:not([type=checkbox]):not([type=radio]), .dlg-b textarea, .dlg-b select') ||
    dlg.querySelector('.dlg-f .btn.primary') || dlg.querySelector('.dlg-f .btn');
  if (f) setTimeout(function () { f.focus(); if (f.select && f.dataset.select) f.select(); }, 0);
  if (o.onOpen) o.onOpen(dlg);
}
function closeDialog() {
  const dlg = $('#dlg');
  if (dlg.open) { try { dlg.close(); } catch (e) { dlg.removeAttribute('open'); } }
  dlg.innerHTML = ''; dlgState = null;
  const r = rt.lastFocus; rt.lastFocus = null;
  if (r && document.contains(r) && r.offsetParent !== null) r.focus();
}
function handleDlg(val) {
  if (!dlgState) return;
  const o = dlgState.o, token = dlgState.token;
  if (val === 'close') { closeDialog(); return; }
  const form = $('#dlg form');
  let r;
  if (o.onAction) r = o.onAction(val, form);
  if (r === false) return;
  if (dlgState && dlgState.token === token) closeDialog();
}
function setErr(form, name, msg) {
  const el = form.querySelector('[data-err="' + name + '"]');
  if (el) el.textContent = msg || '';
  const inp = form.querySelector('[name="' + name + '"]');
  if (inp) { if (msg) { inp.setAttribute('aria-invalid', 'true'); inp.focus(); } else inp.removeAttribute('aria-invalid'); }
}
function confirmDialog(title, bodyHtml, okLabel, onOk, danger) {
  openDialog({ title: title, body: bodyHtml, actions: [{ label: '取消', value: 'close' }, { label: okLabel, value: 'ok', kind: danger ? 'danger' : 'primary' }],
    onAction: function (v) { if (v === 'ok') onOk(); } });
}
function openInspector(title, body, foot) {
  const el = $('#inspector');
  if (el.hidden) rt.inspReturn = document.activeElement;
  el.innerHTML = '<div class="insp-h"><h2 id="inspTitle">' + esc(title) + '</h2><button type="button" class="icon-btn" data-action="close-insp" aria-label="关闭详情">' + icon('x') + '</button></div>' +
    '<div class="insp-b">' + body + '</div>' + (foot ? '<div class="insp-f">' + foot + '</div>' : '');
  el.hidden = false;
  el.querySelector('.icon-btn').focus();
}
function closeInspector() {
  const el = $('#inspector');
  if (el.hidden) return;
  el.hidden = true; el.innerHTML = '';
  const r = rt.inspReturn; rt.inspReturn = null;
  if (r && document.contains(r) && r.offsetParent !== null) r.focus();
}
function keepFocus(fn) {
  const a = document.activeElement; let sel = null;
  if (a && a !== document.body && !a.closest('#dlg')) {
    if (a.id) sel = '#' + CSS.escape(a.id);
    else if (a.dataset && a.dataset.action) {
      sel = '[data-action="' + a.dataset.action + '"]' + (a.dataset.id ? '[data-id="' + CSS.escape(a.dataset.id) + '"]' : '') + (a.dataset.tab ? '[data-tab="' + CSS.escape(a.dataset.tab) + '"]' : '') + (a.dataset.view ? '[data-view="' + CSS.escape(a.dataset.view) + '"]' : '');
    }
  }
  fn();
  if (sel) {
    const n = $$(sel).find(function (x) { return x.offsetParent !== null; });
    if (n && n !== document.activeElement) n.focus();
  }
}
function copyText(text) {
  const fallback = function () {
    openDialog({ title: '手动复制', body: '<p>浏览器未允许直接写入剪贴板。内容已选中，请按 Ctrl+C（macOS：⌘C）复制。</p><textarea class="textarea mono" rows="9" readonly id="copyArea" data-autofocus>' + esc(text) + '</textarea>',
      onOpen: function () { setTimeout(function () { const t = $('#copyArea'); if (t) { t.focus(); t.select(); } }, 10); } });
  };
  try {
    if (navigator.clipboard && window.isSecureContext) {
      navigator.clipboard.writeText(text).then(function () { toast('已复制到剪贴板'); }, fallback);
    } else fallback();
  } catch (e) { fallback(); }
}

/* ---------- layout / shell ---------- */
function isNarrowSide() { return window.matchMedia('(max-width:1179px)').matches; }
function isNarrowNav() { return window.matchMedia('(max-width:899px)').matches; }
function sideVisible() { return isNarrowSide() ? rt.sideOverlay : state.ui.sideOpen; }
function renderShell() {
  const app = $('#app'), isChat = state.ui.view === 'chat';
  app.classList.toggle('nav-mini', !!state.ui.navCollapsed);
  app.classList.toggle('side-off', !state.ui.sideOpen);
  app.classList.toggle('side-overlay', !!rt.sideOverlay);
  app.classList.toggle('nav-open', !!rt.navOpen);
  app.classList.toggle('asset-view', !isChat);
  const nb = $('#navCollapseBtn');
  nb.setAttribute('aria-label', state.ui.navCollapsed ? '展开导航' : '收起导航为图标栏'); nb.title = nb.getAttribute('aria-label');
  nb.setAttribute('aria-expanded', String(!state.ui.navCollapsed));
  $('#wsToggle').setAttribute('aria-expanded', String(!state.ui.wsCollapsed));
  $('#wsList').hidden = !!state.ui.wsCollapsed;
  $$('.nav-item[data-view]').forEach(function (b) {
    const v = b.dataset.view;
    const act = v === state.ui.view || (v === 'skills' && state.ui.view === 'skill-pkg');
    b.classList.toggle('active', act);
    if (act) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
  });
  $('#scrim').hidden = !(rt.navOpen || (rt.sideOverlay && isChat && isNarrowSide()));
  $('#nav').toggleAttribute('inert', isNarrowNav() && !rt.navOpen);
  $('#sideToggleBtn').setAttribute('aria-pressed', String(sideVisible()));
  $('#sideToggleBtn').setAttribute('aria-label', sideVisible() ? '收起右侧面板' : '展开右侧面板');
  renderCounts(); renderRecent();
}
function renderCounts() {
  $('#cntChat').textContent = state.convs.length;
  $('#cntSkills').textContent = enabledSkills().length + '/' + state.skills.length;
  $('#cntKb').textContent = enabledLibs().length + '/' + state.kb.libraries.length;
  $('#cntRoles').textContent = state.roles.length;
  $('#cntMcp').textContent = state.mcp.filter(function (m) { return m.configured; }).length + '/' + state.mcp.length;
  $('#cntModels').textContent = state.chatModels.length;
  $('#cntChat').title = '会话总数'; $('#cntSkills').title = '已启用 / 总数'; $('#cntKb').title = '已启用知识库 / 总数';
  $('#cntRoles').title = '角色数'; $('#cntMcp').title = '已纳入配置 / 总数（均未连接）'; $('#cntModels').title = '对话模型数';
}
function renderRecent() {
  const list = state.convs.slice().sort(function (a, b) { return b.updatedAt - a.updatedAt; });
  $('#recentList').innerHTML = list.length ? list.map(function (c) {
    const running = rt.run && rt.run.convId === c.id;
    const act = c.id === state.ui.activeConvId && state.ui.view === 'chat';
    return '<button type="button" class="recent-item' + (act ? ' active' : '') + '" data-action="open-conv" data-id="' + esc(c.id) + '"' + (act ? ' aria-current="true"' : '') + '>' +
      '<b>' + esc(c.title) + '</b><span>' + (running ? '<i class="run-dot" aria-hidden="true"></i>运行中 · ' : '') + esc(relTime(c.updatedAt)) + (c.demo ? ' · 演示' : '') + '</span></button>';
  }).join('') : '<p class="fine" style="padding:4px 9px">暂无会话</p>';
}
function showViewDom(v) { $$('.view').forEach(function (s) { s.hidden = s.dataset.viewPanel !== v; }); }
function renderView(v) {
  if (v === 'chat') renderChat();
  else if (v === 'skills') renderSkills();
  else if (v === 'skill-pkg') renderPkg();
  else if (v === 'kb') renderKb();
  else if (v === 'roles') renderRoles();
  else if (v === 'mcp') renderMcp();
  else if (v === 'models') renderModels();
}
function guardLeave(proceed) {
  if (!(rt.pkg && rt.pkg.dirty)) { proceed(); return; }
  openDialog({ title: '有未保存的修改',
    body: '<p>文件 <code>' + esc(rt.pkg.path) + '</code> 有未保存的修改。继续前要如何处理？</p><p class="fine">「保存草稿」只写入本原型的草稿，不会发布新版本。</p>',
    actions: [{ label: '取消', value: 'close' }, { label: '放弃修改', value: 'discard', kind: 'danger' }, { label: '保存草稿并继续', value: 'save', kind: 'primary' }],
    onAction: function (val) {
      if (val === 'save') pkgSaveBuffer(true); else { rt.pkg.dirty = false; rt.pkg.text = rt.pkg.saved; }
      proceed();
    } });
}
function setView(v, after) {
  guardLeave(function () {
    state.ui.view = v; rt.navOpen = false;
    closePopover(); closeInspector();
    if (v !== 'skill-pkg') rt.pkg = null;
    showViewDom(v); renderShell(); renderView(v); save();
    const main = $('#view-' + v); const h = main && main.querySelector('h1');
    if (after) after(); else if (h && isNarrowNav()) { h.setAttribute('tabindex', '-1'); h.focus(); }
  });
}
function toggleSide(force) {
  if (isNarrowSide()) rt.sideOverlay = force != null ? force : !rt.sideOverlay;
  else { state.ui.sideOpen = force != null ? force : !state.ui.sideOpen; save(); }
  renderShell(); if (sideVisible()) renderSide();
}
function assetTopbar(title, sub, actions) {
  return '<header class="topbar"><button type="button" class="icon-btn only-narrow" data-action="open-nav" aria-label="打开导航">' + icon('menu') + '</button>' +
    '<div class="tb-title"><h1>' + title + '</h1><span class="tb-sub">' + (sub || '') + '</span></div><div class="tb-actions">' + (actions || '') + '</div></header>';
}
function sw(action, id, checked, label, disabled, extraAttr) {
  return '<span class="switch"><input type="checkbox" role="switch" data-action="' + action + '"' + (id ? ' data-id="' + esc(id) + '"' : '') + ' aria-label="' + esc(label) + '"' +
    (checked ? ' checked' : '') + (disabled ? ' disabled' : '') + (extraAttr || '') + '><span class="tr"></span></span>';
}

/* ---------- conversation management ---------- */
function createConv() {
  const reuse = state.convs.find(function (c) { return !c.demo && !c.messages.length; });
  const dm = chatModel(state.defaultChatId);
  if (dm) { state.prefs.modelId = dm.id; state.prefs.channelId = dm.channelId; }
  if (reuse) { reuse.updatedAt = Date.now(); state.ui.activeConvId = reuse.id; return reuse; }
  const c = { id: uid('c'), title: '新对话', demo: false, createdAt: Date.now(), updatedAt: Date.now(), draft: '', pendingAttach: [], messages: [] };
  state.convs.unshift(c); state.ui.activeConvId = c.id; return c;
}
function newConversation() {
  guardLeave(function () {
    createConv(); rt.composerConvId = undefined;
    setView('chat', function () { $('#composerInput').focus(); });
  });
}

/* ---------- chat rendering ---------- */
const STARTERS = [
  { t: '分析昨天的销量，和前天比有什么变化？', sk: 'sk-sales' },
  { t: '昨天广告花费和 ACOS 有没有异常？', sk: 'sk-ads' },
  { t: '哪些 SKU 需要补货？', sk: 'sk-inv' },
  { t: '帮我改写 BTL-500 的 Listing 五点', sk: 'sk-listing' }
];
const STEP_CN = { pending: '等待', running: '进行中', done: '完成', error: '失败', timeout: '超时', cancelled: '已取消', skipped: '已跳过' };
const VER_CN = { running: '执行中', done: '已完成', error: '失败', timeout: '超时', cancelled: '已停止' };

function renderChat() {
  const conv = activeConv();
  $('#chatTitle').textContent = conv ? conv.title : '对话';
  $('#chatSub').innerHTML = conv ? ((conv.demo ? '<span class="tag demo">演示会话</span> ' : '') + esc(conv.messages.length ? conv.messages.filter(function (m) { return m.role === 'user'; }).length + ' 个问题 · 更新于 ' + relTime(conv.updatedAt) : '新对话 · 尚无运行记录')) : '';
  renderThread(); renderComposer(); renderSide();
}
function emptyConvHtml() {
  const en = enabledSkills(), model = curModel();
  return '<div class="empty-conv"><div><h2>新对话</h2><p>直接描述任务。已启用的 Skills 会按问题自动匹配，无需每次手动选择；知识库与 Skills 开关都是持久设置。</p></div>' +
    '<div class="ready-strip"><span class="tag">' + icon('model', 'sm') + esc(model ? model.name : '未选择模型') + '</span>' +
    '<span class="tag ' + (state.prefs.skillsOn ? 'accent' : '') + '">' + icon('skill', 'sm') + (state.prefs.skillsOn ? 'Skills ' + en.length + ' 个已启用' : 'Skills 总开关已关闭') + '</span>' +
    '<span class="tag ' + (state.prefs.kbOn ? 'accent' : '') + '">' + icon('kb', 'sm') + (state.prefs.kbOn ? '知识库 ' + enabledLibs().length + ' 个已启用' : '知识库已关闭') + '</span>' +
    '<span class="tag demo">本地模拟</span></div>' +
    '<div class="starters">' + STARTERS.map(function (s) {
      const sk = getSkill(s.sk);
      let hint = '无匹配 Skill';
      if (sk) hint = !state.prefs.skillsOn ? 'Skills 总开关关闭 → 通用回复' : sk.enabled ? '将自动匹配「' + sk.name + '」' : '匹配的「' + sk.name + '」已停用 → 无可用匹配';
      return '<button type="button" class="starter" data-action="starter" data-text="' + esc(s.t) + '"><b>' + esc(s.t) + '</b><span>' + esc(hint) + '</span></button>';
    }).join('') + '</div><p class="fine">新会话尚无运行记录与证据，右侧面板不会展示任何证据。点击示例只会填入输入框，不会自动发送。</p></div>';
}
function renderThread() {
  const conv = activeConv(), th = $('#thread');
  if (!conv || !conv.messages.length) { th.innerHTML = emptyConvHtml(); return; }
  const sc = $('#threadScroll'); const near = sc.scrollHeight - sc.scrollTop - sc.clientHeight < 120;
  let html = '';
  if (conv.demo) html += '<div class="demo-note" role="note">' + icon('info') + '<span>演示会话：内容由本地示例数据生成，用于展示执行记录、核心指标表、计算口径、引用与反馈的交互，不代表真实经营结果。</span></div>';
  html += conv.messages.map(function (m) { return m.role === 'user' ? userHtml(m) : aiHtml(m, conv); }).join('');
  th.innerHTML = html;
  if (near) sc.scrollTop = sc.scrollHeight;
}
function replaceMsg(conv, m) {
  if (state.ui.view !== 'chat' || state.ui.activeConvId !== conv.id) return;
  const el = document.getElementById('m-' + m.id);
  const sc = $('#threadScroll'); const near = sc.scrollHeight - sc.scrollTop - sc.clientHeight < 120;
  if (el) el.outerHTML = aiHtml(m, conv); else renderThread();
  if (near) sc.scrollTop = sc.scrollHeight;
}
function userHtml(m) {
  const atts = (m.attachments || []).length ? '<div class="attach-chips">' + m.attachments.map(function (a) {
    return '<span class="chip" title="仅记录文件名，未上传、未读取">' + icon('file', 'sm') + '<span class="nm">' + esc(a.name) + '</span></span>';
  }).join('') + '</div>' : '';
  const busy = !!rt.run;
  return '<article class="msg user" id="m-' + m.id + '" aria-label="你的消息">' +
    '<div class="msg-meta"><b>你</b><time datetime="' + new Date(m.createdAt).toISOString() + '">' + fmtDT(m.createdAt) + '</time></div>' +
    '<div class="bubble">' + esc(m.text) + '</div>' + atts +
    '<div class="msg-actions"><button type="button" class="act" data-action="copy-msg" data-id="' + m.id + '">' + icon('copy', 'sm') + '复制</button>' +
    '<button type="button" class="act" data-action="rerun" data-id="' + m.id + '"' + (busy ? ' disabled title="已有本地模拟在运行"' : ' title="按这条问题生成一个新回复版本，保留旧版本"') + '>' + icon('refresh', 'sm') + '按此问题重新运行</button></div></article>';
}
function restSections(c) {
  const r = [];
  if (c.table) r.push('table'); if (c.code) r.push('code'); if (c.bullets && c.bullets.length) r.push('bullets'); if (c.note) r.push('note');
  return r;
}
function tableHtml(t) {
  return '<div class="tbl-wrap" role="region" tabindex="0" aria-label="' + esc(t.caption) + '"><div class="tbl-cap"><b>' + esc(t.caption) + '</b><span class="tag demo">' + esc(t.note) + '</span></div>' +
    '<table class="tbl"><thead><tr>' + t.cols.map(function (c) { return '<th scope="col" class="' + (c[1] || '') + '">' + esc(c[0]) + '</th>'; }).join('') + '</tr></thead><tbody>' +
    t.rows.map(function (r) {
      const cells = Array.isArray(r) ? r : r.cells;
      return '<tr' + (r.total ? ' class="total"' : '') + '>' + cells.map(function (cl) {
        return '<td class="' + esc(cl.cls) + '">' + (cl.tag ? '<span class="tag ' + esc(cl.tag) + '">' + esc(cl.v) + '</span>' : esc(cl.v)) + '</td>';
      }).join('') + '</tr>';
    }).join('') + '</tbody></table></div>';
}
function citeBtn(id, mid) {
  const e = EV[id]; if (!e) return '';
  return '<button type="button" class="cite" data-action="cite" data-ev="' + id + '"' + (mid ? ' data-mid="' + esc(mid) + '"' : '') + ' aria-label="查看证据 ' + esc(id + ' ' + e.title) + '"><i>' + id + '</i>' + esc(e.title) + '</button>';
}
function answerHtml(v, m) {
  const c = v.content, done = v.status === 'done';
  const introTxt = done ? c.intro : c.intro.slice(0, v.introLen);
  const rest = restSections(c);
  const streaming = v.status === 'running' && v.steps.every(function (s) { return s.status === 'done'; });
  let out = '';
  if (introTxt) out += '<p>' + esc(introTxt) + (streaming && v.introLen < c.intro.length ? '<span class="caret" aria-hidden="true"></span>' : '') + '</p>';
  rest.forEach(function (s, j) {
    if (!done && j >= v.revealed) return;
    if (s === 'table') out += tableHtml(c.table);
    else if (s === 'code') out += '<div class="code-block"><div class="code-head"><span>' + esc(c.codeTitle) + '</span><span class="sp"></span><button type="button" class="act" data-action="copy-code" data-id="' + m.id + '">' + icon('copy', 'sm') + '复制</button></div><pre tabindex="0"><code>' + esc(c.code) + '</code></pre></div>';
    else if (s === 'bullets') out += '<ul>' + c.bullets.map(function (b) { return '<li>' + esc(b) + '</li>'; }).join('') + '</ul>';
    else if (s === 'note') out += '<p class="fine">' + esc(c.note) + '</p>';
  });
  if (streaming && v.introLen >= c.intro.length && v.revealed < rest.length) out += '<span class="caret" aria-hidden="true"></span>';
  return out ? '<div class="answer">' + out + '</div>' : '';
}
function matchLineHtml(v) {
  const mi = v.matchInfo || (v.skill ? { type: 'auto' } : { type: 'none' });
  if (v.skill) {
    return '<div class="match-line">' + icon('skill', 'sm') + '<span>自动使用 Skill「' + esc(v.skill.name) + '」<span class="mono">v' + esc(v.skill.version) + '</span></span>' +
      '<span class="muted">· 已启用，按问题匹配</span>' + (mi.type === 'noroute' ? '<span class="tag warn">原型无该 Skill 的演示数据路由</span>' : '') +
      (mi.shadow ? '<span class="muted">· 更相关的「' + esc(mi.shadow) + '」已停用，未参与匹配</span>' : '') + '</div>';
  }
  const txt = { disabled: '未调用 Skill：匹配到的「' + esc(mi.name || '') + '」已停用，不参与匹配与调用', 'skills-off': '未调用 Skill：Skills 总开关已关闭', none: '未匹配到已启用的 Skill' }[mi.type] || '未使用 Skill';
  return '<div class="match-line none">' + icon('skill', 'sm') + '<span>' + txt + '</span></div>';
}
function subHtml(st) {
  const model = chatModel(st.modelId);
  const open = rt.openSub[st.id];
  return '<details class="subtask" data-sub="' + esc(st.id) + '"' + (open ? ' open' : '') + '><summary>' + icon('branch', 'sm') + '<b>' + esc(st.role) + '</b><span class="muted">' + esc(st.task) + '</span>' +
    '<span class="tag ' + (st.status === 'completed' ? 'ok' : 'accent') + '" style="margin-left:auto">' + (st.status === 'completed' ? '已完成' : '进行中') + '</span></summary>' +
    '<div class="kv-list"><div class="kv"><span>角色</span><b>' + esc(st.role) + '</b></div>' +
    '<div class="kv"><span>模型</span><b>' + esc(model ? model.name : (st.modelId || '—')) + '（演示，未运行独立模型）</b></div>' +
    '<div class="kv"><span>耗时</span><b class="mono">' + fmtDur(st.durationMs) + '</b></div>' +
    '<div class="kv"><span>结果</span><span>' + esc(st.result) + '</span></div>' +
    '<div class="kv"><span>证据</span><span>' + (st.evidence || []).map(function (id) { return citeBtn(id); }).join(' ') + '</span></div></div></details>';
}
function execHtml(v) {
  const steps = v.steps, doneN = steps.filter(function (s) { return s.status === 'done'; }).length;
  const open = rt.openExec[v.vid] != null ? rt.openExec[v.vid] : (v.status === 'running' || v.status === 'error' || v.status === 'timeout');
  const results = steps.filter(function (s) { return s.status === 'done' && s.result; });
  return '<details class="exec" data-exec="' + v.vid + '"' + (open ? ' open' : '') + '><summary>' + icon('tool', 'sm') + '<b>执行记录</b><span>' + doneN + '/' + steps.length + ' 步 · ' + VER_CN[v.status] + '</span>' +
    ((v.subtasks || []).length ? '<span class="tag">子任务 ' + v.subtasks.length + '</span>' : '') + icon('chev', 'sm chev') + '</summary>' +
    '<div class="exec-body"><ol class="steps">' + steps.map(function (s) {
      const ic = { done: 'check', error: 'x', timeout: 'clock', cancelled: 'stop' }[s.status];
      const extra = (s.status === 'error' || s.status === 'timeout') && s.errorText ? ' → ' + s.errorText : '';
      return '<li class="step"><span class="st ' + s.status + '" aria-hidden="true">' + (ic ? icon(ic) : '') + '</span><span><span class="nm">' + esc(s.name) + '</span><span class="ds">' + esc(s.label + extra) + '</span></span>' +
        '<span class="dur">' + STEP_CN[s.status] + (s.durMs != null ? ' · ' + fmtDur(s.durMs) : '') + '</span></li>';
    }).join('') + '</ol>' +
    (results.length ? '<div class="exec-sum"><h4>执行摘要</h4><ul>' + results.map(function (s) { return '<li>' + esc(s.result) + '</li>'; }).join('') + '</ul></div>' : '') +
    ((v.subtasks || []).length ? '<div><h4 class="sub-h">子任务（演示记录）</h4>' + v.subtasks.map(subHtml).join('') + '</div>' : '') +
    '<p class="fine">只展示可公开的执行步骤与结果摘要，不展示模型内部推理。工具与数据源均为本地 fixture，耗时为浏览器内模拟。</p></div></details>';
}
function aiHtml(m, conv) {
  const v = m.versions[m.cur], n = m.versions.length;
  const model = chatModel(v.modelId);
  const isLive = rt.run && rt.run.vid === v.vid;
  const statusTag = { running: '<span class="tag accent">运行中</span>', error: '<span class="tag bad">失败</span>', timeout: '<span class="tag bad">超时</span>', cancelled: '<span class="tag warn">已停止</span>' }[v.status] || '';
  const dur = v.status === 'running' ? '已运行 <span class="mono">' + (isLive ? fmtDur(performance.now() - rt.run.t0) : '—') + '</span>' :
    '耗时 <span class="mono">' + fmtDur(v.durationMs) + '</span>' + (v.demoRecord ? '（演示记录）' : '（本地模拟实测）');
  const ver = n > 1 ? '<span class="ver-sw" role="group" aria-label="回复版本"><button type="button" data-action="ver-prev" data-id="' + m.id + '" aria-label="上一版本"' + (m.cur === 0 ? ' disabled' : '') + '>' + icon('left', 'sm') + '</button><span>版本 ' + (m.cur + 1) + '/' + n + '</span><button type="button" data-action="ver-next" data-id="' + m.id + '" aria-label="下一版本"' + (m.cur === n - 1 ? ' disabled' : '') + '>' + icon('right', 'sm') + '</button></span>' : '';
  let box = '';
  if (v.status === 'error' || v.status === 'timeout') box = '<div class="err-box" role="alert">' + icon('alert') + '<div><b>' + (v.status === 'timeout' ? '工具超时' : '工具调用失败') + '（演示场景）</b><br>' + esc(v.errorText || '') + ' 可在顶部把演示场景切回「成功」，再点击「重新生成」。</div></div>';
  if (v.status === 'cancelled') box = '<div class="cancel-box">' + icon('stop') + '<div>已停止：' + esc(v.cancelReason || '用户点击了停止') + '。停止前的部分输出已保留，未生成最终回复。</div></div>';
  const cites = v.status === 'done' && v.content.citations.length ? '<div class="cites"><span class="lb">引用</span>' + v.content.citations.map(function (id) { return citeBtn(id, m.id); }).join('') + '</div>' : '';
  const fk = m.id + ':' + v.vid, fb = state.feedback[fk] || {};
  const busy = !!rt.run, running = v.status === 'running';
  return '<article class="msg ai" id="m-' + m.id + '" aria-label="Agent 回复"><div class="ai-av" aria-hidden="true">' + icon('logo') + '</div><div class="ai-body">' +
    '<div class="msg-meta"><b>Lee\'s Agent</b><span class="tag">' + esc(model ? model.name : (v.modelId || '—')) + (v.level ? ' · 思考 ' + LEVEL_LABEL[v.level] : '') + '</span>' +
    '<time datetime="' + new Date(v.startedAt).toISOString() + '">' + fmtDT(v.startedAt) + '</time><span>' + dur + '</span>' + statusTag + ver + '</div>' +
    matchLineHtml(v) + execHtml(v) + answerHtml(v, m) + box + cites +
    '<div class="msg-actions">' +
    '<button type="button" class="act" data-action="copy-msg" data-id="' + m.id + '"' + (running ? ' disabled title="运行中，完成或停止后可复制"' : '') + '>' + icon('copy', 'sm') + '复制</button>' +
    '<button type="button" class="act" data-action="regen" data-id="' + m.id + '"' + (busy ? ' disabled title="已有本地模拟在运行"' : ' title="生成新版本，保留旧版本"') + '>' + icon('refresh', 'sm') + '重新生成</button>' +
    '<button type="button" class="act" data-action="fb-up" data-id="' + m.id + '" aria-pressed="' + (fb.choice === 'up') + '"' + (running ? ' disabled' : '') + '>' + icon('up', 'sm') + '有用</button>' +
    '<button type="button" class="act" data-action="fb-down" data-id="' + m.id + '" aria-pressed="' + (fb.choice === 'down') + '"' + (running ? ' disabled' : '') + '>' + icon('down', 'sm') + '无用</button>' +
    '<button type="button" class="act" data-action="fb-note" data-id="' + m.id + '"' + (running ? ' disabled' : '') + '>' + icon('edit', 'sm') + (fb.note ? '编辑反馈' : '反馈备注') + '</button>' +
    '<button type="button" class="act" data-action="focus-run" data-id="' + m.id + '">' + icon('panel', 'sm') + '查看状态</button></div>' +
    (fb.note ? '<div class="fb-note"><b>反馈备注</b>（仅本地保存，关联 ' + esc(fb.skillRef || '无 Skill') + '；不写入已发布 Skill）：' + esc(fb.note) + '</div>' : '') +
    '</div></article>';
}

/* ---------- composer ---------- */
function autoGrow() { const el = $('#composerInput'); el.style.height = 'auto'; el.style.height = Math.min(el.scrollHeight, 200) + 'px'; }
function ringSvg(pct, r, w) {
  const size = 2 * r + w, c = 2 * Math.PI * r, off = c * (1 - Math.min(100, Math.max(0, pct)) / 100);
  return '<svg viewBox="0 0 ' + size + ' ' + size + '" aria-hidden="true" focusable="false"><circle cx="' + size / 2 + '" cy="' + size / 2 + '" r="' + r + '" fill="none" stroke="#e6e8ee" stroke-width="' + w + '"/>' +
    '<circle cx="' + size / 2 + '" cy="' + size / 2 + '" r="' + r + '" fill="none" stroke="' + (pct > 80 ? '#c03a2b' : '#4f5bd5') + '" stroke-width="' + w + '" stroke-linecap="round" stroke-dasharray="' + c.toFixed(2) + '" stroke-dashoffset="' + off.toFixed(2) + '"/></svg>';
}
function ctxEstimate(conv) {
  const model = curModel();
  const sys = 1200 + (state.prefs.skillsOn ? enabledSkills().length * 160 : 0) + (state.prefs.kbOn ? 220 : 0);
  let dialog = 0, tools = 0, kb = 0;
  (conv ? conv.messages : []).forEach(function (m) {
    if (m.role === 'user') { dialog += Math.ceil(m.text.length * 1.6) + 20; return; }
    const v = m.versions[m.cur];
    const outLen = (v.status === 'done' ? v.content.intro.length : v.introLen) + (v.status === 'done' ? (v.content.code || '').length + (v.content.bullets || []).join('').length : 0);
    dialog += Math.ceil(outLen * 1.6);
    tools += v.steps.filter(function (s) { return s.status === 'done' || s.status === 'error' || s.status === 'timeout'; }).length * 380;
    if (v.status === 'done') kb += v.content.citations.filter(function (id) { return EV[id] && EV[id].kb; }).length * 620;
  });
  return { sys: sys, dialog: dialog, tools: tools, kb: kb, total: sys + dialog + tools + kb, limit: model ? model.ctx : 0 };
}
function renderCtxRing() {
  const est = ctxEstimate(activeConv());
  const pct = est.limit ? est.total / est.limit * 100 : 0;
  const el = $('#ctxRing');
  el.innerHTML = ringSvg(pct, 8, 3) + '<span>' + (pct < 1 ? '<1' : Math.round(pct)) + '%</span>';
  const lbl = '上下文示例估算 ' + fmtNum(est.total) + ' / ' + (est.limit ? fmtNum(est.limit) : '—') + '（系统、对话、工具、知识库四项合计，非计费 tokens）';
  el.setAttribute('aria-label', lbl); el.title = lbl;
}
function renderModelSelects() {
  const p = state.prefs;
  const chans = state.channels.filter(function (c) { return c.kind === 'chat'; });
  let m = curModel();
  if (m) p.channelId = m.channelId;
  if (!chans.find(function (c) { return c.id === p.channelId; })) {
    p.channelId = chans[0] ? chans[0].id : '';
    m = state.chatModels.find(function (x) { return x.channelId === p.channelId; }) || null;
    p.modelId = m ? m.id : '';
  }
  $('#selChannel').innerHTML = chans.length ? chans.map(function (c) { return '<option value="' + esc(c.id) + '"' + (c.id === p.channelId ? ' selected' : '') + '>' + esc(c.name) + '</option>'; }).join('') : '<option value="">无渠道</option>';
  $('#selChannel').disabled = !chans.length;
  const models = state.chatModels.filter(function (x) { return x.channelId === p.channelId; });
  const sm = $('#selModel');
  sm.innerHTML = models.length ? models.map(function (x) { return '<option value="' + esc(x.id) + '"' + (x.id === p.modelId ? ' selected' : '') + '>' + esc(x.name) + '</option>'; }).join('') : '<option value="">该渠道无模型</option>';
  sm.disabled = !models.length;
  const sl = $('#selLevel'), lv = m ? m.levels : [];
  if (!lv.length) { sl.innerHTML = '<option value="">思考：不支持</option>'; sl.disabled = true; sl.title = m ? '当前模型不支持思考等级' : '未选择模型'; }
  else {
    if (lv.indexOf(p.level) < 0) p.level = lv.indexOf('medium') >= 0 ? 'medium' : lv[lv.length - 1];
    sl.innerHTML = lv.map(function (l) { return '<option value="' + l + '"' + (l === p.level ? ' selected' : '') + '>思考：' + LEVEL_LABEL[l] + '</option>'; }).join('');
    sl.disabled = false; sl.title = '思考等级（原型中仅作为运行标注）';
  }
}
function renderComposer() {
  const conv = activeConv(), input = $('#composerInput');
  const cid = conv ? conv.id : null;
  if (rt.composerConvId !== cid) { input.value = conv ? (conv.draft || '') : ''; rt.composerConvId = cid; autoGrow(); }
  const at = conv ? conv.pendingAttach : [];
  $('#attachList').innerHTML = at.length ? at.map(function (a, i) {
    return '<span class="chip">' + icon('file', 'sm') + '<span class="nm">' + esc(a.name) + '</span><span class="muted mono">' + esc(fmtSize(a.size)) + '</span>' +
      '<button type="button" data-action="remove-attach" data-i="' + i + '" aria-label="移除附件 ' + esc(a.name) + '">' + icon('x', 'sm') + '</button></span>';
  }).join('') + '<span class="attach-note">仅记录文件名与大小：原型不上传、不读取、不处理附件内容。</span>' : '';
  const kbOn = !!state.prefs.kbOn, skOn = !!state.prefs.skillsOn;
  const kb = $('#kbToggle'), sk = $('#skToggle');
  kb.setAttribute('aria-pressed', String(kbOn));
  $('#kbToggleCnt').textContent = enabledLibs().length + '/' + state.kb.libraries.length;
  kb.setAttribute('aria-label', '知识库检索' + (kbOn ? '已开启' : '已关闭') + '（持久设置），已启用 ' + enabledLibs().length + ' 个库');
  kb.title = kbOn ? '知识库检索：开启（持久，后续发送都生效）' : '知识库检索：关闭（持久）';
  sk.setAttribute('aria-pressed', String(skOn));
  $('#skToggleCnt').textContent = enabledSkills().length + '/' + state.skills.length;
  sk.setAttribute('aria-label', 'Skills 自动匹配' + (skOn ? '已开启' : '已关闭') + '（持久设置），已启用 ' + enabledSkills().length + ' 个');
  sk.title = skOn ? 'Skills 自动匹配：开启（持久）' : 'Skills 自动匹配：关闭（持久）';
  renderModelSelects(); renderCtxRing(); updateSendBtn();
}
function updateSendBtn() {
  const b = $('#sendBtn'), conv = activeConv();
  const here = rt.run && conv && rt.run.convId === conv.id;
  const elsewhere = rt.run && !here;
  if (here) { b.classList.add('stop'); b.innerHTML = icon('stop'); b.setAttribute('aria-label', '停止生成'); b.title = '停止生成（保留部分输出）'; b.disabled = false; }
  else {
    b.classList.remove('stop'); b.innerHTML = icon('send');
    b.disabled = !!elsewhere || !curModel();
    const t = elsewhere ? '另一个会话的本地模拟正在运行，请先停止或等待完成' : !curModel() ? '当前渠道没有可用模型' : '发送（Enter）';
    b.setAttribute('aria-label', elsewhere ? '发送不可用：另一会话正在运行' : '发送'); b.title = t;
  }
  $('#compFoot').textContent = elsewhere ? '另一个会话正在运行本地模拟；完成或停止后才能在此发送。' : '本地模拟：回复与数据均为示例，不调用模型或业务系统。';
}

/* ---------- popovers (shared persistent state) ---------- */
function openPopover(kind) {
  if (rt.popover === kind) { closePopover(true); return; }
  rt.popReturn = document.activeElement; rt.popover = kind; renderPopover();
  const p = $('#popover'); p.hidden = false;
  const f = p.querySelector('input:not(:disabled),button'); if (f) f.focus();
}
function renderPopover() {
  const p = $('#popover'); if (!rt.popover) return;
  if (rt.popover === 'skills') {
    p.setAttribute('aria-labelledby', 'popTitle');
    p.innerHTML = '<div class="pop-h"><b id="popTitle">Skills · 持久启用</b><label class="switch-lbl">自动匹配' + sw('skills-master', '', state.prefs.skillsOn, 'Skills 自动匹配总开关（持久）') + '</label></div>' +
      '<p class="fine" style="margin:0 4px 6px">与 Skills 页面是同一份设置。已启用的 Skill 按问题自动匹配；停用后不参与匹配与调用。启用不授予脚本、写入或付费权限。</p>' +
      state.skills.map(function (s) {
        return '<div class="pop-row"><div class="tx"><b>' + esc(s.name) + '</b><span>' + esc(s.cat) + ' · ' + (s.published ? 'v' + esc(s.published.version) : '草稿未发布，不可启用') + '</span></div>' + sw('skill-enable', s.id, s.enabled, '启用 ' + s.name, !s.published) + '</div>';
      }).join('') +
      '<div class="pop-foot"><span class="fine">已启用 ' + enabledSkills().length + ' / ' + state.skills.length + '</span><button type="button" class="btn sm" data-action="go" data-view="skills">管理 Skills</button></div>';
  } else {
    p.setAttribute('aria-labelledby', 'popTitle');
    p.innerHTML = '<div class="pop-h"><b id="popTitle">知识库 · 持久启用</b><label class="switch-lbl">检索' + sw('kb-master', '', state.prefs.kbOn, '知识库检索总开关（持久）') + '</label></div>' +
      '<p class="fine" style="margin:0 4px 6px">与知识库页面是同一份设置。原型检索为关键词演示，不是向量检索。</p>' +
      state.kb.libraries.map(function (l) {
        const n = state.kb.docs.filter(function (d) { return d.libId === l.id; }).length;
        return '<div class="pop-row"><div class="tx"><b>' + esc(l.name) + '</b><span>' + n + ' 个文档 · ' + esc(l.desc) + '</span></div>' + sw('lib-enable', l.id, l.enabled, '启用知识库 ' + l.name) + '</div>';
      }).join('') +
      '<div class="pop-foot"><span class="fine">产品卡片与已确认的长期记忆随知识库开关生效</span><button type="button" class="btn sm" data-action="go" data-view="kb">管理知识库</button></div>';
  }
}
function closePopover(restore) {
  if (!rt.popover) return;
  rt.popover = null; $('#popover').hidden = true; $('#popover').innerHTML = '';
  if (restore && rt.popReturn && document.contains(rt.popReturn)) rt.popReturn.focus();
}
function refreshSharedViews() {
  keepFocus(function () {
    renderCounts(); renderComposer();
    if (rt.popover) renderPopover();
    const v = state.ui.view;
    if (v === 'chat') { const c = activeConv(); if (!c || !c.messages.length) renderThread(); renderSide(); }
    else if (v === 'skills') renderSkills();
    else if (v === 'skill-pkg') renderPkg();
    else if (v === 'kb') renderKb();
    else if (v === 'roles') renderRoles();
  });
}
function setSkillEnabled(id, on) {
  const s = getSkill(id); if (!s) return;
  if (on && !s.published) {
    refreshSharedViews();
    openDialog({ title: '草稿无法启用', body: '<p>「' + esc(s.name) + '」还没有发布版本。请先在 Skill 包工作区发布版本，再启用。</p><p class="fine">发布与启用是两步：发布生成版本快照；启用决定它是否持久参与自动匹配。</p>' });
    return;
  }
  s.enabled = !!on; s.updatedAt = Date.now(); save(); refreshSharedViews();
  toast(on ? '已启用「' + s.name + '」（持久）· 不授予脚本 / 写入 / 付费权限' : '已停用「' + s.name + '」，不再参与匹配与调用');
}
function setLibEnabled(id, on) {
  const l = state.kb.libraries.find(function (x) { return x.id === id; }); if (!l) return;
  l.enabled = !!on; save(); refreshSharedViews();
  toast((on ? '已启用知识库「' : '已停用知识库「') + l.name + '」（持久）');
}

/* ---------- simulation ---------- */
const WEAK_TRIGGERS = ['昨天', '昨日'];
function matchSkill(text) {
  const t = text.toLowerCase();
  if (!state.prefs.skillsOn) return { skill: null, route: 'generic', info: { type: 'skills-off' }, reason: 'Skills 总开关已关闭，本次未匹配任何 Skill。' };
  const scored = state.skills.filter(function (s) { return s.published && s.enabled; }).map(function (s) {
    let sc = 0;
    const trig = (s.published.meta && s.published.meta.triggers) || s.triggers;
    trig.forEach(function (tr) { if (tr && t.indexOf(String(tr).toLowerCase()) >= 0) sc += WEAK_TRIGGERS.indexOf(tr) >= 0 ? 0.5 : 1; });
    return { s: s, sc: sc };
  }).filter(function (x) { return x.sc >= 1; }).sort(function (a, b) { return b.sc - a.sc; });
  const en = scored[0];
  if (en) {
    const info = { type: en.s.route ? 'auto' : 'noroute' };
    return { skill: en.s, route: en.s.route || 'generic', info: info, reason: en.s.route ? '' : '已匹配 Skill「' + en.s.name + '」，但本原型没有它的演示数据路由。' };
  }
  return { skill: null, route: 'generic', info: { type: 'none' }, reason: '当前没有已启用的 Skill 与该问题匹配；未启用的 Skill 不进入本次匹配或调用。' };
}
function runCtx() {
  if (!rt.run) return null;
  const conv = getConv(rt.run.convId); if (!conv) return null;
  const m = conv.messages.find(function (x) { return x.id === rt.run.msgId; }); if (!m) return null;
  const v = m.versions.find(function (x) { return x.vid === rt.run.vid; }); if (!v) return null;
  return { conv: conv, m: m, v: v };
}
function later(fn, ms) {
  const run = rt.run; if (!run) return;
  const id = setTimeout(function () { if (rt.run !== run) return; fn(); }, ms);
  run.timers.push(id);
}
function startRun(convId, userMsgId, assistantMsgId) {
  if (rt.run) { toast('已有一个本地模拟在运行，请先停止或等待完成'); return; }
  const conv = getConv(convId); if (!conv) return;
  const um = conv.messages.find(function (x) { return x.id === userMsgId; }); if (!um) return;
  const model = curModel();
  if (!model) { openDialog({ title: '没有可用模型', body: '<p>当前渠道下没有对话模型。请在「模型设置」中添加或选择模型。</p>' }); return; }
  const mt = matchSkill(um.text);
  const kbOn = !!state.prefs.kbOn && (enabledLibs().length > 0 || state.kb.products.length > 0 || state.kb.memories.some(function (m) { return m.status === 'confirmed'; }));
  const sk = mt.skill ? { id: mt.skill.id, name: (mt.skill.published.meta && mt.skill.published.meta.name) || mt.skill.name, version: mt.skill.published.version } : null;
  const content = buildContent(mt.route, { kbOn: kbOn, reason: mt.reason });
  const available = availableKnowledgeEvidence();
  const oldCitations = content.citations.slice();
  content.citations = content.citations.filter(function (id) { return !EV[id] || !EV[id].kb || available.indexOf(id) >= 0; });
  const knowledgeCitations = content.citations.filter(function (id) { return EV[id] && EV[id].kb; });
  if (oldCitations.length !== content.citations.length) content.note += ' 本次未引用已停用、已移除或未就绪的资料。';
  const steps = planSteps(mt.route, kbOn, sk).map(function (s) {
    s.status = 'pending';
    if (s.key === 'kb') s.result = knowledgeCitations.length ? '命中 ' + knowledgeCitations.length + ' 条可用示例资料：' + knowledgeCitations.map(function (id) { return EV[id].title; }).join('、') : '当前可用资料中没有相关命中（不使用已停用或未就绪资料）';
    return s;
  });
  const scenario = state.prefs.scenario;
  if (scenario !== 'success') { const target = steps.find(function (s) { return s.critical; }) || steps[steps.length - 1]; target.fail = scenario; }
  const v = { vid: uid('v'), status: 'running', startedAt: Date.now(), endedAt: null, durationMs: null, demoRecord: false, route: mt.route, kbOn: kbOn, skill: sk, matchInfo: mt.info,
    modelId: model.id, level: model.levels.length ? state.prefs.level : null, steps: steps, content: content,
    revealed: 0, introLen: 0, subtasks: [], scenario: scenario, runRecordId: null };
  const delegate = state.roles.find(function (r) { return r.canDelegate; });
  if (delegate && (mt.route === 'sales' || mt.route === 'inventory')) {
    v.pendingSub = { id: uid('st'), role: delegate.name, modelId: delegate.modelId || model.id, status: 'completed', durationMs: null,
      task: mt.route === 'sales' ? '核查下滑 SKU 是否因断货' : '复核补货优先级', result: '演示委派记录：由本地生成，未运行独立模型或真实子任务', evidence: ['E3'] };
  }
  let m = assistantMsgId ? conv.messages.find(function (x) { return x.id === assistantMsgId; }) : conv.messages.find(function (x) { return x.role === 'assistant' && x.replyTo === userMsgId; });
  if (!m) {
    m = { id: uid('a'), role: 'assistant', replyTo: userMsgId, createdAt: Date.now(), versions: [], cur: 0 };
    conv.messages.splice(conv.messages.indexOf(um) + 1, 0, m);
  }
  m.versions.push(v); m.cur = m.versions.length - 1;
  if (sk) { const rec = { id: uid('sr'), skillId: sk.id, version: sk.version, status: 'running', at: Date.now(), attempts: 1, source: 'prototype-run', convId: convId, vid: v.vid }; state.skillRuns.push(rec); v.runRecordId = rec.id; }
  conv.updatedAt = Date.now();
  rt.run = { convId: convId, msgId: m.id, vid: v.vid, timers: [], t0: performance.now() };
  rt.focus[convId] = m.id; rt.openExec[v.vid] = true;
  save(); afterRunChange(true);
  runStep(0);
}
function touchRun(c, light) {
  replaceMsg(c.conv, c.m);
  if (!light && state.ui.view === 'chat' && state.ui.activeConvId === c.conv.id) { renderSide(); renderCtxRing(); }
}
function runStep(i) {
  const c = runCtx(); if (!c) return;
  if (i >= c.v.steps.length) { streamPhase(); return; }
  const s = c.v.steps[i]; s.status = 'running'; s.startAt = Date.now();
  touchRun(c);
  later(function () {
    const c2 = runCtx(); if (!c2) return;
    const s2 = c2.v.steps[i];
    s2.endAt = Date.now(); s2.durMs = s2.endAt - s2.startAt;
    if (s2.fail === 'error') { s2.status = 'error'; s2.errorText = '示例数据源返回错误（模拟）'; finishRun('error', '「' + s2.name + '」返回错误：示例数据源不可用（模拟场景）。'); return; }
    if (s2.fail === 'timeout') { s2.status = 'timeout'; s2.errorText = '超过 1.5 秒演示超时阈值'; finishRun('timeout', '「' + s2.name + '」超过演示超时阈值 1.5 秒（模拟场景）。'); return; }
    s2.status = 'done';
    if (s2.key === 'calc' && c2.v.pendingSub) { const st = c2.v.pendingSub; st.durationMs = s2.durMs + 320; c2.v.subtasks.push(st); delete c2.v.pendingSub; }
    touchRun(c2); runStep(i + 1);
  }, s.fail === 'timeout' ? 1500 : s.ms);
}
function streamPhase() {
  const restN = restSections(runCtx().v.content).length;
  (function tick() {
    const c = runCtx(); if (!c) return;
    const v = c.v, intro = v.content.intro;
    if (v.introLen < intro.length) { v.introLen = Math.min(intro.length, v.introLen + 14); touchRun(c, true); later(tick, 55); return; }
    if (v.revealed < restN) { v.revealed++; touchRun(c, true); later(tick, 220); return; }
    finishRun('done');
  })();
}
function finishRun(status, text) {
  const c = runCtx(); if (!c) return;
  const v = c.v, now = Date.now();
  v.status = status; v.endedAt = now; v.durationMs = Math.round(performance.now() - rt.run.t0);
  if (status === 'error' || status === 'timeout') v.errorText = text;
  if (status === 'cancelled') v.cancelReason = text;
  v.steps.forEach(function (s) {
    if (s.status === 'running') { s.status = 'cancelled'; s.endAt = now; s.durMs = now - s.startAt; }
    else if (s.status === 'pending') s.status = 'skipped';
  });
  delete v.pendingSub;
  if (v.runRecordId) { const r = state.skillRuns.find(function (x) { return x.id === v.runRecordId; }); if (r) r.status = { done: 'completed', error: 'failed', timeout: 'timeout', cancelled: 'cancelled' }[status]; }
  rt.run.timers.forEach(clearTimeout);
  rt.run = null; c.conv.updatedAt = now;
  save(); afterRunChange();
}
function stopRun(reason, silent) {
  if (!rt.run) return;
  rt.run.timers.forEach(clearTimeout); rt.run.timers = [];
  finishRun('cancelled', reason || '用户点击了停止');
  if (!silent) toast('已停止本地模拟，保留了停止前的部分输出');
}
function afterRunChange() {
  renderRecent();
  if (state.ui.view === 'chat') { renderThread(); renderComposer(); renderSide(); renderChatSub(); }
}
function renderChatSub() {
  const conv = activeConv(); if (!conv) return;
  $('#chatSub').innerHTML = (conv.demo ? '<span class="tag demo">演示会话</span> ' : '') + esc(conv.messages.length ? conv.messages.filter(function (m) { return m.role === 'user'; }).length + ' 个问题 · 更新于 ' + relTime(conv.updatedAt) : '新对话 · 尚无运行记录');
}
function send() {
  if (rt.run) { const conv = activeConv(); if (conv && rt.run.convId === conv.id) stopRun(); return; }
  let conv = activeConv(); if (!conv) conv = createConv();
  const input = $('#composerInput'), text = input.value.trim();
  if (!text) { input.focus(); toast('请先输入问题'); return; }
  if (text.length > 4000) { toast('原型限制单条消息 4000 字以内'); return; }
  const um = { id: uid('u'), role: 'user', text: text, createdAt: Date.now(), attachments: conv.pendingAttach.slice() };
  conv.messages.push(um); conv.draft = ''; conv.pendingAttach = [];
  if (conv.title === '新对话') conv.title = text.length > 18 ? text.slice(0, 18) + '…' : text;
  input.value = ''; autoGrow();
  $('#chatTitle').textContent = conv.title;
  startRun(conv.id, um.id, null);
}

/* ---------- right side panel ---------- */
function focusVersion(conv) {
  if (!conv) return null;
  const as = conv.messages.filter(function (x) { return x.role === 'assistant'; });
  let m = as.find(function (x) { return x.id === rt.focus[conv.id]; });
  if (!m) m = as[as.length - 1];
  if (!m) return null;
  return { m: m, v: m.versions[m.cur], idx: as.indexOf(m) + 1 };
}
function versionEvidence(v) {
  const ids = v.status === 'done' ? v.content.citations.slice() : [];
  (v.subtasks || []).forEach(function (st) { (st.evidence || []).forEach(function (id) { if (ids.indexOf(id) < 0) ids.push(id); }); });
  return ids;
}
function barRow(lb, val, total, cls) {
  const w = total ? Math.max(val ? 2 : 0, val / total * 100) : 0;
  return '<div class="bar-row"><span class="lb">' + lb + '</span><span class="tr"><i class="' + cls + '" style="width:' + w.toFixed(1) + '%"></i></span><span class="vl">' + fmtK(val) + '</span></div>';
}
function statusHtml(conv, fv) {
  const est = ctxEstimate(conv), model = curModel();
  const pct = est.limit ? est.total / est.limit * 100 : 0;
  let h = '<div class="card"><div class="card-h">' + icon('layers', 'sm') + '<b>当前上下文</b><span class="tag demo r">示例估算</span></div>' +
    '<div class="ctx-row"><div class="ring-lg">' + ringSvg(pct, 24, 6) + '<span>' + (pct < 1 ? '<1' : Math.round(pct)) + '%</span></div><div class="ctx-info"><b>' + fmtNum(est.total) + ' / ' + (est.limit ? fmtNum(est.limit) : '—') + '</b><span>' + esc(model ? model.name : '未选择模型') + ' 的上下文窗口</span></div></div>' +
    barRow('系统', est.sys, est.total, '') + barRow('对话', est.dialog, est.total, 'c2') + barRow('工具', est.tools, est.total, 'c3') + barRow('知识库', est.kb, est.total, 'c4') +
    '<p class="fine" style="margin:8px 0 0">按当前会话文本长度与已加载项粗略估算，四项之和即合计；不是计费 tokens，也不跨会话累计。</p></div>';
  if (!fv) {
    h += '<div class="card"><div class="card-h">' + icon('clock', 'sm') + '<b>工具调用时间线</b></div><div class="empty">当前会话尚无运行记录。发送问题后，这里显示本轮的工具步骤。</div></div>';
    h += '<div class="card"><div class="card-h">' + icon('skill', 'sm') + '<b>本轮使用的 Skills</b></div><div class="empty">尚无运行，未使用任何 Skill。</div><p class="fine" style="margin:8px 0 0">当前已启用 ' + enabledSkills().length + ' 个 Skills（可用目录，不等于本轮使用）。</p></div>';
    h += '<div class="card"><div class="card-h">' + icon('evidence', 'sm') + '<b>引用来源</b></div><div class="empty">暂无引用。</div></div>';
    return h;
  }
  const v = fv.v;
  h += '<div class="card"><div class="card-h">' + icon('clock', 'sm') + '<b>工具调用时间线</b><span class="fine r">第 ' + fv.idx + ' 条回复 · 版本 ' + (fv.m.cur + 1) + '</span></div><ol class="tl">' +
    v.steps.map(function (s) {
      return '<li class="' + s.status + '"><b>' + esc(s.name) + '</b><span>' + (s.startAt ? fmtTime(s.startAt) : '--:--:--') + ' · ' + (s.durMs != null ? fmtDur(s.durMs) : '—') + ' · ' + STEP_CN[s.status] + '</span></li>';
    }).join('') + '</ol><p class="fine" style="margin:4px 0 0">' + (v.demoRecord ? '演示记录：时间与耗时为示例。' : '本地模拟：耗时为浏览器内实测的模拟耗时。') + '</p></div>';
  h += '<div class="card"><div class="card-h">' + icon('skill', 'sm') + '<b>本轮使用的 Skills</b></div>' +
    (v.skill ? '<div class="side-row"><span class="a-ico" style="width:28px;height:28px;font-size:11px">' + esc(v.skill.name.slice(0, 1)) + '</span><div class="tx"><b>' + esc(v.skill.name) + '</b><span>v' + esc(v.skill.version) + ' · 自动匹配 · ' + VER_CN[v.status] + '</span></div></div>'
      : '<div class="empty">本轮未使用 Skill。</div>') +
    '<p class="fine" style="margin:8px 0 0">当前已启用 ' + enabledSkills().length + ' 个 Skills（可用目录，不等于本轮使用）。<button type="button" class="link-btn" data-action="go" data-view="skills">管理 Skills</button></p></div>';
  const ids = v.status === 'done' ? v.content.citations : [];
  h += '<div class="card"><div class="card-h">' + icon('evidence', 'sm') + '<b>引用来源</b><span class="pill r">' + ids.length + '</span></div>' +
    (ids.length ? ids.map(function (id) { const e = EV[id]; return '<div class="side-row"><span class="pill">' + id + '</span><div class="tx"><b>' + esc(e.title) + '</b><span>' + esc(e.kind) + '</span></div><button type="button" class="btn xs" data-action="cite" data-ev="' + id + '">证据</button></div>'; }).join('')
      : '<div class="empty">' + (v.status === 'done' ? '该回复没有引用。' : '回复未完成，没有最终引用。') + '</div>') + '</div>';
  h += '<div class="card"><div class="card-h">' + icon('branch', 'sm') + '<b>子任务</b><span class="tag demo r">演示</span></div>' +
    ((v.subtasks || []).length ? v.subtasks.map(subHtml).join('') + '<p class="fine" style="margin:8px 0 0">子任务记录属于本轮执行记录；角色与模型为本地配置，未运行独立模型。</p>'
      : '<p class="fine" style="margin:0">本轮无子任务。角色的委派权限默认关闭，可在「角色」中开启（仅影响演示记录）。</p>') + '</div>';
  return h;
}
function evidenceHtml(conv, fv) {
  let h = '<div class="banner">' + icon('alert') + '<span>示例证据：来源、查询与数据均为虚构 fixture，未连接 ERP、广告后台或仓储系统。</span></div>';
  if (!fv) return h + '<div class="empty">当前会话尚无可追溯证据。</div>';
  const ids = versionEvidence(fv.v);
  if (!ids.length) return h + '<div class="empty">' + (fv.v.status === 'done' ? '该回复没有引用证据。' : '该回复未完成（' + VER_CN[fv.v.status] + '），没有可追溯的最终证据。') + '</div>';
  if (!rt.evSel || ids.indexOf(rt.evSel) < 0) rt.evSel = ids[0];
  h += '<p class="fine" style="margin:0">对应第 ' + fv.idx + ' 条回复 · 版本 ' + (fv.m.cur + 1) + '。选择条目查看查询、日期、币种与覆盖范围。</p>';
  h += ids.map(function (id) {
    const e = EV[id], sel = id === rt.evSel;
    return '<div><button type="button" class="ev-item' + (sel ? ' sel' : '') + '" data-action="ev-select" data-ev="' + id + '" aria-expanded="' + sel + '"><b><span class="pill">' + id + '</span>' + esc(e.title) + '</b><span>' + esc(e.kind) + '</span></button>' +
      (sel ? '<div class="card ev-detail" style="margin-top:6px"><div class="kv"><span>来源类型</span><span>' + esc(e.kind) + '</span></div><div class="fine">查询 / 检索条件</div><pre>' + esc(e.query) + '</pre>' +
        '<div class="kv"><span>数据日期</span><span>' + esc(e.date) + '</span></div><div class="kv"><span>币种口径</span><span>' + esc(e.currency) + '</span></div>' +
        '<div class="kv"><span>覆盖范围</span><span>' + esc(e.coverage) + '</span></div><div class="kv"><span>记录数</span><span>' + esc(e.rows) + '</span></div>' +
        (e.kb ? '<button type="button" class="link-btn" data-action="go" data-view="kb">在知识库中查看 →</button>' : '<p class="fine" style="margin:4px 0 0">未连接真实数据源；此处仅示意证据链字段。</p>') + '</div>' : '') + '</div>';
  }).join('');
  return h;
}
function renderSide() {
  if (state.ui.view !== 'chat') return;
  const tab = state.ui.sideTab;
  $('#tabStatus').setAttribute('aria-selected', String(tab === 'status'));
  $('#tabEvidence').setAttribute('aria-selected', String(tab === 'evidence'));
  $('#tabStatus').tabIndex = tab === 'status' ? 0 : -1; $('#tabEvidence').tabIndex = tab === 'evidence' ? 0 : -1;
  $('#sideBody').setAttribute('aria-labelledby', tab === 'status' ? 'tabStatus' : 'tabEvidence');
  const conv = activeConv(), fv = focusVersion(conv);
  if (sideVisible()) $('#sideBody').innerHTML = tab === 'status' ? statusHtml(conv, fv) : evidenceHtml(conv, fv);
  $('#evCount').textContent = fv ? versionEvidence(fv.v).length : 0;
}
function showSideTab(tab) {
  state.ui.sideTab = tab; save();
  if (!sideVisible()) toggleSide(true); else renderSide();
}

/* ---------- prototype info / reset ---------- */
function protoInfo() {
  openDialog({ title: '原型说明', wide: true, body:
    '<p><b>这是一个本地交互原型，用于评审信息架构与交互，不是可用系统。</b></p><ul>' +
    '<li>所有数据为虚构示例；不调用模型、MCP、ERP、广告后台或向量服务。页面的内容安全策略禁止任何网络连接。</li>' +
    '<li>对话回复由本地确定性模拟生成；显示的耗时是浏览器内实测的<b>模拟</b>耗时。演示会话中的耗时标为「演示记录」。</li>' +
    '<li>顶部「演示场景」可切换成功 / 工具报错 / 工具超时，用于检查失败状态。</li>' +
    '<li>Skill 启用是持久状态：已启用的 Skill 按问题自动匹配，停用后不参与匹配。启用不授予脚本执行、数据写入或付费调用权限；脚本文件只展示、从不执行。</li>' +
    '<li>知识库上传只记录文件名和大小，不读取、不解析 PDF、不生成向量；「重建索引」是本地进度模拟；检索预览是关键词演示，不是向量检索。</li>' +
    '<li>Skills 指标基于本地演示记录：列出/匹配不计为调用；重试不重复计数；成功率 = 完成 ÷（完成 + 失败 + 超时），取消与运行中单独列出，不代表业务正确性。</li>' +
    '<li>模型与 MCP 页面只保存非敏感元数据，不接受也不保存任何密钥；价格与延迟未知时显示「—」。</li>' +
    '<li>状态' + (storageOK ? '保存在本浏览器 localStorage 的 <code>' + STORE_KEY + '</code> 键下' : '仅保存在内存中（浏览器存储不可用），刷新后丢失') + '。「恢复演示」只清除这一个键。</li></ul>' });
}
function protoReset() {
  confirmDialog('恢复演示数据', '<p>将清除本原型保存的全部本地状态（会话、Skills 草稿、知识库记录、角色、MCP 与模型设置），并恢复初始示例。</p><p class="fine">只删除 localStorage 键 <code>' + STORE_KEY + '</code>，不影响其他数据。未保存的编辑也会丢弃。</p>', '恢复演示', function () {
    if (rt.run) stopRun('恢复演示数据', true);
    clearInterval(rt.indexTimer); rt.indexTimer = null;
    if (storageOK) { try { window.localStorage.removeItem(STORE_KEY); } catch (e) { /* ignore */ } }
    state = normalize(seedState());
    rt.pkg = null; rt.focus = {}; rt.openExec = {}; rt.openSub = {}; rt.evSel = null; rt.composerConvId = undefined; rt.kbResults = null; rt.kbQuery = '';
    rt.skillFilter = { q: '', cat: '全部', status: 'all' }; rt.docFilter = { q: '', lib: 'all', status: 'all' };
    $('#scenarioSelect').value = state.prefs.scenario;
    closePopover(); closeInspector();
    showViewDom(state.ui.view); renderShell(); renderView('chat'); saveNow();
    toast('已恢复初始演示数据');
  }, true);
}

/* ---------- event wiring ---------- */
function onClick(e) {
  if (rt.popover && !e.target.closest('#popover') && !e.target.closest('[data-action="pop-kb"],[data-action="pop-skills"]')) closePopover();
  const dlgBtn = e.target.closest('#dlg [data-dlg], #dlg [data-dlg-val]');
  if (dlgBtn) {
    if (dlgBtn.dataset.dlg === 'close') { closeDialog(); return; }
    if (dlgBtn.type !== 'submit') { handleDlg(dlgBtn.dataset.dlgVal); return; }
    return;
  }
  const el = e.target.closest('[data-action]');
  if (!el || el.disabled) return;
  if (el.tagName === 'INPUT' || el.tagName === 'SELECT') return;
  const a = el.dataset.action, id = el.dataset.id;
  const conv = activeConv();
  switch (a) {
    case 'go':
      if (el.dataset.view === 'chat' && state.ui.view === 'chat') { rt.navOpen = false; renderShell(); return; }
      setView(el.dataset.view); return;
    case 'toggle-nav': state.ui.navCollapsed = !state.ui.navCollapsed; save(); renderShell(); return;
    case 'toggle-ws': state.ui.wsCollapsed = !state.ui.wsCollapsed; save(); renderShell(); return;
    case 'open-nav': rt.navOpen = true; renderShell(); setTimeout(function () { const f = $('#nav .nav-item.active') || $('#nav .new-conv'); if (f) f.focus(); }, 30); return;
    case 'close-drawers': rt.navOpen = false; rt.sideOverlay = false; renderShell(); return;
    case 'new-conv': rt.navOpen = false; newConversation(); return;
    case 'open-conv':
      guardLeave(function () {
        state.ui.activeConvId = id; rt.navOpen = false;
        if (state.ui.view === 'chat') { renderShell(); renderChat(); save(); } else setView('chat');
      }); return;
    case 'rename-conv':
      if (!conv) return;
      openDialog({ title: '重命名会话', body: '<div class="field"><label for="fConvName">会话名称</label><input class="input" id="fConvName" name="name" maxlength="40" value="' + esc(conv.title) + '" data-select="1"><p class="err" data-err="name"></p></div>',
        actions: [{ label: '取消', value: 'close' }, { label: '保存', value: 'ok', kind: 'primary', submit: true }],
        onAction: function (v, f) { const name = f.name.value.trim(); if (!name) { setErr(f, 'name', '名称不能为空'); return false; } conv.title = name; save(); renderChat(); renderRecent(); } });
      return;
    case 'delete-conv':
      if (!conv) return;
      confirmDialog('删除会话', '<p>删除「' + esc(conv.title) + '」及其全部消息、回复版本与执行记录？此操作只影响本原型。</p>', '删除', function () {
        if (rt.run && rt.run.convId === conv.id) stopRun('会话被删除', true);
        state.convs = state.convs.filter(function (c) { return c.id !== conv.id; });
        Object.keys(state.feedback).forEach(function (k) { if (conv.messages.some(function (m) { return k.indexOf(m.id + ':') === 0; })) delete state.feedback[k]; });
        const next = state.convs.slice().sort(function (x, y) { return y.updatedAt - x.updatedAt; })[0];
        if (next) state.ui.activeConvId = next.id; else createConv();
        rt.composerConvId = undefined; save(); renderShell(); renderChat(); toast('已删除会话');
      }, true);
      return;
    case 'open-evidence': showSideTab('evidence'); return;
    case 'toggle-side': toggleSide(); return;
    case 'side-tab': showSideTab(el.dataset.tab); return;
    case 'attach': $('#fileInput').click(); return;
    case 'remove-attach': if (conv) { conv.pendingAttach.splice(Number(el.dataset.i), 1); save(); renderComposer(); $('#composerInput').focus(); } return;
    case 'toggle-kb': state.prefs.kbOn = !state.prefs.kbOn; save(); refreshSharedViews(); toast('知识库检索已' + (state.prefs.kbOn ? '开启' : '关闭') + '（持久设置，后续发送都生效）'); return;
    case 'toggle-skills': state.prefs.skillsOn = !state.prefs.skillsOn; save(); refreshSharedViews(); toast('Skills 自动匹配已' + (state.prefs.skillsOn ? '开启' : '关闭') + '（持久设置）'); return;
    case 'pop-kb': openPopover('kb'); return;
    case 'pop-skills': openPopover('skills'); return;
    case 'send': send(); return;
    case 'starter': { const inp = $('#composerInput'); inp.value = el.dataset.text; if (conv) { conv.draft = inp.value; save(); } autoGrow(); inp.focus(); return; }
    case 'copy-msg': {
      if (!conv) return;
      const m = conv.messages.find(function (x) { return x.id === id; }); if (!m) return;
      copyText(m.role === 'user' ? m.text : versionPlain(m.versions[m.cur])); return;
    }
    case 'copy-code': { const m = conv && conv.messages.find(function (x) { return x.id === id; }); if (m) copyText(m.versions[m.cur].content.code || ''); return; }
    case 'rerun': if (conv) startRun(conv.id, id, null); return;
    case 'regen': { const m = conv && conv.messages.find(function (x) { return x.id === id; }); if (m) startRun(conv.id, m.replyTo, m.id); return; }
    case 'ver-prev': case 'ver-next': {
      const m = conv && conv.messages.find(function (x) { return x.id === id; }); if (!m) return;
      m.cur = Math.max(0, Math.min(m.versions.length - 1, m.cur + (a === 'ver-next' ? 1 : -1)));
      rt.focus[conv.id] = m.id; save(); keepFocus(function () { replaceMsg(conv, m); renderSide(); renderCtxRing(); }); return;
    }
    case 'fb-up': case 'fb-down': {
      const m = conv && conv.messages.find(function (x) { return x.id === id; }); if (!m) return;
      const v = m.versions[m.cur], k = m.id + ':' + v.vid, fb = state.feedback[k] || {};
      const choice = a === 'fb-up' ? 'up' : 'down';
      fb.choice = fb.choice === choice ? null : choice; fb.at = Date.now(); fb.skillRef = v.skill ? v.skill.name + ' v' + v.skill.version : '无 Skill';
      state.feedback[k] = fb; save(); keepFocus(function () { replaceMsg(conv, m); });
      toast(fb.choice ? '已记录反馈（仅本地，关联本回复版本）' : '已取消反馈');
      return;
    }
    case 'fb-note': {
      const m = conv && conv.messages.find(function (x) { return x.id === id; }); if (!m) return;
      const v = m.versions[m.cur], k = m.id + ':' + v.vid, fb = state.feedback[k] || {};
      const ref = v.skill ? v.skill.name + ' v' + v.skill.version : '无 Skill';
      openDialog({ title: '反馈备注', body:
        '<p class="fine">关联：第 ' + (conv.messages.filter(function (x) { return x.role === 'assistant'; }).indexOf(m) + 1) + ' 条回复 · 版本 ' + (m.cur + 1) + ' · ' + esc(ref) + '。反馈只保存在本原型，不会自动修改或发布任何 Skill。</p>' +
        '<div class="field"><span class="lb">评价</span><div class="seg" role="radiogroup" aria-label="评价">' +
        ['up', 'down', ''].map(function (c) { return '<label class="check-row" style="padding:0 8px"><input type="radio" name="choice" value="' + c + '"' + ((fb.choice || '') === c ? ' checked' : '') + '>' + { up: '有用', down: '无用', '': '不评价' }[c] + '</label>'; }).join('') + '</div></div>' +
        '<div class="field"><label for="fFbNote">备注</label><textarea class="textarea" id="fFbNote" name="note" rows="4" maxlength="800" placeholder="例如：FR 缺数据时应提示补数路径">' + esc(fb.note || '') + '</textarea></div>',
        actions: [{ label: '取消', value: 'close' }, { label: '保存反馈', value: 'ok', kind: 'primary', submit: true }],
        onAction: function (val, f) {
          const ch = f.querySelector('input[name=choice]:checked');
          state.feedback[k] = { choice: ch && ch.value ? ch.value : null, note: f.note.value.trim(), at: Date.now(), skillRef: ref };
          save(); replaceMsg(conv, m); toast('反馈已保存（仅本地）');
        } });
      return;
    }
    case 'focus-run': if (conv) { rt.focus[conv.id] = id; showSideTab('status'); } return;
    case 'cite':
      if (conv && el.dataset.mid) rt.focus[conv.id] = el.dataset.mid;
      rt.evSel = el.dataset.ev; showSideTab('evidence'); return;
    case 'ev-select': rt.evSel = el.dataset.ev; keepFocus(renderSide); return;
    case 'proto-info': protoInfo(); return;
    case 'proto-reset': protoReset(); return;
    case 'close-insp': closeInspector(); return;
    default:
      if (typeof handleAssetClick === 'function') handleAssetClick(a, el, e);
  }
}
function versionPlain(v) {
  const c = v.content, done = v.status === 'done', parts = [];
  parts.push(done ? c.intro : c.intro.slice(0, v.introLen));
  restSections(c).forEach(function (s, j) {
    if (!done && j >= v.revealed) return;
    if (s === 'table') parts.push([c.table.cols.map(function (x) { return x[0]; }).join('\t')].concat(c.table.rows.map(function (r) { return (Array.isArray(r) ? r : r.cells).map(function (x) { return x.v; }).join('\t'); })).join('\n'));
    else if (s === 'code') parts.push(c.code);
    else if (s === 'bullets') parts.push(c.bullets.map(function (b) { return '- ' + b; }).join('\n'));
    else if (s === 'note') parts.push(c.note);
  });
  if (v.status === 'error' || v.status === 'timeout') parts.push('[' + VER_CN[v.status] + '] ' + (v.errorText || ''));
  if (v.status === 'cancelled') parts.push('[已停止] ' + (v.cancelReason || ''));
  const out = parts.filter(Boolean).join('\n\n');
  return out || '（该回复没有可复制的输出）';
}
function onChange(e) {
  const el = e.target;
  if (el.id === 'fileInput') {
    let conv = activeConv(); if (!conv) conv = createConv();
    const files = Array.prototype.slice.call(el.files || []);
    files.slice(0, Math.max(0, 10 - conv.pendingAttach.length)).forEach(function (f) { conv.pendingAttach.push({ name: f.name, size: f.size, type: f.type || '' }); });
    if (files.length > 10) toast('原型最多记录 10 个附件');
    el.value = ''; save(); renderComposer(); return;
  }
  const a = el.dataset.action;
  if (!a) { if (typeof handleAssetChange === 'function') handleAssetChange(el, e); return; }
  switch (a) {
    case 'set-scenario': state.prefs.scenario = el.value; save(); toast('演示场景：' + el.options[el.selectedIndex].text + '（仅影响之后的本地模拟）'); return;
    case 'sel-channel': {
      state.prefs.channelId = el.value;
      const m = state.chatModels.find(function (x) { return x.channelId === el.value; });
      state.prefs.modelId = m ? m.id : ''; save(); renderComposer(); return;
    }
    case 'sel-model': state.prefs.modelId = el.value; save(); renderComposer(); if (state.ui.view === 'chat') renderSide(); return;
    case 'sel-level': state.prefs.level = el.value; save(); return;
    case 'skill-enable': setSkillEnabled(el.dataset.id, el.checked); return;
    case 'lib-enable': setLibEnabled(el.dataset.id, el.checked); return;
    case 'skills-master': state.prefs.skillsOn = el.checked; save(); refreshSharedViews(); return;
    case 'kb-master': state.prefs.kbOn = el.checked; save(); refreshSharedViews(); return;
    default: if (typeof handleAssetChange === 'function') handleAssetChange(el, e);
  }
}
function onKeydown(e) {
  if (e.key === 'Escape') {
    if ($('#dlg').open) return;
    if (rt.popover) { closePopover(true); e.preventDefault(); return; }
    if (!$('#inspector').hidden) { closeInspector(); e.preventDefault(); return; }
    if (rt.navOpen) { rt.navOpen = false; renderShell(); const b = $('#view-' + state.ui.view + ' [data-action="open-nav"]'); if (b) b.focus(); e.preventDefault(); return; }
    if (rt.sideOverlay && isNarrowSide()) { rt.sideOverlay = false; renderShell(); $('#sideToggleBtn').focus(); e.preventDefault(); return; }
  }
  if (e.target.id === 'composerInput' && e.key === 'Enter' && !e.shiftKey && !e.isComposing && e.keyCode !== 229) {
    e.preventDefault();
    if (rt.run) toast('本地模拟运行中：请等待完成，或点击停止按钮'); else send();
    return;
  }
  if (e.target.getAttribute && e.target.getAttribute('role') === 'tab' && (e.key === 'ArrowRight' || e.key === 'ArrowLeft')) {
    const tabs = $$('[role="tab"]', e.target.parentNode); const i = tabs.indexOf(e.target);
    const n = tabs[(i + (e.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length]; n.focus(); n.click(); e.preventDefault();
  }
}
function onInput(e) {
  const el = e.target;
  if (el.id === 'composerInput') { const c = activeConv(); if (c) { c.draft = el.value; save(); } autoGrow(); return; }
  if (typeof handleAssetInput === 'function') handleAssetInput(el, e);
}
function onToggle(e) {
  const d = e.target;
  if (d.dataset && d.dataset.exec) rt.openExec[d.dataset.exec] = d.open;
  if (d.dataset && d.dataset.sub) rt.openSub[d.dataset.sub] = d.open;
}

function init() {
  EV = evidenceFixtures();
  state = load();
  renderStorageNote();
  $('#scenarioSelect').value = state.prefs.scenario;
  if (!activeConv()) { if (state.convs.length) state.ui.activeConvId = state.convs[0].id; else createConv(); }
  if (state.ui.view === 'skill-pkg' && !getSkill(state.ui.skillId)) state.ui.view = 'skills';
  if (['chat', 'skills', 'skill-pkg', 'kb', 'roles', 'mcp', 'models'].indexOf(state.ui.view) < 0) state.ui.view = 'chat';
  showViewDom(state.ui.view); renderShell();
  renderComposer();
  renderView(state.ui.view);
  document.addEventListener('click', onClick);
  document.addEventListener('change', onChange);
  document.addEventListener('keydown', onKeydown);
  document.addEventListener('input', onInput);
  document.addEventListener('toggle', onToggle, true);
  const dlg = $('#dlg');
  dlg.addEventListener('cancel', function (e) { e.preventDefault(); closeDialog(); });
  dlg.addEventListener('submit', function (e) {
    e.preventDefault();
    const btn = e.submitter || dlg.querySelector('.dlg-f button[type=submit]');
    handleDlg(btn ? btn.dataset.dlgVal : 'ok');
  });
  let rz = null;
  window.addEventListener('resize', function () { clearTimeout(rz); rz = setTimeout(function () { if (!isNarrowNav()) rt.navOpen = false; if (!isNarrowSide()) rt.sideOverlay = false; renderShell(); if (state.ui.view === 'chat') renderSide(); }, 120); });
  window.addEventListener('beforeunload', function () { if (storageOK) saveNow(); });
  setInterval(function () { if (rt.run) { const c = runCtx(); if (c) replaceMsg(c.conv, c.m); } }, 500);
  if (!storageOK) toast('浏览器存储不可用：本次修改只保存在内存中');
}
document.addEventListener('DOMContentLoaded', init);
