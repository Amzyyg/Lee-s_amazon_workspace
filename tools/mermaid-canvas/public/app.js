const $ = id => document.getElementById(id);
const source = $('source');
const state = { token: '', readOnly: false, tree: [], current: null, base: '', revision: '', selectedFolder: '', saving: false, navigating: false, conflict: false, focus: false, maxBytes: 262144 };
const dirty = () => !!state.current && source.value !== state.base;
const storage = {
  get(key) { try { return localStorage.getItem(`mermaid-canvas:${key}`); } catch { return null; } },
  set(key, value) { try { localStorage.setItem(`mermaid-canvas:${key}`, value); } catch {} },
};
let noticeTimer;
function notice(message, error = false) {
  clearTimeout(noticeTimer);
  $('notice').textContent = message;
  $('notice').classList.toggle('error', error);
  $('notice').hidden = !message;
  if (message && !error) noticeTimer = setTimeout(() => { $('notice').hidden = true; }, 4200);
}
function status() {
  const label = $('save-status');
  label.textContent = state.readOnly ? '只读' : state.saving ? '保存中…' : state.conflict ? '版本冲突' : dirty() ? '未保存' : state.current ? '已保存 · 本地文件' : '选择画布';
  label.className = `save-status${state.conflict ? ' error' : dirty() ? ' dirty' : ''}`;
  $('save').disabled = !dirty() || state.saving || state.conflict;
  $('conflict').hidden = !state.conflict;
  $('edit-toggle').disabled = state.readOnly || !state.current;
  $('download').disabled = !state.current;
  document.title = `${dirty() ? '● ' : ''}${state.current ? state.current.split('/').at(-1).slice(0, -4) : '画布'} · Mermaid${state.readOnly ? ' 只读' : ' 本地'}`;
}
async function api(route, { method = 'GET', body, headers = {} } = {}) {
  const response = await fetch(route, { method, cache: 'no-store', signal: AbortSignal.timeout(8000), headers: { ...(body ? { 'Content-Type': 'application/json', 'X-Canvas-Token': state.token } : {}), ...headers }, body: body ? JSON.stringify(body) : undefined });
  if (response.status === 304) return null;
  if (response.status === 401) { location.replace('/login'); throw new Error('登录已失效，请重新登录。'); }
  const value = await response.json();
  if (!response.ok) { const error = new Error(value.error ?? '请求失败'); error.status = response.status; throw error; }
  return value;
}
const run = fn => async event => { try { await fn(event); } catch (error) { notice(error.message, true); } };
$('logout').onclick = run(async () => { await api('/api/logout', { method: 'POST', body: {} }); location.replace('/login'); });
const folderOf = file => file.includes('/') ? file.slice(0, file.lastIndexOf('/')) : '';
const flatten = entries => entries.flatMap(entry => entry.type === 'folder' ? [entry, ...flatten(entry.children)] : [entry]);
const openFolders = new Map();
let treeSignature = '';
function renderTree() {
  for (const details of $('tree').querySelectorAll('details')) openFolders.set(details.dataset.path, details.open);
  const fragment = document.createDocumentFragment();
  const add = (entries, parent) => {
    for (const entry of entries) {
      if (entry.type === 'folder') {
        const details = document.createElement('details');
        details.className = 'tree-folder'; details.dataset.path = entry.path;
        details.open = openFolders.get(entry.path) ?? true;
        const summary = document.createElement('summary');
        summary.textContent = entry.name; summary.dataset.folder = entry.path;
        summary.addEventListener('click', () => { state.selectedFolder = entry.path; highlightTree(); });
        details.append(summary);
        const children = document.createElement('div'); children.className = 'folder-children';
        add(entry.children, children); details.append(children); parent.append(details);
      } else {
        const button = document.createElement('button');
        button.className = 'canvas-link'; button.textContent = entry.name; button.dataset.path = entry.path;
        button.title = entry.path;
        button.addEventListener('click', run(() => openCanvas(entry.path)));
        parent.append(button);
      }
    }
  };
  add(state.tree, fragment);
  $('tree').replaceChildren(fragment);
  if (!state.tree.length) { const p = document.createElement('p'); p.className = 'muted'; p.textContent = '还没有文件。新建一张开始吧。'; $('tree').append(p); }
  $('canvas-count').textContent = flatten(state.tree).filter(e => e.type === 'canvas').length;
  highlightTree();
}
function highlightTree() {
  $('root-folder').classList.toggle('selected', !state.selectedFolder);
  for (const button of $('tree').querySelectorAll('.canvas-link')) {
    const active = button.dataset.path === state.current;
    button.classList.toggle('active', active);
    if (active) button.setAttribute('aria-current', 'page'); else button.removeAttribute('aria-current');
  }
  for (const summary of $('tree').querySelectorAll('summary')) summary.classList.toggle('selected', summary.dataset.folder === state.selectedFolder);
}
async function loadTree() {
  const { entries } = await api('/api/tree');
  const signature = JSON.stringify(entries);
  state.tree = entries;
  if (signature !== treeSignature) { treeSignature = signature; renderTree(); }
}

let leaveResolver;
function canLeave() {
  if (!dirty()) return Promise.resolve(true);
  if (leaveResolver) return Promise.resolve(false);
  $('leave-dialog').showModal();
  return new Promise(resolve => { leaveResolver = resolve; });
}
function resolveLeave(value) { $('leave-dialog').close(); const resolve = leaveResolver; leaveResolver = null; resolve?.(value); }
$('leave-cancel').onclick = () => resolveLeave(false);
$('leave-discard').onclick = () => resolveLeave(true);
$('leave-save').onclick = run(async () => { const saved = await saveCanvas(); if (saved) resolveLeave(true); });
$('leave-dialog').addEventListener('cancel', event => { event.preventDefault(); resolveLeave(false); });

async function openCanvas(file, { skipGuard = false } = {}) {
  if (state.navigating || state.saving || (file === state.current && !skipGuard)) return;
  state.navigating = true;
  try {
    if (!skipGuard && !(await canLeave())) return;
    const canvas = await api(`/api/canvas?path=${encodeURIComponent(file)}`);
    applyCanvas(canvas, true);
    storage.set('lastFile', file);
    history.replaceState(null, '', `#${encodeURIComponent(file)}`);
    if (matchMedia('(max-width:680px)').matches) document.body.classList.add('sidebar-hidden');
  } finally { state.navigating = false; }
}
function applyCanvas(canvas, newFile = false) {
  if (newFile) {
    scene.replaceChildren(); diagramSize = null;
    $('render-error').hidden = true;
  }
  state.current = canvas.path; state.base = canvas.content; state.revision = canvas.revision;
  state.conflict = false; state.selectedFolder = folderOf(canvas.path); source.value = canvas.content;
  $('canvas-title').textContent = canvas.path.split('/').at(-1).slice(0, -4);
  $('breadcrumb').textContent = `画布库 / ${folderOf(canvas.path).replaceAll('/', ' / ') || '根目录'}`;
  $('empty-state').hidden = true;
  status(); highlightTree(); requestRender(newFile || !diagramSize);
}
async function saveCanvas() {
  if (state.readOnly) return false;
  if (!state.current || state.saving) return false;
  if (!dirty()) return true;
  if (state.conflict) { notice('文件版本已变化。请载入磁盘版本或另存草稿。', true); return false; }
  const file = state.current, text = source.value;
  if (new TextEncoder().encode(text).length > state.maxBytes) { notice('单张画布不得超过 256 KB。请拆分为多张。', true); return false; }
  state.saving = true; status();
  try {
    const saved = await api('/api/canvas', { method: 'PUT', body: { path: file, content: text, revision: state.revision } });
    if (state.current === file) { state.base = text; state.revision = saved.revision; }
    notice('已保存到本地 .mmd 文件。');
    return true;
  } catch (error) {
    if (error.status === 409) state.conflict = true;
    notice(error.message, true); return false;
  } finally { state.saving = false; status(); }
}

// Only one diagram is mounted; render jobs are serialized and stale requests skipped.
let mermaidPromise;
async function renderer() {
  if (!mermaidPromise) mermaidPromise = import('/vendor/mermaid/mermaid.esm.min.mjs').then(({ default: mermaid }) => {
    const palette = Object.fromEntries(Array.from({ length: 12 }, (_, i) => [[`cScale${i}`, '#f2f2f2'], [`cScaleLabel${i}`, '#222222'], [`cScaleInv${i}`, '#aaaaaa'], [`cScalePeer${i}`, '#e5e5e5']]).flat());
    mermaid.initialize({
      startOnLoad: false, securityLevel: 'strict', suppressErrorRendering: true, htmlLabels: false,
      maxTextSize: 100000, maxEdges: 500, theme: 'neutral',
      secure: ['securityLevel', 'startOnLoad', 'maxTextSize', 'maxEdges', 'suppressErrorRendering', 'secure', 'htmlLabels'],
      fontFamily: 'Segoe UI, Microsoft YaHei, sans-serif',
      themeVariables: { ...palette, mainBkg: '#eeeeee', primaryColor: '#f5f5f5', primaryTextColor: '#222222', primaryBorderColor: '#aaaaaa', secondaryColor: '#f5f5f5', tertiaryColor: '#ffffff', lineColor: '#999999', fontSize: '16px', fontFamily: 'Segoe UI, Microsoft YaHei, sans-serif' },
      flowchart: { htmlLabels: false, useMaxWidth: false, curve: 'basis', nodeSpacing: 36, rankSpacing: 48, padding: 18 },
      mindmap: { useMaxWidth: false, padding: 18 },
    });
    return mermaid;
  }).catch(error => { mermaidPromise = null; throw error; });
  return mermaidPromise;
}
let generation = 0, renderChain = Promise.resolve(), renderTimer;
const scene = $('scene'), stage = $('stage');
let diagramSize = null, pan = { x: 0, y: 0, scale: 1 };
function requestRender(fit = false) {
  const ticket = ++generation, text = source.value, file = state.current;
  renderChain = renderChain.then(async () => {
    if (ticket !== generation || file !== state.current) return;
    $('render-state').textContent = '绘制中…';
    const container = document.createElement('div'); $('render-sandbox').append(container);
    try {
      if (!text.trim()) throw new Error('画布内容为空。可以编辑文本后保存。');
      if (text.length > 100000) throw new Error('预览限制为 100,000 字符，请拆分画布。文件仍可保存。');
      const mermaid = await renderer();
      const { svg } = await mermaid.render(`diagram_${ticket}`, text.replace(/^\uFEFF/, ''), container);
      if (ticket !== generation || file !== state.current) return;
      const doc = new DOMParser().parseFromString(svg, 'image/svg+xml');
      if (doc.querySelector('parsererror')) throw new Error('图形生成失败，请检查 Mermaid 语法。');
      const element = document.importNode(doc.documentElement, true);
      element.querySelectorAll('script, iframe, object, embed, image, foreignObject').forEach(e => e.remove());
      element.querySelectorAll('a').forEach(a => a.replaceWith(...a.childNodes));
      for (const node of [element, ...element.querySelectorAll('*')]) {
        for (const attribute of [...node.attributes]) {
          if (/^on/i.test(attribute.name) || (/^(?:href|xlink:href)$/i.test(attribute.name) && !attribute.value.startsWith('#'))) node.removeAttribute(attribute.name);
        }
      }
      const box = element.getAttribute('viewBox')?.split(/[ ,]+/).map(Number);
      if (!box || box.length !== 4 || !box.every(Number.isFinite) || box[2] <= 0 || box[3] <= 0) throw new Error('图形尺寸无效。');
      element.setAttribute('width', box[2]); element.setAttribute('height', box[3]); element.style.maxWidth = 'none';
      element.setAttribute('aria-label', $('canvas-title').textContent);
      scene.replaceChildren(element); diagramSize = { width: box[2], height: box[3] };
      scene.style.width = `${box[2]}px`; scene.style.height = `${box[3]}px`;
      $('render-error').hidden = true;
      $('diagram-kind').textContent = /^\s*mindmap\b/m.test(text) ? '思维导图' : '流程画布';
      $('render-state').textContent = dirty() ? '草稿预览' : '';
      if (fit) fitDiagram(); else transform();
    } catch (error) {
      if (ticket !== generation || file !== state.current) return;
      const prefix = diagramSize ? '当前文本有误，暂保留上次成功的图。\n' : '暂时无法绘图。\n';
      $('render-error').textContent = prefix + String(error.message ?? error).slice(0, 1400);
      $('render-error').hidden = false;
      $('render-state').textContent = '预览有误';
    } finally { container.remove(); }
  });
}
function transform() { scene.style.transform = `translate(${pan.x}px, ${pan.y}px) scale(${pan.scale})`; $('zoom-reset').textContent = `${Math.round(pan.scale * 100)}%`; }
function fitDiagram() {
  if (!diagramSize || !stage.clientWidth || !stage.clientHeight) return;
  pan.scale = Math.max(.05, Math.min(1.25, (stage.clientWidth - 70) / diagramSize.width, (stage.clientHeight - 50) / diagramSize.height));
  pan.x = (stage.clientWidth - diagramSize.width * pan.scale) / 2;
  pan.y = (stage.clientHeight - diagramSize.height * pan.scale) / 2;
  transform();
}
function zoomTo(scale, x = stage.clientWidth / 2, y = stage.clientHeight / 2) {
  if (!diagramSize) return;
  const next = Math.max(.05, Math.min(4, scale));
  const factor = next / pan.scale;
  pan.x = x - (x - pan.x) * factor; pan.y = y - (y - pan.y) * factor; pan.scale = next; transform();
}
let drag;
stage.addEventListener('pointerdown', event => {
  if (event.button !== 0 || !diagramSize || event.target.closest('button')) return;
  drag = { id: event.pointerId, x: event.clientX, y: event.clientY, px: pan.x, py: pan.y };
  stage.setPointerCapture(event.pointerId); stage.classList.add('dragging'); stage.focus();
});
stage.addEventListener('pointermove', event => { if (drag?.id === event.pointerId) { pan.x = drag.px + event.clientX - drag.x; pan.y = drag.py + event.clientY - drag.y; transform(); } });
const endDrag = () => { drag = null; stage.classList.remove('dragging'); };
stage.addEventListener('pointerup', endDrag); stage.addEventListener('pointercancel', endDrag); stage.addEventListener('lostpointercapture', endDrag);
stage.addEventListener('wheel', event => {
  event.preventDefault(); const rect = stage.getBoundingClientRect();
  zoomTo(pan.scale * Math.exp(-event.deltaY * .0015), event.clientX - rect.left, event.clientY - rect.top);
}, { passive: false });
stage.addEventListener('keydown', event => {
  if (event.key.toLowerCase() === 'f') fitDiagram();
  else if (['+', '='].includes(event.key)) zoomTo(pan.scale * 1.2);
  else if (event.key === '-') zoomTo(pan.scale / 1.2);
  else if (event.key.startsWith('Arrow')) { event.preventDefault(); pan.x += event.key === 'ArrowLeft' ? 35 : event.key === 'ArrowRight' ? -35 : 0; pan.y += event.key === 'ArrowUp' ? 35 : event.key === 'ArrowDown' ? -35 : 0; transform(); }
});
$('zoom-in').onclick = () => zoomTo(pan.scale * 1.2);
$('zoom-out').onclick = () => zoomTo(pan.scale / 1.2);
$('zoom-reset').onclick = () => zoomTo(1);
$('fit').onclick = fitDiagram;
let resizeTimer;
new ResizeObserver(() => { clearTimeout(resizeTimer); resizeTimer = setTimeout(fitDiagram, 120); }).observe(stage);

function showEditor(open) {
  if (state.readOnly) return;
  $('editor-panel').hidden = !open; $('edit-toggle').setAttribute('aria-pressed', String(open));
  if (open) { state.focus = false; $('focus-toggle').setAttribute('aria-pressed', 'false'); $('focus-toggle').textContent = '专注'; source.focus(); }
}
$('edit-toggle').onclick = () => showEditor($('editor-panel').hidden);
$('editor-close').onclick = () => showEditor(false);
$('toggle-sidebar').onclick = () => { document.body.classList.toggle('sidebar-hidden'); state.focus = false; $('focus-toggle').setAttribute('aria-pressed', 'false'); $('focus-toggle').textContent = '专注'; };
$('focus-toggle').onclick = () => { state.focus = !state.focus; document.body.classList.toggle('sidebar-hidden', state.focus); if (state.focus) showEditor(false); $('focus-toggle').setAttribute('aria-pressed', String(state.focus)); $('focus-toggle').textContent = state.focus ? '退出专注' : '专注'; };
source.addEventListener('input', () => { ++generation; status(); clearTimeout(renderTimer); renderTimer = setTimeout(() => requestRender(!diagramSize), 450); });
source.addEventListener('keydown', event => { if (event.key === 'Tab') { event.preventDefault(); source.setRangeText('  ', source.selectionStart, source.selectionEnd, 'end'); source.dispatchEvent(new Event('input')); } });
$('save').onclick = run(saveCanvas);
document.addEventListener('keydown', event => { if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') { event.preventDefault(); saveCanvas(); } });
window.addEventListener('beforeunload', event => { if (dirty()) { event.preventDefault(); event.returnValue = ''; } });
$('download').onclick = () => {
  if (!state.current) return;
  const url = URL.createObjectURL(new Blob([source.value], { type: 'text/plain;charset=utf-8' }));
  const a = document.createElement('a'); a.href = url; a.download = state.current.split('/').at(-1); a.click(); setTimeout(() => URL.revokeObjectURL(url), 1500);
};
$('root-folder').onclick = () => { state.selectedFolder = ''; highlightTree(); };
$('refresh').onclick = run(async () => { await loadTree(); await syncFile(); notice('已刷新本地文件。'); });
$('load-disk').onclick = run(async () => {
  if (!state.current || state.saving) return;
  if (dirty() && !window.confirm('载入磁盘版本将放弃当前未保存草稿。需要保留时，请先另存草稿。')) return;
  await openCanvas(state.current, { skipGuard: true }); notice('已载入磁盘版本。');
});

const templates = {
  flow: 'flowchart TD\n    A["开始思考"] --> B["整理关键步骤"]\n    B --> C{"判断条件"}\n    C -->|情况一| D["下一步"]\n    C -->|情况二| E["另一条路径"]\n',
  mindmap: 'mindmap\n  root((我的方法))\n    目标\n      要解决的问题\n    步骤\n      第一步\n      第二步\n    待讨论\n      需要确认的内容\n',
};
let createMode = 'canvas', copySource = null;
async function openCreate(mode = 'canvas', copy = false) {
  if (state.readOnly) return;
  if (state.saving || state.navigating) return;
  if (mode === 'canvas' && !copy && !(await canLeave())) return;
  createMode = mode; copySource = copy ? source.value : null;
  $('create-title').textContent = mode === 'folder' ? '新建文件夹' : copy ? '另存草稿' : '新建画布';
  $('template-field').hidden = mode === 'folder' || copy;
  $('create-name').value = copy ? `${state.current.split('/').at(-1).slice(0, -4)}-草稿` : '';
  $('create-error').hidden = true;
  const options = [new Option('画布库（根目录）', ''), ...flatten(state.tree).filter(e => e.type === 'folder').map(e => new Option(e.path.replaceAll('/', ' / '), e.path))];
  $('create-parent').replaceChildren(...options); $('create-parent').value = state.selectedFolder;
  $('create-dialog').showModal(); $('create-name').focus();
}
$('new-canvas').onclick = run(() => openCreate());
$('empty-create').onclick = run(() => openCreate());
$('new-folder').onclick = run(() => openCreate('folder'));
$('save-copy').onclick = run(() => openCreate('canvas', true));
$('create-cancel').onclick = () => $('create-dialog').close();
$('create-form').addEventListener('submit', async event => {
  event.preventDefault(); $('create-submit').disabled = true; $('create-error').hidden = true;
  try {
    const body = { name: $('create-name').value.trim(), parent: $('create-parent').value };
    if (createMode === 'canvas') body.content = copySource ?? templates[$('create-template').value];
    const created = await api(createMode === 'folder' ? '/api/folders' : '/api/canvas', { method: 'POST', body });
    $('create-dialog').close();
    state.selectedFolder = createMode === 'folder' ? created.path : body.parent;
    await loadTree();
    if (createMode === 'canvas') { await openCanvas(created.path, { skipGuard: true }); showEditor(copySource === null); }
    else highlightTree();
    notice(createMode === 'folder' ? '文件夹已创建。' : '画布已创建并保存。');
  } catch (error) { $('create-error').textContent = error.message; $('create-error').hidden = false; }
  finally { $('create-submit').disabled = false; }
});

// Small read-only poll, only while visible. No file watcher or background rendering.
async function syncFile() {
  if (!state.current || state.saving || state.navigating) return;
  const file = state.current, before = state.revision;
  const result = await api(`/api/canvas?path=${encodeURIComponent(file)}`, { headers: { 'If-None-Match': `"${state.revision}"` } });
  if (!result || file !== state.current || before !== state.revision || state.saving || state.navigating) return;
  if (dirty()) { state.conflict = true; status(); }
  else { applyCanvas(result); notice('文件已更新，画布已同步。'); }
}
let pollTimer, tick = 0, disconnected = false, pollRunning = false;
async function poll() {
  if (pollRunning) return;
  pollRunning = true;
  try {
    if (!document.hidden && (state.token || state.readOnly) && !state.saving && !state.navigating) {
      await syncFile();
      if (++tick % 4 === 0) await loadTree();
      if (disconnected) { disconnected = false; notice('本地服务已重新连接。'); }
    }
  } catch (error) {
    if (!disconnected) notice(`同步暂停：${error.message}（未保存草稿仍保留）`, true);
    disconnected = true;
  } finally { pollRunning = false; clearTimeout(pollTimer); pollTimer = setTimeout(poll, 2500); }
}
document.addEventListener('visibilitychange', () => { if (!document.hidden) { clearTimeout(pollTimer); poll(); } });
(async () => {
  if (matchMedia('(max-width:680px)').matches) document.body.classList.add('sidebar-hidden');
  try {
    const session = await api('/api/session'); state.token = session.token ?? ''; state.maxBytes = session.maxBytes;
    state.readOnly = session.readOnly === true;
    document.body.classList.toggle('readonly', state.readOnly);
    $('logout').hidden = !state.readOnly;
    source.readOnly = state.readOnly;
    if (state.readOnly) $('empty-state').querySelector('p').textContent = '选择一张画布；内容通过 API 更新。';
    document.body.classList.remove('booting');
    await loadTree();
    let fromHash = ''; try { fromHash = decodeURIComponent(location.hash.slice(1)); } catch {}
    const canvases = flatten(state.tree).filter(e => e.type === 'canvas');
    const preferred = [fromHash, storage.get('lastFile')].find(file => canvases.some(e => e.path === file));
    const first = preferred || canvases[0]?.path;
    if (first) await openCanvas(first); else status();
  } catch (error) { document.body.classList.remove('booting'); notice(`无法打开画布库：${error.message}`, true); status(); }
  poll();
})();
