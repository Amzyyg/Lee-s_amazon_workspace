'use strict';
/* Lee's Agent v1.0 prototype — asset workspaces: Skills, Skill package, Knowledge Base, Roles, MCP, Models.
   Local-only state; no network; scripts are never executed. */

/* ---------- form helpers ---------- */
function fv(f, n) { const el = f.elements.namedItem(n); return el ? String(el.value || '').trim() : ''; }
function fInput(name, label, value, attrs, hint) {
  const id = 'f_' + name;
  return '<div class="field"><label for="' + id + '">' + label + '</label><input class="input" id="' + id + '" name="' + name + '" value="' + esc(value == null ? '' : value) + '" ' + (attrs || '') + '>' +
    (hint ? '<p class="hint">' + hint + '</p>' : '') + '<p class="err" data-err="' + name + '"></p></div>';
}
function fText(name, label, value, rows, attrs, hint) {
  const id = 'f_' + name;
  return '<div class="field"><label for="' + id + '">' + label + '</label><textarea class="textarea" id="' + id + '" name="' + name + '" rows="' + (rows || 3) + '" ' + (attrs || '') + '>' + esc(value || '') + '</textarea>' +
    (hint ? '<p class="hint">' + hint + '</p>' : '') + '<p class="err" data-err="' + name + '"></p></div>';
}
function fSelect(name, label, opts, value, hint) {
  const id = 'f_' + name;
  return '<div class="field"><label for="' + id + '">' + label + '</label><select class="select" id="' + id + '" name="' + name + '">' +
    opts.map(function (o) { return '<option value="' + esc(o[0]) + '"' + (String(o[0]) === String(value) ? ' selected' : '') + '>' + esc(o[1]) + '</option>'; }).join('') + '</select>' +
    (hint ? '<p class="hint">' + hint + '</p>' : '') + '<p class="err" data-err="' + name + '"></p></div>';
}
function stat(lb, vl, small, ft) {
  return '<div class="stat"><div class="lb">' + lb + '</div><div class="vl">' + vl + (small ? '<small>' + small + '</small>' : '') + '</div><div class="ft">' + ft + '</div></div>';
}
function hasCreds(s) { return /(api[_-]?key|token|secret|password|passwd|authorization|bearer)\s*[=:]/i.test(s) || /\/\/[^\/\s@]+:[^\/\s@]+@/.test(s); }

/* ============================================================ SKILLS */
function metaOf(s) { return { name: s.name, desc: s.desc, cat: s.cat, triggers: s.triggers }; }
function hasUnpublished(s) {
  if (!s.published) return true;
  return JSON.stringify(s.files) !== JSON.stringify(s.published.files) || JSON.stringify(metaOf(s)) !== JSON.stringify(s.published.meta);
}
function monthStart() { const d = new Date(); d.setDate(1); d.setHours(0, 0, 0, 0); return d.getTime(); }
function skillMetrics() {
  const ms = monthStart(), runs = state.skillRuns.filter(function (r) { return r.at >= ms; });
  const c = { completed: 0, failed: 0, timeout: 0, cancelled: 0, running: 0 };
  runs.forEach(function (r) { c[r.status] = (c[r.status] || 0) + 1; });
  const denom = c.completed + c.failed + c.timeout;
  return { total: runs.length, completed: c.completed, failed: c.failed, timeout: c.timeout, cancelled: c.cancelled, running: c.running, denom: denom,
    rate: denom ? c.completed / denom * 100 : null, retries: runs.filter(function (r) { return r.attempts > 1; }).length };
}
function skillMonthRuns(id) { const ms = monthStart(); return state.skillRuns.filter(function (r) { return r.skillId === id && r.at >= ms; }).length; }
function initials(s) { const m = s.slug.split('-'); return ((m[0] || '')[0] + ((m[1] || '')[0] || '')).toUpperCase(); }

function renderSkills() {
  const v = $('#view-skills');
  const en = enabledSkills().length, tot = state.skills.length, drafts = state.skills.filter(function (s) { return !s.published; }).length;
  const mt = skillMetrics(), f = rt.skillFilter;
  v.innerHTML = assetTopbar('Skills', '已启用 ' + en + ' / 总数 ' + tot + ' · 启用为持久设置',
    '<button type="button" class="btn primary sm" data-action="new-skill">' + icon('plus', 'sm') + '新建 Skill</button>') +
    '<div class="asset-scroll"><div class="asset-inner"><div class="stat-grid">' +
    stat('已启用', en, '/ ' + tot, '草稿 ' + drafts + ' 个（未发布不可启用）') +
    stat('Skill 总数', tot, '个', '已发布 ' + (tot - drafts) + ' · 草稿 ' + drafts) +
    stat('本月执行', mt.total, '次', '唯一执行记录；重试 ' + mt.retries + ' 次未重复计数') +
    stat('执行成功率', mt.rate == null ? '—' : mt.rate.toFixed(1), mt.rate == null ? '' : '%', '完成 ' + mt.completed + ' / ' + mt.denom + '；取消 ' + mt.cancelled + ' · 运行中 ' + mt.running + ' 另计') +
    '</div><details class="metric-note"><summary>' + icon('info', 'sm') + '指标口径（本地演示记录，非生产统计）</summary><ul>' +
    '<li>数据来源：本原型的本地执行记录（初始示例记录 + 你在本页触发的模拟运行）。</li>' +
    '<li>列出、浏览、匹配评估都不计为调用；只有进入执行的 Skill 才生成一条执行记录。</li>' +
    '<li>同一次执行内的重试只计 1 次。</li>' +
    '<li>成功率 = 完成 ÷（完成 + 失败 + 超时）；用户取消与运行中不计入分母，单独列出。</li>' +
    '<li>「完成」只表示执行流程结束，不代表业务结论正确。</li></ul></details>' +
    '<div class="toolbar"><div class="search">' + icon('search', 'sm') + '<input id="skillSearch" type="search" placeholder="搜索名称 / 标识 / 触发词" aria-label="搜索 Skills" value="' + esc(f.q) + '"></div>' +
    '<div class="seg" role="group" aria-label="按分类筛选">' + ['全部'].concat(SKILL_CATS).map(function (c) {
      return '<button type="button" data-action="skill-cat" data-id="' + esc(c) + '" aria-pressed="' + (f.cat === c) + '">' + esc(c) + '</button>';
    }).join('') + '</div>' +
    '<label><span class="sr-only">按状态筛选</span><select id="skillStatus" class="select" style="width:auto;height:32px"><option value="all">全部状态</option><option value="on">已启用</option><option value="off">已停用</option><option value="draft">草稿 / 有未发布修改</option></select></label></div>' +
    '<div class="grid-cards" id="skillGrid"></div></div></div>';
  $('#skillStatus').value = f.status;
  renderSkillGrid();
}
function renderSkillGrid() {
  const f = rt.skillFilter, q = f.q.toLowerCase();
  const list = state.skills.filter(function (s) {
    if (f.cat !== '全部' && s.cat !== f.cat) return false;
    if (f.status === 'on' && !s.enabled) return false;
    if (f.status === 'off' && s.enabled) return false;
    if (f.status === 'draft' && !hasUnpublished(s)) return false;
    if (q && (s.name + ' ' + s.slug + ' ' + s.desc + ' ' + s.triggers.join(' ')).toLowerCase().indexOf(q) < 0) return false;
    return true;
  });
  $('#skillGrid').innerHTML = list.length ? list.map(skillCard).join('') : '<div class="empty" style="grid-column:1/-1">没有匹配的 Skill，换个关键词或筛选条件试试。</div>';
}
function permText(p) {
  p = p || {};
  const t = [p.scripts ? '脚本执行' : '', p.dbWrite ? '数据写入' : '', p.paid ? '付费调用' : ''].filter(Boolean);
  return t.length ? '声明需要：' + t.join('、') + ' · 未授权（启用不授予，原型不执行）' : '无额外权限声明';
}
function skillCard(s) {
  const pub = s.published, dirty = hasUnpublished(s);
  return '<article class="a-card' + (s.enabled ? '' : ' off') + '" aria-label="' + esc(s.name) + '">' +
    '<div class="a-top"><span class="a-ico" aria-hidden="true">' + esc(initials(s)) + '</span><div class="a-ttl"><b>' + esc(s.name) + '</b><code>' + esc(s.slug) + '</code></div>' +
    sw('skill-enable', s.id, s.enabled, '启用 ' + s.name, !pub, !pub ? ' title="草稿未发布，不可启用"' : '') + '</div>' +
    '<div class="a-desc">' + esc(s.desc) + '</div>' +
    '<div class="a-tags"><span class="tag">' + esc(s.cat) + '</span>' + s.triggers.slice(0, 4).map(function (t) { return '<span class="tag info">' + esc(t) + '</span>'; }).join('') + '</div>' +
    '<div class="perm-line">' + esc(permText(s.perms)) + '</div>' +
    '<div class="a-foot"><span class="tag ' + (pub ? '' : 'warn') + '">' + (pub ? 'v' + esc(pub.version) : '草稿 · 未发布') + '</span>' + (pub && dirty ? '<span class="tag warn">有未发布修改</span>' : '') +
    '<span>本月执行 <b class="mono">' + skillMonthRuns(s.id) + '</b></span><span class="sp"></span>' +
    '<button type="button" class="btn sm" data-action="open-skill" data-id="' + esc(s.id) + '">' + icon('folder', 'sm') + '打开包</button></div></article>';
}
function skillForm(s) {
  return fInput('name', '名称', s ? s.name : '', 'maxlength="30" required') +
    (s ? '' : fInput('slug', '标识（小写字母、数字、连字符）', '', 'maxlength="40" placeholder="例如 daily-refund-check" autocomplete="off"', '用作包目录名与 SKILL.md 中的 name')) +
    fSelect('cat', '分类', SKILL_CATS.map(function (c) { return [c, c]; }), s ? s.cat : SKILL_CATS[0]) +
    fText('desc', '说明', s ? s.desc : '', 3, 'maxlength="200"') +
    fInput('triggers', '触发词（逗号分隔）', s ? s.triggers.join('，') : '', 'maxlength="120" placeholder="例如：退款，退款率"', '已启用时按触发词自动匹配；「昨天 / 昨日」权重较低') +
    (s ? '' : '<div class="field"><span class="lb">权限声明（仅声明，不授予）</span>' +
      '<label class="check-row"><input type="checkbox" name="pScripts">需要脚本执行</label><label class="check-row"><input type="checkbox" name="pDb">需要数据写入</label><label class="check-row"><input type="checkbox" name="pPaid">需要付费调用</label>' +
      '<p class="hint">声明会写入 SKILL.md；启用 Skill 不会授予这些权限，原型也不会执行脚本。</p></div>');
}
function parseTriggers(t) { return t.split(/[,，、;；\s]+/).map(function (x) { return x.trim().toLowerCase(); }).filter(Boolean).slice(0, 12); }
function newSkillDialog() {
  openDialog({ title: '新建 Skill（草稿）', body: '<p class="fine">Skill 是「提示词 + 脚本 + 说明」组成的包。新建后进入包工作区编辑，发布版本后才能启用。</p>' + skillForm(null),
    actions: [{ label: '取消', value: 'close' }, { label: '创建草稿', value: 'ok', kind: 'primary', submit: true }],
    onAction: function (val, f) {
      const name = fv(f, 'name'), slug = fv(f, 'slug'), desc = fv(f, 'desc'), trig = parseTriggers(fv(f, 'triggers'));
      if (!name) { setErr(f, 'name', '请填写名称'); return false; } setErr(f, 'name', '');
      if (!/^[a-z][a-z0-9-]{2,39}$/.test(slug)) { setErr(f, 'slug', '3–40 位，小写字母开头，只含小写字母、数字和连字符'); return false; }
      if (state.skills.some(function (s) { return s.slug === slug; })) { setErr(f, 'slug', '该标识已存在'); return false; } setErr(f, 'slug', '');
      if (!desc) { setErr(f, 'desc', '请填写说明'); return false; } setErr(f, 'desc', '');
      if (!trig.length) { setErr(f, 'triggers', '至少填写一个触发词'); return false; }
      const perms = { scripts: f.elements.namedItem('pScripts').checked, dbWrite: f.elements.namedItem('pDb').checked, paid: f.elements.namedItem('pPaid').checked };
      const sk = { id: uid('sk'), slug: slug, name: name, cat: fv(f, 'cat'), route: null, desc: desc, triggers: trig, perms: perms, enabled: false, published: null, versions: [], updatedAt: Date.now() };
      sk.files = skillFilesFor(sk);
      state.skills.push(sk); save();
      state.ui.skillId = sk.id; state.ui.skillFile = 'SKILL.md'; rt.pkg = null;
      setView('skill-pkg'); toast('已创建草稿「' + name + '」；发布版本后才能启用');
    } });
}
function openSkill(id) {
  guardLeave(function () { state.ui.skillId = id; state.ui.skillFile = 'SKILL.md'; rt.pkg = null; setView('skill-pkg'); });
}

/* ---------- Skill package workspace ---------- */
function mdInline(s) { return s.replace(/`([^`]+)`/g, '<code>$1</code>').replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>'); }
function mdRender(text) {
  const lines = text.replace(/\r/g, '').split('\n');
  let out = '', i = 0, list = null, para = [];
  const flushP = function () { if (para.length) { out += '<p>' + mdInline(esc(para.join(' '))) + '</p>'; para = []; } };
  const flushL = function () { if (list) { out += '</' + list + '>'; list = null; } };
  if (lines[0] === '---') {
    const end = lines.indexOf('---', 1);
    if (end > 0) { out += '<p class="fine">元数据（frontmatter）</p><pre><code>' + esc(lines.slice(1, end).join('\n')) + '</code></pre>'; i = end + 1; }
  }
  for (; i < lines.length; i++) {
    const l = lines[i];
    if (/^```/.test(l)) {
      flushP(); flushL(); const buf = []; i++;
      while (i < lines.length && !/^```/.test(lines[i])) { buf.push(lines[i]); i++; }
      out += '<pre><code>' + esc(buf.join('\n')) + '</code></pre>'; continue;
    }
    let m;
    if ((m = /^(#{1,3})\s+(.*)$/.exec(l))) { flushP(); flushL(); const n = m[1].length; out += '<h' + n + '>' + mdInline(esc(m[2])) + '</h' + n + '>'; continue; }
    if ((m = /^\s*[-*]\s+(.*)$/.exec(l))) { flushP(); if (list !== 'ul') { flushL(); out += '<ul>'; list = 'ul'; } out += '<li>' + mdInline(esc(m[1])) + '</li>'; continue; }
    if ((m = /^\s*\d+\.\s+(.*)$/.exec(l))) { flushP(); if (list !== 'ol') { flushL(); out += '<ol>'; list = 'ol'; } out += '<li>' + mdInline(esc(m[1])) + '</li>'; continue; }
    if (!l.trim()) { flushP(); flushL(); continue; }
    flushL(); para.push(l.trim());
  }
  flushP(); flushL();
  return out || '<p class="fine">（空文件）</p>';
}
function srcView(text) { return '<pre class="src-view"><code>' + text.split('\n').map(function (l) { return '<span class="ln">' + (esc(l) || ' ') + '</span>'; }).join('') + '</code></pre>'; }
function previewHtml(path, text) {
  if (/\.md$/i.test(path)) return mdRender(text);
  if (/\.mmd$/i.test(path)) {
    const nodes = []; const re = /([A-Za-z0-9_]+)\s*[\[\{\(]+([^\]\}\)]+)[\]\}\)]+/g; let m;
    while ((m = re.exec(text)) && nodes.length < 30) { if (!nodes.some(function (n) { return n[0] === m[1]; })) nodes.push([m[1], m[2]]); }
    return '<div class="banner info" style="margin-bottom:10px">' + icon('info') + '<span>Mermaid 源码预览：原型不渲染图形、不校验语法。下方节点列表由源码文本直接提取，会随编辑实时变化。</span></div>' +
      (nodes.length ? '<p class="fine">提取到 ' + nodes.length + ' 个节点</p><ul>' + nodes.map(function (n) { return '<li><code>' + esc(n[0]) + '</code> ' + esc(n[1]) + '</li>'; }).join('') + '</ul>' : '<p class="fine">未提取到节点。</p>') + srcView(text);
  }
  if (/\.py$/i.test(path)) return '<div class="banner" style="margin-bottom:10px">' + icon('alert') + '<span>脚本只作为文件展示，原型从不执行；启用 Skill 也不会授予脚本执行权限。</span></div>' + srcView(text);
  return srcView(text);
}
function pkgTreeHtml(s, path) {
  const root = [], dirs = {};
  s.files.forEach(function (f) { const i = f.path.lastIndexOf('/'); if (i < 0) root.push(f); else { const d = f.path.slice(0, i); (dirs[d] = dirs[d] || []).push(f); } });
  const fileBtn = function (f) {
    const sel = f.path === path;
    return '<button type="button" class="tree-file' + (sel ? ' sel' : '') + '" data-action="pkg-file" data-id="' + esc(f.path) + '"' + (sel ? ' aria-current="true"' : '') + '>' + icon('file', 'sm') +
      '<span>' + esc(f.path.slice(f.path.lastIndexOf('/') + 1)) + '</span>' + (sel && rt.pkg && rt.pkg.dirty ? '<i class="d" aria-label="未保存"></i>' : '') + '</button>';
  };
  root.sort(function (a, b) { return a.path === 'SKILL.md' ? -1 : b.path === 'SKILL.md' ? 1 : a.path.localeCompare(b.path); });
  return root.map(fileBtn).join('') + Object.keys(dirs).sort().map(function (d) {
    return '<div class="tree-dir">' + icon('folder', 'sm') + esc(d) + '/</div>' + dirs[d].sort(function (a, b) { return a.path.localeCompare(b.path); }).map(fileBtn).join('');
  }).join('');
}
function renderPkg() {
  const v = $('#view-skill-pkg'), s = getSkill(state.ui.skillId);
  if (!s) { v.innerHTML = assetTopbar('Skill 包', '', '') + '<div class="asset-inner"><div class="empty">未找到该 Skill。</div></div>'; return; }
  let path = state.ui.skillFile;
  if (!s.files.some(function (f) { return f.path === path; })) path = s.files[0] ? s.files[0].path : null;
  state.ui.skillFile = path;
  if (!rt.pkg || rt.pkg.skillId !== s.id || rt.pkg.path !== path) {
    const f = s.files.find(function (x) { return x.path === path; });
    rt.pkg = { skillId: s.id, path: path, text: f ? f.content : '', saved: f ? f.content : '', dirty: false };
  }
  const pub = s.published, unpub = hasUnpublished(s), isSkillMd = path === 'SKILL.md';
  v.innerHTML = '<header class="topbar"><button type="button" class="icon-btn only-narrow" data-action="open-nav" aria-label="打开导航">' + icon('menu') + '</button>' +
    '<button type="button" class="btn ghost sm" data-action="go" data-view="skills" aria-label="返回 Skills" title="返回 Skills">' + icon('left', 'sm') + '<span class="hide-sm">Skills</span></button>' +
    '<div class="tb-title"><h1>' + esc(s.name) + '</h1><span class="tb-sub"><code>' + esc(s.slug) + '</code> · ' + (pub ? '已发布 v' + esc(pub.version) : '草稿（未发布）') + (pub && unpub ? ' · 有未发布修改' : '') + '</span></div>' +
    '<div class="tb-actions"><label class="switch-lbl"><span class="hide-sm">' + (s.enabled ? '已启用' : (pub ? '已停用' : '未发布')) + '</span>' + sw('skill-enable', s.id, s.enabled, '启用 ' + s.name, !pub) + '</label>' +
    '<button type="button" class="btn sm" data-action="skill-meta" data-id="' + esc(s.id) + '" aria-label="编辑 Skill 包信息" title="编辑 Skill 包信息">' + icon('edit', 'sm') + '<span class="hide-sm">包信息</span></button>' +
    '<button type="button" class="btn sm" data-action="skill-versions" data-id="' + esc(s.id) + '" aria-label="查看 Skill 版本历史" title="查看 Skill 版本历史">' + icon('history', 'sm') + '<span class="hide-sm">版本</span> ' + s.versions.length + '</button>' +
    '<button type="button" class="btn primary sm" data-action="skill-publish" data-id="' + esc(s.id) + '">发布版本</button></div></header>' +
    '<div class="pkg">' +
    '<nav class="pkg-tree" aria-label="包文件"><div class="tree-h"><b>文件</b><button type="button" class="icon-btn" data-action="pkg-new-file" aria-label="新建文件" title="新建文件">' + icon('plus', 'sm') + '</button></div>' +
    pkgTreeHtml(s, path) +
    '<div class="tree-h" style="gap:6px;padding-top:6px"><button type="button" class="btn xs" data-action="pkg-rename"' + (isSkillMd ? ' disabled title="SKILL.md 是必需的入口文件，不能重命名"' : '') + '>重命名</button>' +
    '<button type="button" class="btn xs danger" data-action="pkg-delete"' + (isSkillMd ? ' disabled title="SKILL.md 是必需的入口文件，不能删除"' : '') + '>删除</button></div>' +
    '<div class="pkg-meta"><div class="kv"><span>分类</span><b>' + esc(s.cat) + '</b></div><div class="kv"><span>触发词</span><span>' + esc(s.triggers.join('、')) + '</span></div>' +
    '<div class="kv"><span>权限</span><span>' + esc(permText(s.perms)) + '</span></div><div class="kv"><span>最近保存</span><span>' + fmtDT(s.updatedAt) + '</span></div>' +
    '<p class="fine" style="margin:6px 0 0">编辑与保存只影响草稿；对话使用的是已发布版本' + (pub ? '（v' + esc(pub.version) + '）' : '（尚无）') + '。</p></div></nav>' +
    '<section class="pkg-pane" aria-label="编辑器"><div class="pane-h"><span class="fn">' + esc(path || '') + '</span><span class="dirty-dot" id="pkgDirtyDot" title="未保存的修改"' + (rt.pkg.dirty ? '' : ' hidden') + '></span><span class="sp"></span>' +
    '<button type="button" class="btn xs" data-action="pkg-revert" id="pkgRevert"' + (rt.pkg.dirty ? '' : ' disabled') + '>放弃修改</button>' +
    '<button type="button" class="btn xs primary" data-action="pkg-save" id="pkgSave"' + (rt.pkg.dirty ? '' : ' disabled') + '>保存草稿</button></div>' +
    '<label class="sr-only" for="pkgEditor">编辑 ' + esc(path || '') + '</label><textarea id="pkgEditor" class="editor" spellcheck="false">' + esc(rt.pkg.text) + '</textarea></section>' +
    '<section class="pkg-pane preview-pane" aria-label="预览"><div class="pane-h"><b>预览</b><span class="fine">' + (/\.md$/i.test(path) ? 'Markdown（安全渲染）' : /\.mmd$/i.test(path) ? 'Mermaid 源码' : /\.py$/i.test(path) ? '脚本源码 · 不执行' : '源码') + '</span></div>' +
    '<div class="preview" id="pkgPreview">' + previewHtml(path || '', rt.pkg.text) + '</div></section></div>';
}
function pkgSyncDirtyUi() {
  const d = !!(rt.pkg && rt.pkg.dirty);
  const dot = $('#pkgDirtyDot'); if (dot) dot.hidden = !d;
  const sv = $('#pkgSave'); if (sv) sv.disabled = !d;
  const rv = $('#pkgRevert'); if (rv) rv.disabled = !d;
  const sel = $('#view-skill-pkg .tree-file.sel');
  if (sel) { const i = sel.querySelector('.d'); if (d && !i) sel.insertAdjacentHTML('beforeend', '<i class="d" aria-label="未保存"></i>'); if (!d && i) i.remove(); }
}
function pkgSaveBuffer(silent) {
  if (!rt.pkg) return;
  const s = getSkill(rt.pkg.skillId); if (!s) return;
  const f = s.files.find(function (x) { return x.path === rt.pkg.path; }); if (!f) return;
  f.content = rt.pkg.text; rt.pkg.saved = rt.pkg.text; rt.pkg.dirty = false; s.updatedAt = Date.now(); save();
  if (!silent) { keepFocus(renderPkg); toast('已保存草稿（未发布，对话仍使用已发布版本）'); }
}
let pkgPrevTimer = null;
function pkgEditorInput(el) {
  if (!rt.pkg) return;
  rt.pkg.text = el.value; rt.pkg.dirty = el.value !== rt.pkg.saved; pkgSyncDirtyUi();
  clearTimeout(pkgPrevTimer);
  pkgPrevTimer = setTimeout(function () { const p = $('#pkgPreview'); if (p && rt.pkg) p.innerHTML = previewHtml(rt.pkg.path, rt.pkg.text); }, 160);
}
function validPath(p) { return /^(?:[A-Za-z0-9_-]+\/){0,3}[A-Za-z0-9_.-]+\.(md|mmd|py|txt|json|yaml|yml)$/.test(p) && p.indexOf('..') < 0 && p.length <= 80; }
function fileTemplate(p) {
  if (/\.md$/i.test(p)) return '# 新文档\n\n在这里写说明。\n';
  if (/\.mmd$/i.test(p)) return 'flowchart TD\n  A[开始] --> B[结束]\n';
  if (/\.py$/i.test(p)) return '"""Displayed only. The prototype never executes scripts."""\n';
  return '';
}
function pkgNewFile() {
  const s = getSkill(state.ui.skillId); if (!s) return;
  guardLeave(function () {
    openDialog({ title: '新建文件', body: fInput('path', '文件路径', 'guides/new-guide.md', 'maxlength="80" data-select="1"', '允许 .md / .mmd / .py / .txt / .json / .yaml；最多 3 级目录，例如 references/terms.md'),
      actions: [{ label: '取消', value: 'close' }, { label: '创建', value: 'ok', kind: 'primary', submit: true }],
      onAction: function (val, f) {
        const p = fv(f, 'path');
        if (!validPath(p)) { setErr(f, 'path', '路径格式不合法'); return false; }
        if (s.files.some(function (x) { return x.path === p; })) { setErr(f, 'path', '该文件已存在'); return false; }
        s.files.push({ path: p, content: fileTemplate(p) }); s.updatedAt = Date.now(); save();
        state.ui.skillFile = p; rt.pkg = null; renderPkg(); toast('已新建文件 ' + p + '（草稿）');
      } });
  });
}
function pkgRename() {
  const s = getSkill(state.ui.skillId); if (!s || !rt.pkg || rt.pkg.path === 'SKILL.md') return;
  guardLeave(function () {
    const old = state.ui.skillFile;
    openDialog({ title: '重命名文件', body: fInput('path', '新路径', old, 'maxlength="80" data-select="1"'),
      actions: [{ label: '取消', value: 'close' }, { label: '重命名', value: 'ok', kind: 'primary', submit: true }],
      onAction: function (val, f) {
        const p = fv(f, 'path');
        if (p === old) return;
        if (!validPath(p) || p === 'SKILL.md') { setErr(f, 'path', '路径格式不合法'); return false; }
        if (s.files.some(function (x) { return x.path === p; })) { setErr(f, 'path', '已存在同名文件'); return false; }
        const file = s.files.find(function (x) { return x.path === old; }); if (!file) return;
        file.path = p; s.updatedAt = Date.now(); save(); state.ui.skillFile = p; rt.pkg = null; renderPkg(); toast('已重命名为 ' + p);
      } });
  });
}
function pkgDelete() {
  const s = getSkill(state.ui.skillId); if (!s || !rt.pkg || rt.pkg.path === 'SKILL.md') return;
  const p = rt.pkg.path;
  confirmDialog('删除文件', '<p>从草稿中删除 <code>' + esc(p) + '</code>？' + (rt.pkg.dirty ? '该文件未保存的修改也会丢弃。' : '') + '</p><p class="fine">已发布版本不受影响，可在「版本」中恢复。</p>', '删除', function () {
    s.files = s.files.filter(function (x) { return x.path !== p; }); s.updatedAt = Date.now(); save();
    state.ui.skillFile = 'SKILL.md'; rt.pkg = null; renderPkg(); toast('已删除 ' + p + '（草稿）');
  }, true);
}
function bumpPatch(v) { const p = (v || '0.0.0').split('.').map(Number); return p[0] + '.' + p[1] + '.' + (p[2] + 1); }
function cmpVer(a, b) { const x = a.split('.').map(Number), y = b.split('.').map(Number); for (let i = 0; i < 3; i++) { if (x[i] !== y[i]) return x[i] - y[i]; } return 0; }
function skillPublish(s) {
  guardLeave(function () {
    if (s.published && !hasUnpublished(s)) {
      openDialog({ title: '无需发布', body: '<p>当前草稿与已发布的 v' + esc(s.published.version) + ' 完全相同，没有可发布的修改。</p>' }); return;
    }
    const sug = s.published ? bumpPatch(s.published.version) : '0.1.0';
    openDialog({ title: '发布新版本', body: '<p class="fine">发布会把当前草稿（' + s.files.length + ' 个文件 + 包信息）保存为不可变的版本快照。发布不会改变启用状态（当前：' + (s.enabled ? '已启用' : '未启用') + '），也不会授予任何权限。</p>' +
      fInput('ver', '版本号', sug, 'maxlength="12" data-select="1"', s.published ? '必须大于当前 v' + esc(s.published.version) : '首个版本') +
      fText('note', '变更说明', '', 3, 'maxlength="200" placeholder="例如：补充 FR 缺数据时的提示"'),
      actions: [{ label: '取消', value: 'close' }, { label: '发布', value: 'ok', kind: 'primary', submit: true }],
      onAction: function (val, f) {
        const ver = fv(f, 'ver');
        if (!/^\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(ver)) { setErr(f, 'ver', '请使用 主.次.修订 格式，例如 1.2.3'); return false; }
        if (s.published && cmpVer(ver, s.published.version) <= 0) { setErr(f, 'ver', '版本号必须大于 ' + s.published.version); return false; }
        const now = Date.now(), snap = { version: ver, at: now, files: clone(s.files), meta: clone(metaOf(s)) };
        s.published = snap; s.versions.unshift({ version: ver, at: now, note: fv(f, 'note') || '（无说明）', files: clone(s.files), meta: clone(metaOf(s)) });
        s.updatedAt = now; save(); keepFocus(renderPkg); renderCounts();
        toast('已发布 v' + ver + '；启用状态保持「' + (s.enabled ? '已启用' : '未启用') + '」');
      } });
  });
}
function skillVersions(s) {
  guardLeave(function () {
    openDialog({ title: '版本历史 · ' + s.name, wide: true, body: s.versions.length ?
      '<p class="fine">版本是不可变快照。「恢复为草稿」只替换当前草稿，不会发布、不会改变启用状态。</p><div class="tbl-card"><table class="tbl"><thead><tr><th>版本</th><th>发布时间</th><th>说明</th><th class="r">文件</th><th></th></tr></thead><tbody>' +
      s.versions.map(function (v, i) {
        return '<tr><td class="num">v' + esc(v.version) + (s.published && s.published.version === v.version ? ' <span class="tag ok">当前发布</span>' : '') + '</td><td class="num">' + esc(fmtDate(v.at)) + '</td><td style="white-space:normal">' + esc(v.note) + '</td><td class="num r">' + v.files.length + '</td>' +
          '<td><button type="button" class="btn xs" data-dlg-val="restore:' + i + '">恢复为草稿</button></td></tr>';
      }).join('') + '</tbody></table></div>' : '<div class="empty">尚无发布版本。</div>',
      onAction: function (val) {
        if (val.indexOf('restore:') !== 0) return;
        const ver = s.versions[Number(val.split(':')[1])]; if (!ver) return;
        confirmDialog('恢复为草稿', '<p>用 v' + esc(ver.version) + ' 的文件' + (ver.meta ? '与包信息' : '') + '替换当前草稿？当前草稿中未发布的修改会被覆盖。</p>', '恢复', function () {
          s.files = clone(ver.files); if (ver.meta) { s.name = ver.meta.name; s.desc = ver.meta.desc; s.cat = ver.meta.cat; s.triggers = ver.meta.triggers.slice(); }
          s.updatedAt = Date.now(); state.ui.skillFile = 'SKILL.md'; rt.pkg = null; save(); renderPkg(); toast('已将 v' + ver.version + ' 恢复为草稿（未发布）');
        });
      } });
  });
}
function skillMetaDialog(s) {
  openDialog({ title: '包信息 · ' + s.name, body: '<p class="fine">修改包信息只影响草稿；发布后才会用于匹配与对话。</p>' + skillForm(s),
    actions: [{ label: '取消', value: 'close' }, { label: '保存草稿', value: 'ok', kind: 'primary', submit: true }],
    onAction: function (val, f) {
      const name = fv(f, 'name'), desc = fv(f, 'desc'), trig = parseTriggers(fv(f, 'triggers'));
      if (!name) { setErr(f, 'name', '请填写名称'); return false; }
      if (!desc) { setErr(f, 'desc', '请填写说明'); return false; }
      if (!trig.length) { setErr(f, 'triggers', '至少填写一个触发词'); return false; }
      s.name = name; s.desc = desc; s.cat = fv(f, 'cat'); s.triggers = trig; s.updatedAt = Date.now(); save();
      keepFocus(renderPkg); renderCounts(); toast('包信息已保存为草稿');
    } });
}

/* ============================================================ KNOWLEDGE BASE */
const DOC_ST = { ready: ['ok', '已索引（模拟）'], pending: ['', '待索引'], indexing: ['accent', '索引中'], stale: ['warn', '需重建'], failed: ['bad', '失败'] };
const EMB_ST = { ready: ['ok', '就绪（模拟）'], 'needs-rebuild': ['warn', '需要重建'], indexing: ['accent', '模拟索引中'], failed: ['bad', '重建失败'], unconfigured: ['', '未配置'] };
function libName(id) { const l = state.kb.libraries.find(function (x) { return x.id === id; }); return l ? l.name : '未分配'; }
function embBanner() {
  const e = state.kb.embedding, cfg = embedModel(e.modelId), idx = e.indexed ? embedModel(e.indexed.modelId) : null;
  const go = '<button type="button" class="btn xs" data-action="kb-tab" data-tab="embedding">向量配置</button>';
  if (e.state === 'ready') return '<div class="banner info">' + icon('info') + '<span>向量索引：就绪（模拟）· ' + esc(idx ? idx.name : '—') + ' · ' + (e.indexed ? e.indexed.dim : '—') + ' 维 · 最近重建 ' + (e.indexed ? fmtDT(e.indexed.at) : '—') + '。本原型不生成真实向量。</span></div>';
  if (e.state === 'needs-rebuild') return '<div class="banner">' + icon('alert') + '<span>当前配置 ' + esc(cfg ? cfg.name + '（' + cfg.dim + ' 维）' : '未选择') + ' 与索引所用 ' + esc(idx ? idx.name + '（' + e.indexed.dim + ' 维）' : '无') + ' 不一致，需要重建。重建前检索预览停用，避免混用不同维度。' + (e.lastError ? ' ' + esc(e.lastError) : '') + '</span>' + go + '</div>';
  if (e.state === 'indexing') return '<div class="banner info">' + icon('clock') + '<span>模拟索引中 ' + e.progress + '%（本地进度，不处理文件内容）</span>' + go + '</div>';
  if (e.state === 'failed') return '<div class="banner">' + icon('alert') + '<span>模拟重建失败：' + esc(e.lastError) + '</span>' + go + '</div>';
  return '<div class="banner">' + icon('alert') + '<span>尚未配置向量模型。</span>' + go + '</div>';
}
function renderKb() {
  const v = $('#view-kb'), k = state.kb, tab = state.ui.kbTab || 'docs';
  const cnt = function (st) { return k.docs.filter(function (d) { return d.status === st; }).length; };
  const conf = k.memories.filter(function (m) { return m.status === 'confirmed'; }).length;
  const tabs = [['docs', '文档库', k.docs.length], ['products', '产品卡片', k.products.length], ['memory', '长期记忆', k.memories.length], ['embedding', '向量配置', ''], ['retrieve', '检索预览', '']];
  v.innerHTML = assetTopbar('知识库', enabledLibs().length + '/' + k.libraries.length + ' 个库已启用 · ' + k.docs.length + ' 个文档 · 示例数据',
    '<label class="switch-lbl"><span class="hide-sm">对话中使用知识库</span>' + sw('kb-master', '', state.prefs.kbOn, '对话中使用知识库（持久）') + '</label>') +
    '<div class="asset-scroll"><div class="asset-inner"><div class="stat-grid">' +
    stat('知识库', enabledLibs().length, '/ ' + k.libraries.length, '已启用 / 总数') +
    stat('文档', k.docs.length, '份', '已索引 ' + cnt('ready') + ' · 待处理 ' + (cnt('pending') + cnt('stale')) + ' · 失败 ' + cnt('failed')) +
    stat('产品卡片', k.products.length, '张', '结构化产品资料，属于知识库') +
    stat('长期记忆', conf, '条已确认', '待确认 ' + (k.memories.length - conf) + ' 条（确认前不生效）') +
    '</div>' + embBanner() +
    '<div class="tabbar" role="tablist" aria-label="知识库分类" style="margin-top:14px">' + tabs.map(function (t) {
      return '<button type="button" role="tab" id="kbtab-' + t[0] + '" data-action="kb-tab" data-tab="' + t[0] + '" aria-selected="' + (tab === t[0]) + '" aria-controls="kbPanel" tabindex="' + (tab === t[0] ? 0 : -1) + '">' + t[1] + (t[2] !== '' ? '<span class="cnt">' + t[2] + '</span>' : '') + '</button>';
    }).join('') + '</div><div id="kbPanel" role="tabpanel" aria-labelledby="kbtab-' + tab + '">' +
    ({ docs: kbDocsPanel, products: kbProductsPanel, memory: kbMemoryPanel, embedding: kbEmbPanel, retrieve: kbRetrievePanel }[tab] || kbDocsPanel)() + '</div></div></div>';
  if (tab === 'docs') { renderDocTable(); bindDrop(); }
}
function kbDocsPanel() {
  const k = state.kb, f = rt.docFilter;
  return '<div class="sec-h"><h2>知识库</h2><p>启用状态为持久设置，与输入框中的知识库面板同步</p><div class="r"><button type="button" class="btn sm" data-action="new-lib">' + icon('plus', 'sm') + '新建知识库</button></div></div>' +
    '<div class="grid-cards">' + k.libraries.map(function (l) {
      const docs = k.docs.filter(function (d) { return d.libId === l.id; }), ready = docs.filter(function (d) { return d.status === 'ready'; }).length;
      return '<article class="a-card' + (l.enabled ? '' : ' off') + '"><div class="a-top"><span class="a-ico" aria-hidden="true">' + icon('db') + '</span><div class="a-ttl"><b>' + esc(l.name) + '</b><code>' + docs.length + ' 个文档 · 已索引 ' + ready + '</code></div>' + sw('lib-enable', l.id, l.enabled, '启用知识库 ' + l.name) + '</div>' +
        '<div class="a-desc">' + esc(l.desc || '—') + '</div><div class="prog" aria-hidden="true"><i style="width:' + (docs.length ? Math.round(ready / docs.length * 100) : 0) + '%"></i></div>' +
        '<div class="a-foot"><span>' + (l.enabled ? '对话中可检索' : '已停用，不参与检索') + '</span><span class="sp"></span><button type="button" class="btn xs" data-action="lib-edit" data-id="' + esc(l.id) + '">编辑</button>' +
        '<button type="button" class="btn xs danger" data-action="lib-delete" data-id="' + esc(l.id) + '"' + (docs.length ? ' disabled title="库中还有文档，请先移除文档"' : '') + '>删除</button></div></article>';
    }).join('') + '</div>' +
    '<div class="sec-h"><h2>文档</h2><p>状态均为本地模拟；不解析文件内容</p></div>' +
    '<div class="toolbar"><div class="search">' + icon('search', 'sm') + '<input id="docSearch" type="search" placeholder="搜索文件名" aria-label="搜索文档" value="' + esc(f.q) + '"></div>' +
    '<label><span class="sr-only">按知识库筛选</span><select id="docLib" class="select" style="width:auto;height:32px"><option value="all">全部知识库</option>' + k.libraries.map(function (l) { return '<option value="' + esc(l.id) + '"' + (f.lib === l.id ? ' selected' : '') + '>' + esc(l.name) + '</option>'; }).join('') + '</select></label>' +
    '<label><span class="sr-only">按状态筛选</span><select id="docStatus" class="select" style="width:auto;height:32px"><option value="all">全部状态</option>' + Object.keys(DOC_ST).map(function (s) { return '<option value="' + s + '"' + (f.status === s ? ' selected' : '') + '>' + DOC_ST[s][1] + '</option>'; }).join('') + '</select></label></div>' +
    '<div class="tbl-card" role="region" aria-label="文档列表" tabindex="0"><table class="tbl"><thead><tr><th scope="col">文件名</th><th scope="col">所属库</th><th scope="col">类型</th><th scope="col" class="r">大小</th><th scope="col">状态</th><th scope="col">添加时间</th><th scope="col"><span class="sr-only">操作</span></th></tr></thead><tbody id="docBody"></tbody></table></div>' +
    '<div class="sec-h"><h2>上传</h2><p>仅记录文件元数据</p></div>' +
    '<div class="dropzone" id="kbDrop">' + icon('upload') + '<b>拖拽文件到这里，或 <button type="button" class="link-btn" data-action="kb-pick">选择文件</button></b>' +
    '<span>只记录文件名、类型与大小：不读取内容、不解析 PDF、不生成向量。新文件为「待索引」，需在「向量配置」中点击重建（模拟）。单文件超过 50 MB 记为失败。</span>' +
    '<label class="switch-lbl" style="margin-top:4px">放入 <select id="upLib" class="select" style="width:auto;height:30px">' + k.libraries.map(function (l) { return '<option value="' + esc(l.id) + '">' + esc(l.name) + '</option>'; }).join('') + '</select></label>' +
    '<input type="file" id="kbFile" multiple hidden></div>';
}
function renderDocTable() {
  const body = $('#docBody'); if (!body) return;
  const f = rt.docFilter, q = f.q.toLowerCase();
  const list = state.kb.docs.filter(function (d) {
    return (f.lib === 'all' || d.libId === f.lib) && (f.status === 'all' || d.status === f.status) && (!q || d.name.toLowerCase().indexOf(q) >= 0);
  }).sort(function (a, b) { return b.addedAt - a.addedAt; });
  body.innerHTML = list.length ? list.map(function (d) {
    const st = DOC_ST[d.status] || ['', d.status];
    return '<tr><td><span class="mono" style="font-size:12px">' + esc(d.name) + '</span>' + (d.source === 'upload' ? ' <span class="tag">本地记录</span>' : '') + '</td><td>' + esc(libName(d.libId)) + '</td><td class="num">' + esc(d.type) + '</td><td class="num r">' + fmtSize(d.size) + '</td>' +
      '<td><span class="tag ' + st[0] + '">' + st[1] + '</span></td><td class="num">' + fmtDT(d.addedAt) + '</td><td><button type="button" class="btn xs" data-action="doc-detail" data-id="' + esc(d.id) + '" aria-label="查看 ' + esc(d.name) + ' 详情">详情</button></td></tr>';
  }).join('') : '<tr><td colspan="7" class="t-mute" style="text-align:center;padding:18px">没有匹配的文档</td></tr>';
}
function bindDrop() {
  const dz = $('#kbDrop'); if (!dz) return;
  ['dragenter', 'dragover'].forEach(function (ev) { dz.addEventListener(ev, function (e) { e.preventDefault(); dz.classList.add('over'); }); });
  ['dragleave', 'drop'].forEach(function (ev) { dz.addEventListener(ev, function (e) { e.preventDefault(); dz.classList.remove('over'); }); });
  dz.addEventListener('drop', function (e) { addUploads(Array.prototype.slice.call((e.dataTransfer && e.dataTransfer.files) || [])); });
}
function addUploads(files) {
  if (!files.length) return;
  const lib = ($('#upLib') && $('#upLib').value) || (state.kb.libraries[0] && state.kb.libraries[0].id);
  if (!lib) { toast('请先新建一个知识库'); return; }
  files.slice(0, 20).forEach(function (f) {
    const ext = (f.name.split('.').pop() || '').toUpperCase().slice(0, 6) || '—';
    const big = f.size > 50 * 1048576;
    state.kb.docs.push({ id: uid('d'), libId: lib, name: f.name, type: ext, size: f.size, status: big ? 'failed' : 'pending', addedAt: Date.now(), source: 'upload', excerpt: '', error: big ? '超过原型限制 50 MB（仅检查了文件大小）' : '' });
  });
  save(); keepFocus(renderKb);
  toast('已记录 ' + Math.min(files.length, 20) + ' 个文件的元数据（未读取内容）');
}
function docDetail(id) {
  const d = state.kb.docs.find(function (x) { return x.id === id; }); if (!d) return;
  const st = DOC_ST[d.status] || ['', d.status];
  const expl = { ready: '本地模拟已标记为已索引；没有生成真实向量。', pending: '等待在「向量配置」中点击重建（模拟）。', indexing: '正在进行本地模拟索引。', stale: '向量配置已变更，需要重建后才能用于检索预览。', failed: d.error || '模拟失败。' }[d.status];
  openInspector(d.name,
    '<div class="kv"><span>所属库</span><span><label class="sr-only" for="inspDocLib">移动到知识库</label><select id="inspDocLib" class="select" data-doc="' + esc(d.id) + '" style="height:28px;width:auto">' + state.kb.libraries.map(function (l) { return '<option value="' + esc(l.id) + '"' + (l.id === d.libId ? ' selected' : '') + '>' + esc(l.name) + '</option>'; }).join('') + '</select></span></div>' +
    '<div class="kv"><span>类型</span><b class="mono">' + esc(d.type) + '</b></div><div class="kv"><span>大小</span><b class="mono">' + fmtSize(d.size) + '</b></div>' +
    '<div class="kv"><span>添加时间</span><b class="mono">' + fmtDate(d.addedAt) + '</b></div><div class="kv"><span>来源</span><span>' + (d.source === 'upload' ? '本地上传记录（仅元数据）' : '初始示例') + '</span></div>' +
    '<div class="kv"><span>状态</span><span class="tag ' + st[0] + '">' + st[1] + '</span></div><p class="fine">' + esc(expl) + '</p>' +
    '<div class="sec-h" style="margin:14px 0 6px"><h2 style="font-size:13px">内容片段</h2></div>' +
    (d.excerpt ? '<div class="card"><p style="margin:0">' + esc(d.excerpt) + '</p><p class="fine" style="margin:6px 0 0">预置示例文本，不是从文件解析得到的。</p></div>' : '<div class="empty">原型未读取该文件内容。</div>'),
    '<button type="button" class="btn danger sm" data-action="doc-delete" data-id="' + esc(d.id) + '">' + icon('trash', 'sm') + '删除文档</button><button type="button" class="btn sm" data-action="close-insp">关闭</button>');
}
function libDialog(l) {
  openDialog({ title: l ? '编辑知识库' : '新建知识库', body: fInput('name', '名称', l ? l.name : '', 'maxlength="24"') + fText('desc', '说明', l ? l.desc : '', 2, 'maxlength="80"'),
    actions: [{ label: '取消', value: 'close' }, { label: '保存', value: 'ok', kind: 'primary', submit: true }],
    onAction: function (val, f) {
      const name = fv(f, 'name'); if (!name) { setErr(f, 'name', '请填写名称'); return false; }
      if (state.kb.libraries.some(function (x) { return x.name === name && x !== l; })) { setErr(f, 'name', '已有同名知识库'); return false; }
      if (l) { l.name = name; l.desc = fv(f, 'desc'); } else state.kb.libraries.push({ id: uid('lib'), name: name, desc: fv(f, 'desc'), enabled: true });
      save(); keepFocus(renderKb); renderCounts(); toast(l ? '已保存' : '已新建知识库「' + name + '」（已启用）');
    } });
}
function kbProductsPanel() {
  return '<div class="banner info">' + icon('box') + '<span>产品卡片是知识库中的结构化资料。开启知识库时可被引用；原型中仅用于示例引用和关键词检索预览。</span></div>' +
    '<div class="sec-h"><h2>产品卡片</h2><p>' + state.kb.products.length + ' 张</p><div class="r"><button type="button" class="btn sm primary" data-action="prod-add">' + icon('plus', 'sm') + '新增卡片</button></div></div>' +
    (state.kb.products.length ? '<div class="grid-cards">' + state.kb.products.map(function (p) {
      return '<article class="a-card"><div class="a-top"><span class="a-ico" aria-hidden="true">' + icon('box') + '</span><div class="a-ttl"><b>' + esc(p.name) + '</b><code>' + esc(p.sku) + '</code></div><span class="tag">' + esc(p.market) + '</span></div>' +
        '<div class="kv"><span>售价</span><b class="mono">' + (p.price ? esc(p.price) + ' ' + esc(p.currency) : '—') + '</b></div><div class="a-desc">' + esc(p.notes || '—') + '</div>' +
        '<div class="a-foot"><span class="sp"></span><button type="button" class="btn xs" data-action="prod-edit" data-id="' + esc(p.id) + '">编辑</button><button type="button" class="btn xs danger" data-action="prod-delete" data-id="' + esc(p.id) + '">删除</button></div></article>';
    }).join('') + '</div>' : '<div class="empty">还没有产品卡片。</div>');
}
function prodDialog(p) {
  openDialog({ title: p ? '编辑产品卡片' : '新增产品卡片', body:
    '<div class="row2">' + fInput('sku', 'SKU', p ? p.sku : '', 'maxlength="30" autocomplete="off"') + fInput('name', '名称', p ? p.name : '', 'maxlength="40"') + '</div>' +
    '<div class="row2">' + fSelect('market', '站点', ['UK', 'DE', 'FR', 'IT', 'ES', 'US'].map(function (x) { return [x, x]; }), p ? p.market : 'UK') +
    '<div class="row2">' + fInput('price', '售价', p ? p.price : '', 'inputmode="decimal" maxlength="10"') + fSelect('currency', '币种', [['GBP', 'GBP'], ['EUR', 'EUR'], ['USD', 'USD']], p ? p.currency : 'GBP') + '</div></div>' +
    fText('notes', '卖点 / 备注', p ? p.notes : '', 3, 'maxlength="200"'),
    actions: [{ label: '取消', value: 'close' }, { label: '保存', value: 'ok', kind: 'primary', submit: true }],
    onAction: function (val, f) {
      const sku = fv(f, 'sku').toUpperCase(), name = fv(f, 'name'), price = fv(f, 'price');
      if (!/^[A-Z0-9-]{2,30}$/.test(sku)) { setErr(f, 'sku', '2–30 位字母、数字或连字符'); return false; }
      if (state.kb.products.some(function (x) { return x.sku === sku && x !== p; })) { setErr(f, 'sku', '该 SKU 已存在'); return false; } setErr(f, 'sku', '');
      if (!name) { setErr(f, 'name', '请填写名称'); return false; } setErr(f, 'name', '');
      if (price && !/^\d{1,6}(\.\d{1,2})?$/.test(price)) { setErr(f, 'price', '请输入数字，最多两位小数'); return false; }
      const rec = { sku: sku, name: name, market: fv(f, 'market'), price: price, currency: fv(f, 'currency'), notes: fv(f, 'notes') };
      if (p) Object.assign(p, rec); else state.kb.products.push(Object.assign({ id: uid('p') }, rec));
      save(); keepFocus(renderKb); toast(p ? '产品卡片已更新' : '已新增产品卡片');
    } });
}
function kbMemoryPanel() {
  return '<div class="banner">' + icon('memory') + '<span>长期记忆只在<b>人工确认</b>后生效；系统不会从对话中自动学习写入。待确认或修改后的记忆不会被检索或引用。</span></div>' +
    '<div class="sec-h"><h2>长期记忆</h2><p>已确认 ' + state.kb.memories.filter(function (m) { return m.status === 'confirmed'; }).length + ' · 待确认 ' + state.kb.memories.filter(function (m) { return m.status !== 'confirmed'; }).length + '</p><div class="r"><button type="button" class="btn sm primary" data-action="mem-add">' + icon('plus', 'sm') + '添加记忆</button></div></div>' +
    (state.kb.memories.length ? '<div class="mem-list">' + state.kb.memories.map(function (m) {
      const ok = m.status === 'confirmed';
      return '<div class="mem-item"><span class="tag ' + (ok ? 'ok' : 'warn') + '">' + (ok ? '已确认' : '待确认') + '</span><div class="tx"><p>' + esc(m.text) + '</p><span>' + esc(m.scope) + ' · ' + esc(m.source || '') + ' · 创建 ' + fmtDT(m.createdAt) + (ok ? ' · 确认 ' + fmtDT(m.confirmedAt) : '') + '</span></div>' +
        '<div class="acts">' + (ok ? '' : '<button type="button" class="btn xs primary" data-action="mem-confirm" data-id="' + esc(m.id) + '">确认</button>') +
        '<button type="button" class="btn xs" data-action="mem-edit" data-id="' + esc(m.id) + '">编辑</button><button type="button" class="btn xs danger" data-action="mem-delete" data-id="' + esc(m.id) + '">删除</button></div></div>';
    }).join('') + '</div>' : '<div class="empty">还没有长期记忆。</div>');
}
function memDialog(m) {
  openDialog({ title: m ? '编辑长期记忆' : '添加长期记忆', body: (m && m.status === 'confirmed' ? '<p class="fine">修改已确认的记忆后，需要重新确认才会生效。</p>' : '<p class="fine">新增的记忆为「待确认」，确认后才会生效。</p>') +
    fText('text', '记忆内容', m ? m.text : '', 3, 'maxlength="300"') +
    fSelect('scope', '适用范围', [['全局', '全局'], ['站点 · UK', '站点 · UK'], ['站点 · DE', '站点 · DE'], ['产品', '产品']], m ? m.scope : '全局') +
    fInput('source', '来源说明', m ? m.source : '用户手动添加', 'maxlength="60"'),
    actions: [{ label: '取消', value: 'close' }, { label: '保存为待确认', value: 'ok', kind: 'primary', submit: true }],
    onAction: function (val, f) {
      const text = fv(f, 'text'); if (!text) { setErr(f, 'text', '请填写内容'); return false; }
      if (m) {
        const changed = text !== m.text || fv(f, 'scope') !== m.scope;
        m.text = text; m.scope = fv(f, 'scope'); m.source = fv(f, 'source');
        if (changed) { m.status = 'pending'; m.confirmedAt = null; }
      } else state.kb.memories.unshift({ id: uid('mem'), text: text, scope: fv(f, 'scope'), source: fv(f, 'source'), status: 'pending', createdAt: Date.now(), confirmedAt: null });
      save(); keepFocus(renderKb); toast(m ? '已保存' + (m.status === 'pending' ? '，需重新确认' : '') : '已添加，待确认后生效');
    } });
}
function kbEmbPanel() {
  const e = state.kb.embedding, chans = state.channels.filter(function (c) { return c.kind === 'embedding'; });
  const d = rt.embDraft || { channelId: e.channelId, modelId: e.modelId };
  if (!chans.some(function (c) { return c.id === d.channelId; })) d.channelId = chans[0] ? chans[0].id : '';
  const models = state.embedModels.filter(function (m) { return m.channelId === d.channelId; });
  if (!models.some(function (m) { return m.id === d.modelId; })) d.modelId = models[0] ? models[0].id : '';
  rt.embDraft = d;
  const dm = embedModel(d.modelId), cfg = embedModel(e.modelId), idx = e.indexed ? embedModel(e.indexed.modelId) : null;
  const pending = d.modelId !== e.modelId;
  const st = EMB_ST[e.state] || ['', e.state];
  return '<div class="cfg-grid">' +
    '<div class="card"><div class="card-h">' + icon('model', 'sm') + '<b>向量模型配置</b></div>' +
    '<div class="field"><label for="embChannel">渠道</label><select id="embChannel" class="select"' + (chans.length ? '' : ' disabled') + '>' + (chans.length ? chans.map(function (c) { return '<option value="' + esc(c.id) + '"' + (c.id === d.channelId ? ' selected' : '') + '>' + esc(c.name) + '</option>'; }).join('') : '<option>无向量渠道</option>') + '</select></div>' +
    '<div class="field"><label for="embModel">模型</label><select id="embModel" class="select"' + (models.length ? '' : ' disabled') + '>' + (models.length ? models.map(function (m) { return '<option value="' + esc(m.id) + '"' + (m.id === d.modelId ? ' selected' : '') + '>' + esc(m.name) + '</option>'; }).join('') : '<option>该渠道无模型</option>') + '</select></div>' +
    '<div class="kv"><span>向量维度</span><b class="mono">' + (dm ? dm.dim : '—') + '</b></div>' +
    '<div class="kv"><span>已应用配置</span><b class="mono">' + esc(cfg ? cfg.name + ' · ' + cfg.dim : '未配置') + '</b></div>' +
    (pending ? '<p class="fine" style="color:var(--warn)">有未应用的选择。应用后若模型或维度不同，索引会标记为需要重建。</p>' : '') +
    '<button type="button" class="btn primary sm" data-action="emb-apply"' + (pending && dm && e.state !== 'indexing' ? '' : ' disabled') + (e.state === 'indexing' ? ' title="索引进行中，不能修改配置"' : '') + '>应用配置</button></div>' +
    '<div class="card"><div class="card-h">' + icon('db', 'sm') + '<b>索引状态</b><span class="tag ' + st[0] + ' r">' + st[1] + '</span></div>' +
    '<div class="kv"><span>索引所用模型</span><b class="mono">' + esc(idx ? idx.name : '—') + '</b></div><div class="kv"><span>索引维度</span><b class="mono">' + (e.indexed ? e.indexed.dim : '—') + '</b></div>' +
    '<div class="kv"><span>最近重建</span><b class="mono">' + (e.indexed ? fmtDate(e.indexed.at) : '—') + '</b></div>' +
    '<div class="prog' + (e.state === 'failed' ? ' bad' : '') + '" style="margin:10px 0 4px" role="progressbar" aria-label="模拟索引进度" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + e.progress + '"><i style="width:' + e.progress + '%"></i></div>' +
    '<p class="fine" style="margin:0 0 10px">' + e.progress + '% · ' + (e.state === 'failed' ? esc(e.lastError) : '进度为本地计时模拟') + '</p>' +
    (e.state === 'indexing' ? '<button type="button" class="btn sm" data-action="emb-cancel">取消重建</button>' :
      '<button type="button" class="btn sm primary" data-action="emb-rebuild"' + (cfg ? '' : ' disabled title="请先配置向量模型"') + '>' + icon('refresh', 'sm') + '重建索引（本地模拟）</button>') + '</div>' +
    '<div class="card"><div class="card-h">' + icon('info', 'sm') + '<b>说明</b></div><ul class="fine" style="margin:0;padding-left:16px">' +
    '<li>不生成真实向量，不调用向量服务；「就绪」只是本地模拟状态。</li><li>更换模型或维度后旧索引不能继续使用，必须重建，避免混合维度。</li>' +
    '<li>顶部演示场景为「工具报错 / 超时」时，重建会在 60% 处失败，用于检查失败状态。</li><li>失败的文档（如超过 50 MB）不会被重建为已索引。</li></ul></div></div>';
}
function embApply() {
  const e = state.kb.embedding, d = rt.embDraft; if (!d || !embedModel(d.modelId) || e.state === 'indexing') return;
  const m = embedModel(d.modelId);
  e.channelId = d.channelId; e.modelId = d.modelId;
  if (!e.indexed || e.indexed.modelId !== m.id || e.indexed.dim !== m.dim) {
    e.state = 'needs-rebuild'; e.lastError = ''; e.progress = 0;
    state.kb.docs.forEach(function (x) { if (x.status === 'ready') x.status = 'stale'; });
    toast('已应用 ' + m.name + '（' + m.dim + ' 维）：索引需要重建');
  } else { e.state = 'ready'; e.progress = 100; toast('配置与现有索引一致'); }
  rt.kbResults = null; save(); keepFocus(renderKb);
}
function embRebuild() {
  const e = state.kb.embedding, m = embedModel(e.modelId); if (!m || e.state === 'indexing') return;
  e.state = 'indexing'; e.progress = 0; e.lastError = '';
  state.kb.docs.forEach(function (x) { if (x.status === 'pending' || x.status === 'stale' || x.status === 'ready') x.status = 'indexing'; });
  const failAt = state.prefs.scenario === 'success' ? null : 60;
  save(); keepFocus(renderKb);
  clearInterval(rt.indexTimer);
  rt.indexTimer = setInterval(function () {
    e.progress = Math.min(100, e.progress + 10);
    if (failAt && e.progress >= failAt) {
      clearInterval(rt.indexTimer); rt.indexTimer = null;
      e.state = 'failed'; e.lastError = '模拟失败：演示场景为「' + (state.prefs.scenario === 'timeout' ? '工具超时' : '工具报错') + '」，可切回「成功」后重试';
      state.kb.docs.forEach(function (x) { if (x.status === 'indexing') x.status = 'stale'; });
    } else if (e.progress >= 100) {
      clearInterval(rt.indexTimer); rt.indexTimer = null;
      e.state = 'ready'; e.indexed = { modelId: m.id, dim: m.dim, at: Date.now() };
      state.kb.docs.forEach(function (x) { if (x.status === 'indexing') x.status = 'ready'; });
      toast('模拟重建完成：' + m.name + '（' + m.dim + ' 维）');
    }
    save();
    if (state.ui.view === 'kb') keepFocus(renderKb);
  }, 260);
}
function embCancel() {
  const e = state.kb.embedding; if (e.state !== 'indexing') return;
  clearInterval(rt.indexTimer); rt.indexTimer = null;
  e.state = 'needs-rebuild'; e.lastError = '上次重建已取消';
  state.kb.docs.forEach(function (x) { if (x.status === 'indexing') x.status = 'stale'; });
  save(); keepFocus(renderKb); toast('已取消模拟重建');
}
function kbRetrievePanel() {
  const e = state.kb.embedding, ready = e.state === 'ready';
  return '<div class="banner info">' + icon('search') + '<span>检索预览是<b>关键词演示，不是向量检索</b>：只在预置示例文本、产品卡片与已确认的长期记忆中做字面匹配，分数 = 命中词数。</span></div>' +
    (ready ? '' : '<div class="banner" style="margin-top:8px">' + icon('alert') + '<span>索引状态为「' + (EMB_ST[e.state] || ['', e.state])[1] + '」，检索预览已停用，避免使用与当前向量配置不一致的索引。</span></div>') +
    '<div class="toolbar" style="margin-top:12px"><div class="search" style="flex:1">' + icon('search', 'sm') + '<input id="kbQuery" type="search" placeholder="例如：净销售额 退款" aria-label="检索预览查询" value="' + esc(rt.kbQuery) + '"' + (ready ? '' : ' disabled') + '></div>' +
    '<button type="button" class="btn primary sm" data-action="kb-search"' + (ready ? '' : ' disabled') + '>检索</button></div><div id="kbResults">' + kbResultsHtml() + '</div>';
}
function kbTerms(q) {
  const terms = [];
  q.toLowerCase().split(/[\s,，。、;；:：!！?？()（）]+/).filter(Boolean).forEach(function (t) {
    if (/[\u4e00-\u9fff]/.test(t) && t.length > 2) { for (let i = 0; i < t.length - 1; i++) terms.push(t.slice(i, i + 2)); }
    else if (t.length >= 2 || /[\u4e00-\u9fff]/.test(t)) terms.push(t);
  });
  return terms.filter(function (t, i) { return terms.indexOf(t) === i; }).slice(0, 20);
}
function highlight(text, terms) {
  const low = text.toLowerCase(), marks = [];
  terms.forEach(function (t) { let i = low.indexOf(t); while (i >= 0) { marks.push([i, i + t.length]); i = low.indexOf(t, i + t.length); } });
  marks.sort(function (a, b) { return a[0] - b[0]; });
  const merged = [];
  marks.forEach(function (m) { const last = merged[merged.length - 1]; if (last && m[0] <= last[1]) last[1] = Math.max(last[1], m[1]); else merged.push(m.slice()); });
  let out = '', pos = 0;
  merged.forEach(function (m) { out += esc(text.slice(pos, m[0])) + '<mark>' + esc(text.slice(m[0], m[1])) + '</mark>'; pos = m[1]; });
  return out + esc(text.slice(pos));
}
function kbSearch() {
  const inp = $('#kbQuery'); const q = inp ? inp.value.trim() : '';
  rt.kbQuery = q;
  if (!q) { rt.kbResults = []; $('#kbResults').innerHTML = kbResultsHtml(); return; }
  const terms = kbTerms(q), res = [];
  const score = function (t) { const l = t.toLowerCase(); return terms.filter(function (x) { return l.indexOf(x) >= 0; }).length; };
  state.kb.docs.forEach(function (d) {
    const lib = state.kb.libraries.find(function (l) { return l.id === d.libId; });
    if (d.status !== 'ready' || !d.excerpt || !lib || !lib.enabled) return;
    const s = score(d.name + ' ' + d.excerpt); if (s) res.push({ kind: '文档', title: d.name, sub: lib.name, text: d.excerpt, s: s });
  });
  state.kb.products.forEach(function (p) { const t = p.sku + ' ' + p.name + ' ' + p.notes; const s = score(t); if (s) res.push({ kind: '产品卡片', title: p.sku + ' · ' + p.name, sub: p.market, text: p.notes || p.name, s: s }); });
  state.kb.memories.forEach(function (m) { if (m.status !== 'confirmed') return; const s = score(m.text); if (s) res.push({ kind: '长期记忆', title: m.scope, sub: '已确认', text: m.text, s: s }); });
  res.sort(function (a, b) { return b.s - a.s; });
  rt.kbResults = res.slice(0, 8); rt.kbTerms = terms;
  $('#kbResults').innerHTML = kbResultsHtml();
}
function kbResultsHtml() {
  if (rt.kbResults == null) return '<p class="fine">输入查询后点击「检索」。已停用的知识库、未索引文档与待确认记忆不会出现在结果中。</p>';
  if (!rt.kbResults.length) return '<div class="empty">没有命中（关键词演示）。</div>';
  return '<p class="fine">命中 ' + rt.kbResults.length + ' 条 · 关键词：' + esc((rt.kbTerms || []).join(' / ')) + '</p>' + rt.kbResults.map(function (r) {
    return '<div class="res-item"><div class="hd"><span class="tag accent">' + esc(r.kind) + '</span><b>' + esc(r.title) + '</b><span class="fine">' + esc(r.sub) + '</span><span class="pill" style="margin-left:auto">命中 ' + r.s + '</span></div><div>' + highlight(r.text, rt.kbTerms || []) + '</div></div>';
  }).join('');
}

/* ============================================================ ROLES */
function renderRoles() {
  const v = $('#view-roles'), d = state.roles.filter(function (r) { return r.canDelegate; }).length;
  v.innerHTML = assetTopbar('角色', state.roles.length + ' 个角色 · 允许委派 ' + d + ' 个', '<button type="button" class="btn primary sm" data-action="role-add">' + icon('plus', 'sm') + '新建角色</button>') +
    '<div class="asset-scroll"><div class="asset-inner"><div class="banner info">' + icon('info') + '<span>角色定义说明、默认模型与可挂载的 Skills。对话中的角色子任务只是执行记录中的演示，原型不运行独立模型。「允许被委派」默认关闭；开启后，销量 / 库存类演示运行会生成一条该角色的子任务记录。</span></div>' +
    (state.roles.length ? '<div class="grid-cards" style="margin-top:14px">' + state.roles.map(function (r) {
      const m = chatModel(r.modelId);
      return '<article class="a-card"><div class="a-top"><span class="a-ico" aria-hidden="true">' + icon('user') + '</span><div class="a-ttl"><b>' + esc(r.name) + '</b><code>' + esc(m ? m.name : '模型已删除') + '</code></div></div>' +
        '<div class="a-desc">' + esc(r.instructions) + '</div><div class="a-tags">' + (r.skillIds.length ? r.skillIds.map(function (id) {
          const s = getSkill(id); if (!s) return '';
          return '<span class="tag ' + (s.enabled && s.published ? 'info' : 'warn') + '">' + esc(s.name) + (s.enabled && s.published ? '' : '（已停用，不可用）') + '</span>';
        }).join('') : '<span class="tag">未挂载 Skill</span>') + '</div>' +
        '<div class="a-foot"><label class="switch-lbl">允许被委派' + sw('role-delegate', r.id, r.canDelegate, '允许委派给 ' + r.name + '（演示）') + '</label><span class="sp"></span>' +
        '<button type="button" class="btn xs" data-action="role-edit" data-id="' + esc(r.id) + '">编辑</button><button type="button" class="btn xs danger" data-action="role-delete" data-id="' + esc(r.id) + '">删除</button></div></article>';
    }).join('') + '</div>' : '<div class="empty" style="margin-top:14px">还没有角色。</div>') + '</div></div>';
}
function roleDialog(r) {
  const pubs = state.skills.filter(function (s) { return s.published; });
  openDialog({ title: r ? '编辑角色' : '新建角色', body:
    fInput('name', '角色名称', r ? r.name : '', 'maxlength="20"') +
    fText('instr', '角色说明 / 指令', r ? r.instructions : '', 4, 'maxlength="400"') +
    fSelect('model', '默认模型', state.chatModels.map(function (m) { return [m.id, m.name + '（' + ((getChannel(m.channelId) || {}).name || '—') + '）']; }), r ? r.modelId : state.defaultChatId, '原型只记录配置，不调用模型') +
    '<div class="field"><span class="lb">挂载 Skills</span>' + pubs.map(function (s) {
      const on = r && r.skillIds.indexOf(s.id) >= 0, usable = s.enabled;
      return '<label class="check-row"><input type="checkbox" name="sk" value="' + esc(s.id) + '"' + (on ? ' checked' : '') + (usable || on ? '' : ' disabled') + '>' + esc(s.name) + (usable ? '' : '<span class="fine">（已停用' + (on ? '，挂载但不可用' : '，启用后才可挂载') + '）</span>') + '</label>';
    }).join('') + '<p class="hint">只能挂载已启用的 Skill；草稿不在列表中。</p></div>' +
    '<label class="check-row"><input type="checkbox" name="deleg"' + (r && r.canDelegate ? ' checked' : '') + '>允许被委派（演示，默认关闭）</label>',
    actions: [{ label: '取消', value: 'close' }, { label: '保存', value: 'ok', kind: 'primary', submit: true }],
    onAction: function (val, f) {
      const name = fv(f, 'name'), instr = fv(f, 'instr');
      if (!name) { setErr(f, 'name', '请填写名称'); return false; }
      if (state.roles.some(function (x) { return x.name === name && x !== r; })) { setErr(f, 'name', '已有同名角色'); return false; } setErr(f, 'name', '');
      if (!instr) { setErr(f, 'instr', '请填写角色说明'); return false; }
      const ids = $$('input[name=sk]:checked', f).map(function (x) { return x.value; });
      const rec = { name: name, instructions: instr, modelId: fv(f, 'model'), skillIds: ids, canDelegate: f.elements.namedItem('deleg').checked };
      if (r) Object.assign(r, rec); else state.roles.push(Object.assign({ id: uid('r') }, rec));
      save(); keepFocus(renderRoles); renderCounts(); toast(r ? '角色已保存' : '已新建角色「' + name + '」');
    } });
}

/* ============================================================ MCP */
function renderMcp() {
  const v = $('#view-mcp'), c = state.mcp.filter(function (m) { return m.configured; }).length;
  v.innerHTML = assetTopbar('MCP 配置', '配置演示 · 未连接 · 已纳入配置 ' + c + ' / ' + state.mcp.length, '<button type="button" class="btn primary sm" data-action="mcp-add">' + icon('plus', 'sm') + '添加 MCP</button>') +
    '<div class="asset-scroll"><div class="asset-inner"><div class="banner">' + icon('alert') + '<span>配置演示：只保存名称、地址与工具声明等非敏感信息。原型不发起任何连接、不读取服务器的工具列表、不接收也不保存密钥。「纳入配置」只表示该条目保留在本地配置中，不代表已连接。</span></div>' +
    (state.mcp.length ? '<div class="grid-cards" style="margin-top:14px">' + state.mcp.map(function (m) {
      return '<article class="a-card' + (m.configured ? '' : ' off') + '"><div class="a-top"><span class="a-ico" aria-hidden="true">' + icon('mcp') + '</span><div class="a-ttl"><b>' + esc(m.name) + '</b><code>' + esc(m.endpoint) + '</code></div>' + sw('mcp-config', m.id, m.configured, '纳入配置 ' + m.name) + '</div>' +
        '<div class="a-tags"><span class="tag">' + esc(m.transport) + '</span><span class="tag">未连接（原型不连接）</span><span class="tag info">声明 ' + m.tools.length + ' 个工具</span></div>' +
        '<div class="perm-line">认证：原型不配置凭据</div>' +
        '<div class="a-foot"><button type="button" class="btn xs" data-action="mcp-tools" data-id="' + esc(m.id) + '">工具声明</button><span class="sp"></span><button type="button" class="btn xs" data-action="mcp-edit" data-id="' + esc(m.id) + '">编辑</button><button type="button" class="btn xs danger" data-action="mcp-delete" data-id="' + esc(m.id) + '">删除</button></div></article>';
    }).join('') + '</div>' : '<div class="empty" style="margin-top:14px">还没有 MCP 配置。</div>') + '</div></div>';
}
function mcpDialog(m) {
  openDialog({ title: m ? '编辑 MCP（配置演示）' : '添加 MCP（配置演示）', body:
    '<p class="fine">请勿填写任何密钥或令牌。保存后状态仍为「未连接」。</p>' +
    fInput('name', '名称', m ? m.name : '', 'maxlength="30"') +
    fSelect('transport', '传输方式', [['stdio', 'stdio'], ['http', 'http'], ['sse', 'sse']], m ? m.transport : 'stdio') +
    fInput('endpoint', '地址 / 命令标识', m ? m.endpoint : '', 'maxlength="120" autocomplete="off" spellcheck="false"', 'http / sse 需以 http:// 或 https:// 开头；stdio 填写命令标识。不得包含凭据。') +
    fText('tools', '工具声明（每行：名称: 说明）', m ? m.tools.map(function (t) { return t.name + ': ' + t.desc; }).join('\n') : 'example.list: 列出示例数据（示例声明）', 5, 'spellcheck="false"', '仅作为本地声明展示，不会从服务器获取或调用'),
    actions: [{ label: '取消', value: 'close' }, { label: '保存配置', value: 'ok', kind: 'primary', submit: true }],
    onAction: function (val, f) {
      const name = fv(f, 'name'), tr = fv(f, 'transport'), ep = fv(f, 'endpoint');
      if (!name) { setErr(f, 'name', '请填写名称'); return false; } setErr(f, 'name', '');
      if (!ep) { setErr(f, 'endpoint', '请填写地址或命令标识'); return false; }
      if (hasCreds(ep)) { setErr(f, 'endpoint', '地址中疑似包含凭据；原型不保存密钥，请移除'); return false; }
      if ((tr === 'http' || tr === 'sse') && !/^https?:\/\/[^\s]+$/.test(ep)) { setErr(f, 'endpoint', 'http / sse 地址需以 http:// 或 https:// 开头'); return false; }
      if (tr === 'stdio' && !/^[\w.\-\/ :]{1,120}$/.test(ep)) { setErr(f, 'endpoint', '命令标识只能包含字母、数字与 . - _ / : 空格'); return false; }
      setErr(f, 'endpoint', '');
      const tools = [], lines = fv(f, 'tools').split('\n').map(function (l) { return l.trim(); }).filter(Boolean);
      for (let i = 0; i < lines.length; i++) {
        const mm = /^([A-Za-z][\w.\-]{0,60})\s*[:：]\s*(.{0,120})$/.exec(lines[i]);
        if (!mm) { setErr(f, 'tools', '第 ' + (i + 1) + ' 行格式应为「名称: 说明」'); return false; }
        if (hasCreds(lines[i])) { setErr(f, 'tools', '第 ' + (i + 1) + ' 行疑似包含凭据'); return false; }
        tools.push({ name: mm[1], desc: mm[2] || '—' });
      }
      const rec = { name: name, transport: tr, endpoint: ep, tools: tools };
      if (m) Object.assign(m, rec); else state.mcp.push(Object.assign({ id: uid('mcp'), configured: true }, rec));
      save(); keepFocus(renderMcp); renderCounts(); toast((m ? '已保存' : '已添加') + '「' + name + '」（未连接）');
    } });
}
function mcpTools(m) {
  openInspector('工具声明 · ' + m.name,
    '<div class="banner" style="margin-bottom:12px">' + icon('alert') + '<span>示例声明：由本地表单录入，未从服务器获取，不可调用。</span></div>' +
    (m.tools.length ? '<div class="tbl-card"><table class="tbl"><thead><tr><th>名称</th><th>说明</th></tr></thead><tbody>' + m.tools.map(function (t) { return '<tr><td class="num">' + esc(t.name) + '</td><td style="white-space:normal">' + esc(t.desc) + '</td></tr>'; }).join('') + '</tbody></table></div>' : '<div class="empty">没有工具声明。</div>') +
    '<div class="kv" style="margin-top:12px"><span>传输</span><b>' + esc(m.transport) + '</b></div><div class="kv"><span>地址</span><b class="mono">' + esc(m.endpoint) + '</b></div><div class="kv"><span>连接状态</span><span>未连接（原型不连接）</span></div>',
    '<button type="button" class="btn sm" data-action="mcp-edit" data-id="' + esc(m.id) + '">编辑声明</button><button type="button" class="btn sm" data-action="close-insp">关闭</button>');
}

/* ============================================================ MODELS */
function renderModels() {
  const v = $('#view-models'), tab = state.ui.modelTab || 'chat';
  v.innerHTML = assetTopbar('模型设置', state.chatModels.length + ' 个对话模型 · ' + state.embedModels.length + ' 个向量模型 · 未连接',
    '<button type="button" class="btn sm" data-action="ch-add" aria-label="添加渠道" title="添加渠道">' + icon('plus', 'sm') + '<span class="hide-sm">添加渠道</span></button><button type="button" class="btn primary sm" data-action="model-add">' + icon('plus', 'sm') + '添加模型</button>') +
    '<div class="asset-scroll"><div class="asset-inner"><div class="tabbar" role="tablist" aria-label="模型类型">' +
    [['chat', '对话模型'], ['embedding', '向量模型（Embedding）']].map(function (t) { return '<button type="button" role="tab" id="mtab-' + t[0] + '" data-action="model-tab" data-tab="' + t[0] + '" aria-selected="' + (tab === t[0]) + '" aria-controls="modelPanel" tabindex="' + (tab === t[0] ? 0 : -1) + '">' + t[1] + '</button>'; }).join('') +
    '</div><div id="modelPanel" role="tabpanel" aria-labelledby="mtab-' + tab + '"><div class="banner info">' + icon('info') + '<span>只保存渠道与模型的非敏感元数据：不配置密钥、不测试连接。价格与延迟未知，显示为「—」。</span></div>' +
    channelsHtml(tab) + (tab === 'chat' ? chatModelsHtml() : embModelsHtml()) + '</div></div></div>';
}
function channelsHtml(kind) {
  const chans = state.channels.filter(function (c) { return c.kind === kind; });
  return '<div class="sec-h"><h2>渠道</h2><p>' + chans.length + ' 个</p></div>' + (chans.length ? '<div class="grid-cards">' + chans.map(function (c) {
    const n = (kind === 'chat' ? state.chatModels : state.embedModels).filter(function (m) { return m.channelId === c.id; }).length;
    return '<article class="a-card"><div class="a-top"><span class="a-ico" aria-hidden="true">' + icon('layers') + '</span><div class="a-ttl"><b>' + esc(c.name) + '</b><code>' + esc(c.protocol || '—') + '</code></div><span class="tag">未连接</span></div>' +
      '<div class="kv"><span>地址</span><b class="mono" style="font-size:12px">' + esc(c.baseUrl || '未填写') + '</b></div><div class="kv"><span>凭据</span><span>原型不配置</span></div><div class="kv"><span>模型</span><b class="mono">' + n + '</b></div>' +
      '<div class="a-foot"><span class="fine">' + esc(c.note || '') + '</span><span class="sp"></span><button type="button" class="btn xs" data-action="ch-edit" data-id="' + esc(c.id) + '">编辑</button>' +
      '<button type="button" class="btn xs danger" data-action="ch-delete" data-id="' + esc(c.id) + '"' + (n ? ' disabled title="渠道下还有模型，请先删除模型"' : '') + '>删除</button></div></article>';
  }).join('') + '</div>' : '<div class="empty">还没有渠道。</div>');
}
function chatModelsHtml() {
  return '<div class="sec-h"><h2>对话模型</h2><p>默认模型用于新对话；「当前」是输入框正在使用的模型</p></div><div class="grid-cards">' + state.chatModels.map(function (m) {
    const isDef = state.defaultChatId === m.id, isCur = state.prefs.modelId === m.id, ch = getChannel(m.channelId);
    const used = state.roles.filter(function (r) { return r.modelId === m.id; }).length;
    const lock = isDef ? '默认模型不能删除' : isCur ? '输入框正在使用' : used ? '被 ' + used + ' 个角色引用' : '';
    return '<article class="a-card"><div class="a-top"><span class="a-ico" aria-hidden="true">' + icon('model') + '</span><div class="a-ttl"><b class="mono">' + esc(m.name) + '</b><code>' + esc(ch ? ch.name : '渠道已删除') + '</code></div>' +
      (isDef ? '<span class="tag ok">默认</span>' : '') + (isCur ? '<span class="tag accent">当前</span>' : '') + '</div>' +
      '<div class="kv"><span>上下文</span><b class="mono">' + fmtK(m.ctx) + '</b></div>' +
      '<div class="kv"><span>思考等级</span><span>' + (m.levels.length ? m.levels.map(function (l) { return LEVEL_LABEL[l]; }).join(' / ') : '不支持') + '</span></div>' +
      '<div class="kv"><span>价格 / 延迟</span><span class="mono">— / —</span></div>' +
      '<div class="a-foot"><button type="button" class="btn xs" data-action="model-default" data-id="' + esc(m.id) + '"' + (isDef ? ' disabled' : '') + '>设为默认</button>' +
      '<button type="button" class="btn xs" data-action="model-current" data-id="' + esc(m.id) + '"' + (isCur || (rt.run) ? ' disabled' : '') + (rt.run ? ' title="本地模拟运行中，暂不能切换"' : '') + '>用于输入框</button><span class="sp"></span>' +
      '<button type="button" class="btn xs" data-action="model-edit" data-id="' + esc(m.id) + '">编辑</button>' +
      '<button type="button" class="btn xs danger" data-action="model-delete" data-id="' + esc(m.id) + '"' + (lock ? ' disabled title="' + esc(lock) + '"' : '') + '>删除</button></div></article>';
  }).join('') + '</div>';
}
function embModelsHtml() {
  const e = state.kb.embedding;
  return '<div class="sec-h"><h2>向量模型</h2><p>知识库只能使用一个向量模型；更换后需重建索引</p></div><div class="grid-cards">' + state.embedModels.map(function (m) {
    const isCfg = e.modelId === m.id, isIdx = e.indexed && e.indexed.modelId === m.id, ch = getChannel(m.channelId);
    return '<article class="a-card"><div class="a-top"><span class="a-ico" aria-hidden="true">' + icon('db') + '</span><div class="a-ttl"><b class="mono">' + esc(m.name) + '</b><code>' + esc(ch ? ch.name : '渠道已删除') + '</code></div>' +
      (isCfg ? '<span class="tag accent">知识库配置</span>' : '') + (isIdx ? '<span class="tag ok">索引使用</span>' : '') + '</div>' +
      '<div class="kv"><span>维度</span><b class="mono">' + m.dim + '</b></div><div class="kv"><span>价格 / 延迟</span><span class="mono">— / —</span></div>' +
      '<div class="a-foot"><button type="button" class="btn xs" data-action="emb-use" data-id="' + esc(m.id) + '"' + (isCfg || e.state === 'indexing' ? ' disabled' : '') + '>用于知识库</button><span class="sp"></span>' +
      '<button type="button" class="btn xs" data-action="emb-edit" data-id="' + esc(m.id) + '">编辑</button>' +
      '<button type="button" class="btn xs danger" data-action="emb-delete" data-id="' + esc(m.id) + '"' + (isCfg || isIdx ? ' disabled title="知识库正在配置或索引使用该模型"' : '') + '>删除</button></div></article>';
  }).join('') + '</div>';
}
function channelDialog(c, kind) {
  openDialog({ title: c ? '编辑渠道' : '添加渠道', body: '<p class="fine">不需要也不保存任何密钥；原型不测试连接。</p>' +
    fInput('name', '渠道名称', c ? c.name : '', 'maxlength="24"') +
    (c ? '<p class="fine">类型：' + (c.kind === 'chat' ? '对话' : '向量') + '</p>' : fSelect('kind', '类型', [['chat', '对话'], ['embedding', '向量（Embedding）']], kind)) +
    fInput('protocol', '协议说明', c ? c.protocol : 'OpenAI 兼容', 'maxlength="30"') +
    fInput('baseUrl', '地址（可选）', c ? c.baseUrl : '', 'maxlength="120" spellcheck="false" autocomplete="off" placeholder="https://example.invalid/v1"', '仅记录，不连接；不得包含凭据') +
    fInput('note', '备注', c ? c.note : '', 'maxlength="40"'),
    actions: [{ label: '取消', value: 'close' }, { label: '保存', value: 'ok', kind: 'primary', submit: true }],
    onAction: function (val, f) {
      const name = fv(f, 'name'), url = fv(f, 'baseUrl');
      if (!name) { setErr(f, 'name', '请填写名称'); return false; } setErr(f, 'name', '');
      if (url && (!/^https?:\/\/[^\s]+$/.test(url) || hasCreds(url))) { setErr(f, 'baseUrl', '需为 http(s) 地址，且不得包含凭据'); return false; }
      const rec = { name: name, protocol: fv(f, 'protocol'), baseUrl: url, note: fv(f, 'note') };
      if (c) Object.assign(c, rec); else state.channels.push(Object.assign({ id: uid('ch'), kind: fv(f, 'kind') }, rec));
      save(); keepFocus(renderModels); renderComposer(); toast(c ? '渠道已保存' : '已添加渠道「' + name + '」（未连接）');
    } });
}
function chatModelDialog(m) {
  const chans = state.channels.filter(function (c) { return c.kind === 'chat'; });
  if (!chans.length) { openDialog({ title: '没有对话渠道', body: '<p>请先添加一个对话渠道。</p>' }); return; }
  openDialog({ title: m ? '编辑对话模型' : '添加对话模型', body:
    fSelect('channel', '渠道', chans.map(function (c) { return [c.id, c.name]; }), m ? m.channelId : chans[0].id) +
    fInput('name', '模型标识', m ? m.name : '', 'maxlength="60" spellcheck="false" autocomplete="off"') +
    fInput('ctx', '上下文上限（tokens）', m ? m.ctx : 32000, 'inputmode="numeric" maxlength="8"') +
    '<div class="field"><span class="lb">支持的思考等级</span>' + ALL_LEVELS.map(function (l) { return '<label class="check-row"><input type="checkbox" name="lv" value="' + l + '"' + (m && m.levels.indexOf(l) >= 0 ? ' checked' : '') + '>' + LEVEL_LABEL[l] + '</label>'; }).join('') + '<p class="hint">全部不勾选表示不支持思考等级，输入框会禁用该选择。</p></div>',
    actions: [{ label: '取消', value: 'close' }, { label: '保存', value: 'ok', kind: 'primary', submit: true }],
    onAction: function (val, f) {
      const name = fv(f, 'name'), ctx = Number(fv(f, 'ctx'));
      if (!/^[\w.\-:\/]{1,60}$/.test(name)) { setErr(f, 'name', '只能包含字母、数字与 . - _ : /'); return false; }
      if (state.chatModels.some(function (x) { return x.name === name && x !== m; })) { setErr(f, 'name', '已存在同名模型'); return false; } setErr(f, 'name', '');
      if (!Number.isInteger(ctx) || ctx < 1000 || ctx > 2000000) { setErr(f, 'ctx', '请输入 1000–2000000 的整数'); return false; }
      const levels = $$('input[name=lv]:checked', f).map(function (x) { return x.value; });
      const rec = { channelId: fv(f, 'channel'), name: name, ctx: ctx, levels: ALL_LEVELS.filter(function (l) { return levels.indexOf(l) >= 0; }) };
      if (m) Object.assign(m, rec); else state.chatModels.push(Object.assign({ id: uid('m'), note: '' }, rec));
      save(); keepFocus(renderModels); renderComposer(); renderCounts(); toast(m ? '模型已保存' : '已添加模型 ' + name);
    } });
}
function embModelDialog(m) {
  const chans = state.channels.filter(function (c) { return c.kind === 'embedding'; });
  if (!chans.length) { openDialog({ title: '没有向量渠道', body: '<p>请先添加一个向量（Embedding）渠道。</p>' }); return; }
  openDialog({ title: m ? '编辑向量模型' : '添加向量模型', body:
    fSelect('channel', '渠道', chans.map(function (c) { return [c.id, c.name]; }), m ? m.channelId : chans[0].id) +
    fInput('name', '模型标识', m ? m.name : '', 'maxlength="60" spellcheck="false" autocomplete="off"') +
    fInput('dim', '向量维度', m ? m.dim : 1024, 'inputmode="numeric" maxlength="5"', m && state.kb.embedding.indexed && state.kb.embedding.indexed.modelId === m.id ? '修改维度会使现有索引需要重建' : ''),
    actions: [{ label: '取消', value: 'close' }, { label: '保存', value: 'ok', kind: 'primary', submit: true }],
    onAction: function (val, f) {
      const name = fv(f, 'name'), dim = Number(fv(f, 'dim'));
      if (!/^[\w.\-:\/]{1,60}$/.test(name)) { setErr(f, 'name', '只能包含字母、数字与 . - _ : /'); return false; }
      if (state.embedModels.some(function (x) { return x.name === name && x !== m; })) { setErr(f, 'name', '已存在同名模型'); return false; } setErr(f, 'name', '');
      if (!Number.isInteger(dim) || dim < 64 || dim > 8192) { setErr(f, 'dim', '请输入 64–8192 的整数'); return false; }
      const rec = { channelId: fv(f, 'channel'), name: name, dim: dim };
      if (m) Object.assign(m, rec); else state.embedModels.push(Object.assign({ id: uid('e') }, rec));
      const e = state.kb.embedding;
      if (m && e.indexed && e.indexed.modelId === m.id && e.indexed.dim !== dim && e.state !== 'indexing') {
        e.state = 'needs-rebuild'; state.kb.docs.forEach(function (x) { if (x.status === 'ready') x.status = 'stale'; });
      }
      rt.embDraft = null; save(); keepFocus(renderModels); toast(m ? '向量模型已保存' : '已添加向量模型 ' + name);
    } });
}

/* ============================================================ dispatch */
function handleAssetClick(a, el) {
  const id = el.dataset.id;
  switch (a) {
    case 'new-skill': newSkillDialog(); return;
    case 'open-skill': openSkill(id); return;
    case 'skill-cat': rt.skillFilter.cat = id; keepFocus(function () { $$('[data-action="skill-cat"]').forEach(function (b) { b.setAttribute('aria-pressed', String(b.dataset.id === id)); }); renderSkillGrid(); }); return;
    case 'skill-meta': { const s = getSkill(id); if (s) skillMetaDialog(s); return; }
    case 'skill-versions': { const s = getSkill(id); if (s) skillVersions(s); return; }
    case 'skill-publish': { const s = getSkill(id); if (s) skillPublish(s); return; }
    case 'pkg-file': if (id === state.ui.skillFile) return; guardLeave(function () { state.ui.skillFile = id; rt.pkg = null; save(); renderPkg(); const b = $$('.tree-file').find(function (x) { return x.dataset.id === id; }); if (b) b.focus(); }); return;
    case 'pkg-new-file': pkgNewFile(); return;
    case 'pkg-rename': pkgRename(); return;
    case 'pkg-delete': pkgDelete(); return;
    case 'pkg-save': pkgSaveBuffer(); return;
    case 'pkg-revert': if (rt.pkg && rt.pkg.dirty) confirmDialog('放弃修改', '<p>放弃 <code>' + esc(rt.pkg.path) + '</code> 中未保存的修改？</p>', '放弃修改', function () { rt.pkg.text = rt.pkg.saved; rt.pkg.dirty = false; renderPkg(); }, true); return;
    case 'kb-tab': state.ui.kbTab = el.dataset.tab; save(); renderKb(); { const t = $('#kbtab-' + el.dataset.tab); if (t) t.focus(); } return;
    case 'new-lib': libDialog(null); return;
    case 'lib-edit': libDialog(state.kb.libraries.find(function (x) { return x.id === id; })); return;
    case 'lib-delete': {
      const l = state.kb.libraries.find(function (x) { return x.id === id; }); if (!l) return;
      confirmDialog('删除知识库', '<p>删除空知识库「' + esc(l.name) + '」？</p>', '删除', function () { state.kb.libraries = state.kb.libraries.filter(function (x) { return x !== l; }); save(); renderKb(); renderCounts(); toast('已删除'); }, true); return;
    }
    case 'doc-detail': docDetail(id); return;
    case 'doc-delete': {
      const d = state.kb.docs.find(function (x) { return x.id === id; }); if (!d) return;
      confirmDialog('删除文档', '<p>从知识库记录中删除「' + esc(d.name) + '」？</p>', '删除', function () { state.kb.docs = state.kb.docs.filter(function (x) { return x !== d; }); save(); closeInspector(); renderKb(); toast('已删除文档记录'); }, true); return;
    }
    case 'kb-pick': { const i = $('#kbFile'); if (i) i.click(); return; }
    case 'prod-add': prodDialog(null); return;
    case 'prod-edit': prodDialog(state.kb.products.find(function (x) { return x.id === id; })); return;
    case 'prod-delete': {
      const p = state.kb.products.find(function (x) { return x.id === id; }); if (!p) return;
      confirmDialog('删除产品卡片', '<p>删除「' + esc(p.sku) + ' · ' + esc(p.name) + '」？</p>', '删除', function () { state.kb.products = state.kb.products.filter(function (x) { return x !== p; }); save(); renderKb(); toast('已删除'); }, true); return;
    }
    case 'mem-add': memDialog(null); return;
    case 'mem-edit': memDialog(state.kb.memories.find(function (x) { return x.id === id; })); return;
    case 'mem-confirm': {
      const m = state.kb.memories.find(function (x) { return x.id === id; }); if (!m) return;
      confirmDialog('确认长期记忆', '<p>确认后，这条记忆将在启用知识库时作为长期记忆参考（原型中只影响检索预览）：</p><div class="card"><p style="margin:0">' + esc(m.text) + '</p></div>', '确认生效', function () { m.status = 'confirmed'; m.confirmedAt = Date.now(); save(); renderKb(); toast('已确认，长期记忆生效'); }); return;
    }
    case 'mem-delete': {
      const m = state.kb.memories.find(function (x) { return x.id === id; }); if (!m) return;
      confirmDialog('删除长期记忆', '<p>删除这条记忆？</p><div class="card"><p style="margin:0">' + esc(m.text) + '</p></div>', '删除', function () { state.kb.memories = state.kb.memories.filter(function (x) { return x !== m; }); save(); renderKb(); toast('已删除'); }, true); return;
    }
    case 'emb-apply': embApply(); return;
    case 'emb-rebuild': embRebuild(); return;
    case 'emb-cancel': embCancel(); return;
    case 'kb-search': kbSearch(); return;
    case 'role-add': roleDialog(null); return;
    case 'role-edit': roleDialog(state.roles.find(function (x) { return x.id === id; })); return;
    case 'role-delete': {
      const r = state.roles.find(function (x) { return x.id === id; }); if (!r) return;
      confirmDialog('删除角色', '<p>删除角色「' + esc(r.name) + '」？历史对话中的子任务记录保持不变。</p>', '删除', function () { state.roles = state.roles.filter(function (x) { return x !== r; }); save(); renderRoles(); renderCounts(); toast('已删除角色'); }, true); return;
    }
    case 'mcp-add': mcpDialog(null); return;
    case 'mcp-edit': { closeInspector(); mcpDialog(state.mcp.find(function (x) { return x.id === id; })); return; }
    case 'mcp-delete': {
      const m = state.mcp.find(function (x) { return x.id === id; }); if (!m) return;
      confirmDialog('删除 MCP 配置', '<p>删除「' + esc(m.name) + '」的本地配置？</p>', '删除', function () { state.mcp = state.mcp.filter(function (x) { return x !== m; }); save(); renderMcp(); renderCounts(); toast('已删除'); }, true); return;
    }
    case 'mcp-tools': { const m = state.mcp.find(function (x) { return x.id === id; }); if (m) mcpTools(m); return; }
    case 'model-tab': state.ui.modelTab = el.dataset.tab; save(); renderModels(); { const t = $('#mtab-' + el.dataset.tab); if (t) t.focus(); } return;
    case 'ch-add': channelDialog(null, state.ui.modelTab === 'embedding' ? 'embedding' : 'chat'); return;
    case 'ch-edit': channelDialog(getChannel(id)); return;
    case 'ch-delete': {
      const c = getChannel(id); if (!c) return;
      confirmDialog('删除渠道', '<p>删除渠道「' + esc(c.name) + '」？</p>', '删除', function () { state.channels = state.channels.filter(function (x) { return x !== c; }); save(); renderModels(); renderComposer(); toast('已删除渠道'); }, true); return;
    }
    case 'model-add': if (state.ui.modelTab === 'embedding') embModelDialog(null); else chatModelDialog(null); return;
    case 'model-edit': chatModelDialog(chatModel(id)); return;
    case 'model-delete': {
      const m = chatModel(id); if (!m) return;
      confirmDialog('删除模型', '<p>删除对话模型 <code>' + esc(m.name) + '</code>？历史回复中的模型标注会显示为原标识。</p>', '删除', function () { state.chatModels = state.chatModels.filter(function (x) { return x !== m; }); save(); renderModels(); renderComposer(); renderCounts(); toast('已删除模型'); }, true); return;
    }
    case 'model-default': state.defaultChatId = id; save(); keepFocus(renderModels); toast('已设为默认：新对话将使用该模型'); return;
    case 'model-current': { const m = chatModel(id); if (!m || rt.run) return; state.prefs.modelId = m.id; state.prefs.channelId = m.channelId; save(); keepFocus(renderModels); renderComposer(); toast('输入框已切换为 ' + m.name); return; }
    case 'emb-use': {
      const m = embedModel(id); if (!m) return;
      rt.embDraft = { channelId: m.channelId, modelId: m.id }; embApply(); keepFocus(renderModels); return;
    }
    case 'emb-edit': embModelDialog(embedModel(id)); return;
    case 'emb-delete': {
      const m = embedModel(id); if (!m) return;
      confirmDialog('删除向量模型', '<p>删除 <code>' + esc(m.name) + '</code>？</p>', '删除', function () { state.embedModels = state.embedModels.filter(function (x) { return x !== m; }); rt.embDraft = null; save(); renderModels(); toast('已删除'); }, true); return;
    }
  }
}
function handleAssetChange(el) {
  const a = el.dataset.action;
  if (a === 'role-delegate') {
    const r = state.roles.find(function (x) { return x.id === el.dataset.id; }); if (!r) return;
    r.canDelegate = el.checked; save(); keepFocus(renderRoles);
    toast(el.checked ? '已允许委派给「' + r.name + '」（仅影响演示子任务记录）' : '已关闭对「' + r.name + '」的委派'); return;
  }
  if (a === 'mcp-config') {
    const m = state.mcp.find(function (x) { return x.id === el.dataset.id; }); if (!m) return;
    m.configured = el.checked; save(); keepFocus(renderMcp); renderCounts();
    toast((el.checked ? '已纳入配置' : '已移出配置') + '「' + m.name + '」（仍未连接）'); return;
  }
  switch (el.id) {
    case 'skillStatus': rt.skillFilter.status = el.value; renderSkillGrid(); return;
    case 'docLib': rt.docFilter.lib = el.value; renderDocTable(); return;
    case 'docStatus': rt.docFilter.status = el.value; renderDocTable(); return;
    case 'embChannel': rt.embDraft = { channelId: el.value, modelId: '' }; keepFocus(renderKb); return;
    case 'embModel': rt.embDraft = { channelId: (rt.embDraft || {}).channelId || state.kb.embedding.channelId, modelId: el.value }; keepFocus(renderKb); return;
    case 'kbFile': addUploads(Array.prototype.slice.call(el.files || [])); el.value = ''; return;
    case 'inspDocLib': {
      const d = state.kb.docs.find(function (x) { return x.id === el.dataset.doc; }); if (!d) return;
      d.libId = el.value; save(); if (state.ui.view === 'kb') renderKb(); toast('已移动到「' + libName(d.libId) + '」'); return;
    }
  }
}
function handleAssetInput(el) {
  if (el.id === 'skillSearch') { rt.skillFilter.q = el.value; renderSkillGrid(); return; }
  if (el.id === 'docSearch') { rt.docFilter.q = el.value; renderDocTable(); return; }
  if (el.id === 'pkgEditor') { pkgEditorInput(el); return; }
  if (el.id === 'kbQuery') { rt.kbQuery = el.value; }
}
document.addEventListener('keydown', function (e) {
  if (e.target && e.target.id === 'kbQuery' && e.key === 'Enter') { e.preventDefault(); kbSearch(); }
  if (e.target && e.target.id === 'pkgEditor' && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); if (rt.pkg && rt.pkg.dirty) pkgSaveBuffer(); }
});
window.addEventListener('dragover', function (e) { e.preventDefault(); });
window.addEventListener('drop', function (e) { if (!e.target.closest || !e.target.closest('#kbDrop')) e.preventDefault(); });
