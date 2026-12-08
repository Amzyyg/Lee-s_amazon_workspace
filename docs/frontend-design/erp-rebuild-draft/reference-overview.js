/* Reference-style overview + shared static-draft kit (SVG charts, local product art, overlay drawer).
   Everything is fictional DE / EUR sample data. No network, no storage, no writes.
   Exposes: window.erpDraftKit, window.renderReferenceOverview. */
(() => {
  'use strict';

  const SVGNS = 'http://www.w3.org/2000/svg';

  /* ---------- tiny DOM helpers (text always via textContent) ---------- */
  const el = (tag, cls, text) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined && text !== null) n.textContent = text;
    return n;
  };
  const sv = (tag, attrs, kids) => {
    const n = document.createElementNS(SVGNS, tag);
    if (attrs) Object.keys(attrs).forEach((k) => n.setAttribute(k, String(attrs[k])));
    (kids || []).forEach((k) => { if (k) n.appendChild(k); });
    return n;
  };
  const svText = (attrs, text) => { const t = sv('text', attrs); t.textContent = text; return t; };
  const sum = (a) => a.reduce((x, y) => x + y, 0);
  const nf = (n, d = 0) => Number(n).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
  const eur = (n, d = 0) => '€' + nf(n, d);
  const pct = (n, d = 1) => nf(n, d) + '%';
  const kfmt = (v) => (v >= 1000 ? '€' + nf(v / 1000, v % 1000 ? 1 : 0) + 'k' : '€' + nf(v));

  /* ---------- local product miniatures (trusted constant markup, viewBox 40) ---------- */
  const THUMBS = {
    faucet: '<rect width="40" height="40" rx="9" fill="#e0f2fe"/><rect x="8" y="31" width="16" height="3.5" rx="1.5" fill="#64748b"/><path d="M16 31V20c0-5.5 3.5-9 9-9h5" fill="none" stroke="#94a3b8" stroke-width="5" stroke-linecap="round"/><path d="M15.4 30V20c0-5 3-8.2 8.2-8.2h5" fill="none" stroke="#f1f5f9" stroke-width="1.2" stroke-linecap="round"/><rect x="27" y="9" width="7" height="5" rx="1.6" fill="#475569"/><path d="M30.5 17v7" stroke="#38bdf8" stroke-width="2" stroke-linecap="round" stroke-dasharray="1.5 3"/><circle cx="10.5" cy="25.5" r="2.6" fill="#2563eb"/>',
    sprayer: '<rect width="40" height="40" rx="9" fill="#dcfce7"/><path d="M12 33V21c0-6 4-10 10-10" fill="none" stroke="#94a3b8" stroke-width="4" stroke-linecap="round"/><rect x="21" y="7" width="13" height="7" rx="3" fill="#475569" transform="rotate(25 27 10)"/><path d="M28 20l3 5M32 18l3 5M24 21l2 5" stroke="#22c55e" stroke-width="1.8" stroke-linecap="round"/><rect x="7" y="32" width="12" height="3" rx="1.4" fill="#64748b"/>',
    mirror: '<rect width="40" height="40" rx="9" fill="#f1f5f9"/><rect x="9" y="5" width="22" height="28" rx="3" fill="#cbd5e1"/><rect x="11.5" y="7.5" width="17" height="23" rx="1.8" fill="#e0f2fe"/><path d="M14 27L24 11M19 29l8-12" stroke="#fff" stroke-width="2" stroke-linecap="round" opacity=".85"/><rect x="13" y="35" width="14" height="2" rx="1" fill="#f59e0b"/>',
    drain: '<rect width="40" height="40" rx="9" fill="#fef3c7"/><rect x="8" y="8" width="24" height="24" rx="4" fill="#cbd5e1"/><rect x="11" y="11" width="18" height="18" rx="2.5" fill="#94a3b8"/><path d="M14 15h12M14 20h12M14 25h12" stroke="#f8fafc" stroke-width="2" stroke-linecap="round"/>',
    shower: '<rect width="40" height="40" rx="9" fill="#ede9fe"/><path d="M10 33V8" stroke="#94a3b8" stroke-width="2.4" stroke-linecap="round"/><path d="M10 11h12" stroke="#94a3b8" stroke-width="3" stroke-linecap="round"/><ellipse cx="26" cy="15" rx="9" ry="4" fill="#64748b"/><path d="M20 23l-1 6M26 24v7M32 23l1 6" stroke="#8b5cf6" stroke-width="1.8" stroke-linecap="round" stroke-dasharray="1 3.2"/>',
    dispenser: '<rect width="40" height="40" rx="9" fill="#fce7f3"/><rect x="12" y="17" width="16" height="17" rx="4" fill="#f9a8d4"/><rect x="12" y="17" width="16" height="6" rx="3" fill="#ec4899" opacity=".35"/><rect x="18.5" y="11" width="3" height="7" fill="#64748b"/><path d="M20 11h8" stroke="#64748b" stroke-width="3" stroke-linecap="round"/>',
    lamp: '<rect width="40" height="40" rx="9" fill="#fef9c3"/><rect x="9" y="32" width="14" height="3" rx="1.5" fill="#64748b"/><path d="M16 32V20l10-8" fill="none" stroke="#94a3b8" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/><path d="M22 9l10 6-5 5z" fill="#475569"/><path d="M28 23l3 4M32 20l4 2" stroke="#f59e0b" stroke-width="1.8" stroke-linecap="round"/>',
    clip: '<rect width="40" height="40" rx="9" fill="#e0e7ff"/><rect x="6" y="26" width="12" height="3" rx="1" fill="#64748b"/><rect x="6" y="31" width="12" height="3" rx="1" fill="#64748b"/><rect x="10" y="26" width="3" height="8" fill="#94a3b8"/><path d="M12 26V14l10-4" fill="none" stroke="#94a3b8" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/><ellipse cx="27" cy="11" rx="6" ry="3.4" fill="#475569" transform="rotate(25 27 11)"/><path d="M25 18l-2 6M30 17l1 6" stroke="#facc15" stroke-width="1.8" stroke-linecap="round"/>',
    night: '<rect width="40" height="40" rx="9" fill="#1e293b"/><circle cx="20" cy="19" r="13" fill="none" stroke="#fde68a" stroke-opacity=".25" stroke-width="2"/><circle cx="20" cy="19" r="9" fill="#fde68a"/><rect x="14" y="29" width="12" height="5" rx="2" fill="#64748b"/>',
    coffee: '<rect width="40" height="40" rx="9" fill="#ffedd5"/><rect x="9" y="7" width="20" height="27" rx="3" fill="#475569"/><rect x="9" y="7" width="20" height="7" rx="3" fill="#334155"/><rect x="14" y="25" width="9" height="7" rx="1.5" fill="#f8fafc"/><path d="M23.5 27h2a2 2 0 010 4h-2" fill="none" stroke="#f8fafc" stroke-width="1.4"/><path d="M17 19v4" stroke="#f97316" stroke-width="2" stroke-linecap="round"/><circle cx="24" cy="11" r="1.6" fill="#f97316"/>',
    grinder: '<rect width="40" height="40" rx="9" fill="#fef3c7"/><path d="M13 7h14l-3 9h-8z" fill="#92400e"/><rect x="12" y="16" width="16" height="16" rx="3" fill="#475569"/><rect x="12" y="32" width="16" height="3" rx="1" fill="#334155"/><circle cx="20" cy="24" r="3" fill="#f59e0b"/>',
    frother: '<rect width="40" height="40" rx="9" fill="#e0f2fe"/><path d="M12 10h16l-2 22a2 2 0 01-2 2H16a2 2 0 01-2-2z" fill="#e2e8f0" stroke="#94a3b8" stroke-width="1.4"/><path d="M13.3 21h13.4l-.8 11a2 2 0 01-2 2H16a2 2 0 01-2-2z" fill="#fff"/><path d="M28 14h3a3 3 0 010 6h-3.5" fill="none" stroke="#94a3b8" stroke-width="1.8"/><circle cx="17" cy="20" r="2" fill="#f1f5f9"/><circle cx="22" cy="19" r="2.4" fill="#f1f5f9"/>',
    strip: '<rect width="40" height="40" rx="9" fill="#ecfeff"/><rect x="6" y="15" width="28" height="10" rx="3" fill="#e2e8f0" stroke="#94a3b8" stroke-width="1.2"/><circle cx="11" cy="20" r="1.8" fill="#fbbf24"/><circle cx="17" cy="20" r="1.8" fill="#fbbf24"/><circle cx="23" cy="20" r="1.8" fill="#fbbf24"/><circle cx="29" cy="20" r="1.8" fill="#fbbf24"/><path d="M8 30h24" stroke="#fbbf24" stroke-opacity=".5" stroke-width="2" stroke-linecap="round"/>',
    scale: '<rect width="40" height="40" rx="9" fill="#f0fdf4"/><rect x="7" y="22" width="26" height="11" rx="3" fill="#475569"/><rect x="9" y="16" width="22" height="6" rx="2" fill="#cbd5e1"/><rect x="14" y="25" width="12" height="4" rx="1" fill="#86efac"/>',
    kettle: '<rect width="40" height="40" rx="9" fill="#fee2e2"/><path d="M12 33V18c0-4 3-7 8-7s8 3 8 7v15z" fill="#94a3b8"/><rect x="11" y="31" width="18" height="4" rx="1.5" fill="#475569"/><path d="M28 18h3a3 3 0 010 7h-3" fill="none" stroke="#64748b" stroke-width="2"/><path d="M12 20l-4-3" stroke="#94a3b8" stroke-width="3" stroke-linecap="round"/><rect x="18" y="7" width="4" height="4" rx="1.4" fill="#475569"/>',
    groom: '<rect width="40" height="40" rx="9" fill="#fae8ff"/><rect x="13" y="7" width="14" height="25" rx="6" fill="#a78bfa"/><rect x="16" y="10" width="8" height="6" rx="2" fill="#ede9fe"/><circle cx="20" cy="24" r="3" fill="#ede9fe"/><path d="M15 35h10" stroke="#7c3aed" stroke-width="2" stroke-linecap="round"/>',
    camp: '<rect width="40" height="40" rx="9" fill="#ccfbf1"/><path d="M12 33l8-21 8 21z" fill="#14b8a6" opacity=".25"/><rect x="15" y="14" width="10" height="15" rx="3" fill="#475569"/><rect x="17" y="17" width="6" height="8" rx="2" fill="#fde68a"/><path d="M20 8v4" stroke="#475569" stroke-width="2" stroke-linecap="round"/>',
    box: '<rect width="40" height="40" rx="9" fill="#f1f5f9"/><path d="M20 8l11 5v14l-11 5-11-5V13z" fill="#cbd5e1"/><path d="M9 13l11 5 11-5M20 18v14" fill="none" stroke="#94a3b8" stroke-width="1.4"/>'
  };
  const thumb = (kind, size) => {
    const s = el('span', 'thumb-art');
    s.style.setProperty('--s', (size || 40) + 'px');
    s.innerHTML = '<svg viewBox="0 0 40 40" aria-hidden="true" focusable="false">' + (THUMBS[kind] || THUMBS.box) + '</svg>';
    return s;
  };

  const ICONS = {
    sales: '<path d="M3 17l5.5-5.5 3.5 3.5L21 6.5"/><path d="M15 6.5h6v6"/>',
    units: '<path d="M21 8l-9-5-9 5 9 5z"/><path d="M3 8v8l9 5 9-5V8"/><path d="M12 13v8"/>',
    ads: '<path d="M3 11l18-5v12L3 14z"/><path d="M11.6 16.8a3 3 0 11-5.8-1.6"/>',
    traffic: '<circle cx="12" cy="8" r="4"/><path d="M4 21v-1a6 6 0 016-6h4a6 6 0 016 6v1"/>',
    stock: '<path d="M3 9l9-6 9 6v11a1 1 0 01-1 1H4a1 1 0 01-1-1z"/><path d="M9 21v-7h6v7"/>',
    close: '<path d="M6 6l12 12M18 6L6 18"/>',
    bell: '<path d="M18 8a6 6 0 10-12 0c0 6-2 7-2 7h16s-2-1-2-7"/><path d="M13.7 20a2 2 0 01-3.4 0"/>',
    star: '<polygon points="12 2 15.1 8.3 22 9.3 17 14.1 18.2 21 12 17.8 5.8 21 7 14.1 2 9.3 8.9 8.3"/>'
  };
  const icon = (name, size) => {
    const s = sv('svg', { viewBox: '0 0 24 24', width: size || 18, height: size || 18, fill: 'none', stroke: 'currentColor', 'stroke-width': 1.9, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true', focusable: 'false' });
    s.innerHTML = ICONS[name] || '';
    return s;
  };

  /* ---------- generic UI bits ---------- */
  const delta = (text, tone) => el('span', 'delta ' + (tone || 'flat'), text);
  const badge = (text, tone) => el('span', 'bd ' + (tone || 'gray'), text);

  const segment = (items, active, onChange, label) => {
    const wrap = el('div', 'seg');
    wrap.setAttribute('role', 'group');
    wrap.setAttribute('aria-label', label);
    const btns = [];
    const mark = (key) => btns.forEach((b) => {
      const on = b.dataset.key === key;
      b.classList.toggle('active', on);
      b.setAttribute('aria-pressed', String(on));
    });
    items.forEach(([key, text]) => {
      const b = el('button', '', text);
      b.type = 'button';
      b.dataset.key = key;
      b.addEventListener('click', () => { mark(key); onChange(key); });
      btns.push(b);
      wrap.appendChild(b);
    });
    mark(active);
    return wrap;
  };

  const niceScale = (max) => {
    const raw = (max > 0 ? max : 1) / 4;
    const mag = Math.pow(10, Math.floor(Math.log10(raw)));
    const norm = raw / mag;
    const pick = [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].find((c) => c >= norm - 1e-9);
    const step = pick * mag;
    return { step, max: step * 4 };
  };

  const spark = (values, color, w, h) => {
    w = w || 96; h = h || 30;
    const min = Math.min.apply(null, values), max = Math.max.apply(null, values);
    const span = max - min || 1;
    const pts = values.map((v, i) => [(i / (values.length - 1)) * (w - 4) + 2, h - 3 - ((v - min) / span) * (h - 8)]);
    const line = pts.map((p) => p[0].toFixed(1) + ',' + p[1].toFixed(1)).join(' ');
    const area = 'M' + pts[0][0].toFixed(1) + ',' + (h - 1) + ' L' + line.replace(/ /g, ' L') + ' L' + pts[pts.length - 1][0].toFixed(1) + ',' + (h - 1) + ' Z';
    const last = pts[pts.length - 1];
    return sv('svg', { viewBox: '0 0 ' + w + ' ' + h, width: w, height: h, class: 'spark', 'aria-hidden': 'true', focusable: 'false' }, [
      sv('path', { d: area, fill: color, 'fill-opacity': 0.12 }),
      sv('polyline', { points: line, fill: 'none', stroke: color, 'stroke-width': 1.8, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }),
      sv('circle', { cx: last[0], cy: last[1], r: 2.4, fill: '#fff', stroke: color, 'stroke-width': 1.6 })
    ]);
  };

  /* ---------- combo chart: bars (optionally stacked) + lines (left/right axis) + dashed compare ---------- */
  const comboChart = (cfg) => {
    const W = cfg.w || 720, H = cfg.h || 300;
    const bars = cfg.bars || [], lines = cfg.lines || [];
    const hasRight = lines.some((l) => l.axis === 'right');
    const m = { l: cfg.ml || 54, r: hasRight ? 50 : 16, t: 14, b: 30 };
    const iw = W - m.l - m.r, ih = H - m.t - m.b;
    const n = cfg.labels.length, band = iw / n;
    const totals = cfg.labels.map((_, i) => (cfg.stack ? sum(bars.map((b) => b.values[i])) : Math.max.apply(null, [0].concat(bars.map((b) => b.values[i])))));
    let lmax = Math.max.apply(null, totals);
    lines.filter((l) => l.axis !== 'right').forEach((l) => { lmax = Math.max(lmax, Math.max.apply(null, l.values)); });
    if (cfg.compare) lmax = Math.max(lmax, Math.max.apply(null, cfg.compare.values));
    const L = niceScale(lmax * 1.04);
    let R = null;
    if (hasRight) {
      const rv = [];
      lines.filter((l) => l.axis === 'right').forEach((l) => l.values.forEach((v) => rv.push(v)));
      R = niceScale(Math.max.apply(null, rv) * 1.15);
    }
    const yL = (v) => m.t + ih - (v / L.max) * ih;
    const yR = (v) => m.t + ih - (v / R.max) * ih;
    const cx = (i) => m.l + band * (i + 0.5);
    const yFmt = cfg.yFmt || ((v) => nf(v));
    const rFmt = cfg.rFmt || ((v) => nf(v));

    const root = sv('svg', { viewBox: '0 0 ' + W + ' ' + H, class: 'chart-svg', role: 'img', 'aria-label': cfg.aria || '趋势图', focusable: 'false' });
    if (cfg.w && cfg.w < 600) root.classList.add('is-compact');
    // grid + axis labels
    for (let k = 0; k <= 4; k++) {
      const y = m.t + ih - (ih / 4) * k;
      root.appendChild(sv('line', { x1: m.l, x2: W - m.r, y1: y, y2: y, stroke: k === 0 ? '#cbd5e1' : '#e8edf4', 'stroke-width': 1, 'stroke-dasharray': k === 0 ? '' : '3 4' }));
      root.appendChild(svText({ x: m.l - 8, y: y + 4, 'text-anchor': 'end', class: 'ax' }, yFmt(L.step * k)));
      if (R) root.appendChild(svText({ x: W - m.r + 8, y: y + 4, 'text-anchor': 'start', class: 'ax', fill: lines.find((l) => l.axis === 'right').color }, rFmt(R.step * k)));
    }
    cfg.labels.forEach((lb, i) => root.appendChild(svText({ x: cx(i), y: H - 9, 'text-anchor': 'middle', class: 'ax' }, lb)));

    // hover band (moved by events)
    const hover = sv('rect', { x: 0, y: m.t, width: band, height: ih, fill: '#2563eb', 'fill-opacity': 0.06, visibility: 'hidden' });
    root.appendChild(hover);

    // bars
    const bw = Math.min(band * 0.52, 44);
    cfg.labels.forEach((_, i) => {
      let acc = 0;
      bars.forEach((b, bi) => {
        const v = b.values[i];
        const x = cfg.stack ? cx(i) - bw / 2 : cx(i) - (bw * bars.length) / 2 + bw * bi;
        const base = cfg.stack ? acc : 0;
        const y1 = yL(base + v), y0 = yL(base);
        const color = (b.colors && b.colors[i]) || b.color;
        root.appendChild(sv('rect', { x: x, y: y1, width: bw, height: Math.max(0, y0 - y1), rx: 3, fill: color }));
        if (cfg.stack) acc += v;
      });
    });
    // compare (dashed)
    if (cfg.compare) {
      const pts = cfg.compare.values.map((v, i) => cx(i).toFixed(1) + ',' + yL(v).toFixed(1)).join(' ');
      root.appendChild(sv('polyline', { points: pts, fill: 'none', stroke: '#94a3b8', 'stroke-width': 1.8, 'stroke-dasharray': '5 4', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }));
    }
    // lines
    lines.forEach((l) => {
      const f = l.axis === 'right' ? yR : yL;
      const pts = l.values.map((v, i) => cx(i).toFixed(1) + ',' + f(v).toFixed(1)).join(' ');
      root.appendChild(sv('polyline', { points: pts, fill: 'none', stroke: l.color, 'stroke-width': 2.2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }));
      l.values.forEach((v, i) => root.appendChild(sv('circle', { cx: cx(i), cy: f(v), r: 3.2, fill: '#fff', stroke: l.color, 'stroke-width': 1.8 })));
    });

    // hit areas + tooltip
    const wrap = el('div', 'chart-wrap');
    const tip = el('div', 'chart-tip');
    tip.hidden = true;
    const rowsFor = (i) => {
      const rows = [];
      bars.forEach((b) => rows.push([b.color, b.name, (b.fmt || yFmt)(b.values[i])]));
      lines.forEach((l) => rows.push([l.color, l.name, (l.fmt || (l.axis === 'right' ? rFmt : yFmt))(l.values[i])]));
      if (cfg.compare) rows.push(['#94a3b8', cfg.compare.name, (cfg.compare.fmt || yFmt)(cfg.compare.values[i])]);
      return rows;
    };
    const show = (i) => {
      hover.setAttribute('x', m.l + band * i);
      hover.setAttribute('visibility', 'visible');
      tip.replaceChildren(el('strong', '', cfg.labels[i]));
      rowsFor(i).forEach(([c, name, val]) => {
        const r = el('div', 'tip-row');
        const dot = el('i', 'tip-dot');
        dot.style.background = c;
        r.append(dot, el('span', '', name), el('b', 'num', val));
        tip.appendChild(r);
      });
      tip.hidden = false;
      tip.style.left = ((cx(i) / W) * 100).toFixed(2) + '%';
      tip.style.transform = i === 0 ? 'translateX(-18%)' : i === n - 1 ? 'translateX(-82%)' : 'translateX(-50%)';
    };
    const hide = () => { hover.setAttribute('visibility', 'hidden'); tip.hidden = true; };
    cfg.labels.forEach((lb, i) => {
      const hit = sv('rect', { x: m.l + band * i, y: m.t, width: band, height: ih, fill: 'transparent', tabindex: 0, role: 'img', class: 'chart-hit' });
      hit.setAttribute('aria-label', lb + '：' + rowsFor(i).map((r) => r[1] + ' ' + r[2]).join('，'));
      hit.addEventListener('mouseenter', () => show(i));
      hit.addEventListener('focus', () => show(i));
      hit.addEventListener('mouseleave', hide);
      hit.addEventListener('blur', hide);
      root.appendChild(hit);
    });
    wrap.append(root, tip);
    return wrap;
  };

  const legend = (items) => {
    const box = el('div', 'chart-legend');
    items.forEach(([type, color, text]) => {
      const it = el('span', 'lg-item');
      const sw = el('i', 'lg-sw lg-' + type);
      if (type === 'dash') sw.style.borderTopColor = color; else sw.style.background = color;
      it.append(sw, document.createTextNode(text));
      box.appendChild(it);
    });
    return box;
  };

  const donut = (cfg) => {
    const size = 176, r = 62, sw = 24, c = 2 * Math.PI * r;
    const total = sum(cfg.items.map((i) => i.value));
    const root = sv('svg', { viewBox: '0 0 ' + size + ' ' + size, class: 'donut-svg', role: 'img', 'aria-label': cfg.aria || '构成占比', focusable: 'false' });
    root.appendChild(sv('circle', { cx: 88, cy: 88, r: r, fill: 'none', stroke: '#eef2f7', 'stroke-width': sw }));
    let offset = 0;
    cfg.items.forEach((it) => {
      const len = (it.value / total) * c;
      const seg = sv('circle', { cx: 88, cy: 88, r: r, fill: 'none', stroke: it.color, 'stroke-width': sw, 'stroke-dasharray': Math.max(0, len - 1.6).toFixed(2) + ' ' + (c - Math.max(0, len - 1.6)).toFixed(2), 'stroke-dashoffset': (-offset).toFixed(2), transform: 'rotate(-90 88 88)' });
      seg.appendChild(sv('title', null, [])).textContent = it.name + ' ' + pct((it.value / total) * 100);
      root.appendChild(seg);
      offset += len;
    });
    root.appendChild(svText({ x: 88, y: 86, 'text-anchor': 'middle', class: 'donut-val' }, cfg.centerValue));
    root.appendChild(svText({ x: 88, y: 104, 'text-anchor': 'middle', class: 'donut-sub' }, cfg.centerLabel));
    return root;
  };

  const kpiCard = (o) => {
    const card = el('article', 'ov-kpi');
    const top = el('div', 'ov-kpi-top');
    const ico = el('span', 'ov-kpi-ico tone-' + (o.tone || 'blue'));
    ico.appendChild(icon(o.icon));
    top.append(ico, el('span', 'ov-kpi-label', o.label));
    if (o.delta) top.appendChild(delta(o.delta, o.deltaTone));
    const val = el('div', 'ov-kpi-val num', o.value);
    if (o.unit) val.appendChild(el('small', '', o.unit));
    const foot = el('div', 'ov-kpi-foot');
    const txt = el('div', 'ov-kpi-sub');
    (o.foot || []).forEach((t) => txt.appendChild(el('span', '', t)));
    foot.appendChild(txt);
    if (o.spark) foot.appendChild(spark(o.spark.values, o.spark.color, 92, 30));
    card.append(top, val, foot);
    return card;
  };

  const productCell = (kind, title, sub, size) => {
    const w = el('div', 'prod-cell');
    const t = el('div', 'prod-txt');
    t.append(el('div', 'prod-title', title));
    if (sub) t.append(el('div', 'prod-sub num', sub));
    w.append(thumb(kind, size || 40), t);
    return w;
  };

  /* ---------- real overlay drawer (fixed right, backdrop, Esc, focus trap, scroll lock) ---------- */
  let drawerEl = null, backdropEl = null, bodyEl = null, chipsEl = null, titleEl = null, thumbSlot = null, closeBtn = null;
  let drawerOpen = false, lastTrigger = null;

  const ensureDrawer = () => {
    if (drawerEl) return;
    backdropEl = el('div', 'drawer-backdrop');
    backdropEl.hidden = true;
    drawerEl = el('aside', 'side-drawer');
    drawerEl.hidden = true;
    drawerEl.setAttribute('role', 'dialog');
    drawerEl.setAttribute('aria-modal', 'true');
    drawerEl.setAttribute('aria-labelledby', 'sideDrawerTitle');
    drawerEl.tabIndex = -1;
    const head = el('div', 'drawer-head');
    thumbSlot = el('div', 'drawer-thumb');
    const titles = el('div', 'drawer-titles');
    chipsEl = el('div', 'drawer-chips');
    titleEl = el('h3', 'drawer-title');
    titleEl.id = 'sideDrawerTitle';
    titles.append(chipsEl, titleEl);
    closeBtn = el('button', 'drawer-x');
    closeBtn.type = 'button';
    closeBtn.setAttribute('aria-label', '关闭详情 (Esc)');
    closeBtn.appendChild(icon('close', 18));
    head.append(thumbSlot, titles, closeBtn);
    bodyEl = el('div', 'drawer-body');
    const foot = el('div', 'drawer-foot');
    const note = el('p', 'drawer-readonly', '只读预览 · 数值均为虚构示例；此处不会改价、调预算或写入任何数据。');
    const done = el('button', 'btn-plain', '关闭');
    done.type = 'button';
    foot.append(note, done);
    drawerEl.append(head, bodyEl, foot);
    document.body.append(backdropEl, drawerEl);
    backdropEl.addEventListener('click', () => closeDrawer());
    closeBtn.addEventListener('click', () => closeDrawer());
    done.addEventListener('click', () => closeDrawer());
    drawerEl.addEventListener('keydown', (e) => {
      if (e.key !== 'Tab') return;
      const f = Array.from(drawerEl.querySelectorAll('a[href],button:not([disabled]),input,select,[tabindex]:not([tabindex="-1"])'));
      if (!f.length) return;
      const first = f[0], last = f[f.length - 1];
      if (e.shiftKey && (document.activeElement === first || document.activeElement === drawerEl)) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    });
  };

  function openDrawer(o) {
    ensureDrawer();
    if (!drawerOpen) lastTrigger = o.trigger || document.activeElement;
    thumbSlot.replaceChildren();
    if (o.thumbKind) thumbSlot.appendChild(thumb(o.thumbKind, 48));
    thumbSlot.hidden = !o.thumbKind;
    chipsEl.replaceChildren();
    (o.chips || []).forEach((c) => chipsEl.appendChild(el('span', 'drawer-chip', c)));
    titleEl.textContent = o.title;
    bodyEl.replaceChildren(o.body);
    bodyEl.scrollTop = 0;
    backdropEl.hidden = false;
    drawerEl.hidden = false;
    drawerEl.classList.add('is-open');
    document.body.classList.add('drawer-open');
    drawerOpen = true;
    closeBtn.focus();
  }

  function closeDrawer(opts) {
    if (!drawerOpen) return;
    drawerOpen = false;
    drawerEl.hidden = true;
    drawerEl.classList.remove('is-open');
    backdropEl.hidden = true;
    document.body.classList.remove('drawer-open');
    const restore = !(opts && opts.restoreFocus === false);
    if (restore && lastTrigger && document.contains(lastTrigger) && typeof lastTrigger.focus === 'function') lastTrigger.focus();
    lastTrigger = null;
  }

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && drawerOpen) {
      e.preventDefault();
      e.stopImmediatePropagation();
      closeDrawer();
    }
  });

  /* ---------- fictional DE / EUR dataset (2026-04-08 ~ 04-14) ---------- */
  const DAYS = ['04-08', '04-09', '04-10', '04-11', '04-12', '04-13', '04-14'];
  const D = {
    sales: [15200, 16480, 15860, 17340, 18120, 17260, 18160],
    adSales: [5640, 6310, 5980, 6590, 7050, 6760, 6870],
    adSpend: [840, 950, 905, 1000, 1075, 1030, 1050],
    units: [415, 432, 421, 444, 468, 430, 420],
    sessions: [4230, 4450, 4310, 4540, 4690, 4430, 4350]
  };
  const PREV = { sales: [14120, 15210, 14880, 15760, 16340, 15420, 17330], units: [380, 392, 386, 401, 415, 396, 410], adSpend: 6420, adSales: 41300, sessions: 29600, days: 44.0 };
  const SITE = { sales: sum(D.sales), units: sum(D.units), spend: sum(D.adSpend), adSales: sum(D.adSales), sessions: sum(D.sessions), orders: 2790, fbaAvail: 20300, fbaInbound: 5600 };

  const RAW = [
    { id: '881A', asin: 'B0DEMO881A', sku: 'KV-DE-01', kind: 'faucet', title: '恒温厨房龙头', de: 'Thermostat-Armatur Chrom', units: 745, sales: 32480, sessions: 5400, bsr: 14, bsrD: 3, spend: 1262, acos: 9.8, stock: 4120, inbound: 1500, margin: 7150, rating: 4.5, reviews: 860, neg7: 1, ret: 2.9 },
    { id: '772B', asin: 'B0DEMO772B', sku: 'KV-DE-04', kind: 'sprayer', title: '厨房抽拉花洒龙头', de: 'Küchenarmatur ausziehbar', units: 604, sales: 24150, sessions: 5390, bsr: 26, bsrD: -4, spend: 1410, acos: 14.9, stock: 680, inbound: 2400, margin: 4210, rating: 4.2, reviews: 1126, neg7: 4, ret: 6.1 },
    { id: '559C', asin: 'B0DEMO559C', sku: 'KV-DE-09', kind: 'mirror', title: '浴室防雾镜柜', de: 'Spiegelschrank LED', units: 300, sales: 18900, sessions: 3300, bsr: 48, bsrD: 1, spend: 905, acos: 11.2, stock: 2890, inbound: 800, margin: 4420, rating: 4.6, reviews: 402, neg7: 0, ret: 2.4 },
    { id: '304D', asin: 'B0DEMO304D', sku: 'KV-DE-15', kind: 'drain', title: '不锈钢地漏套件', de: 'Bodenablauf Edelstahl', units: 401, sales: 11420, sessions: 5075, bsr: 112, bsrD: -9, spend: 1010, acos: 19.6, stock: 3450, inbound: 0, margin: 2535.24, rating: 4.4, reviews: 318, neg7: 1, ret: 3.8 },
    { id: '660E', asin: 'B0DEMO660E', sku: 'KV-DE-21', kind: 'shower', title: '雨淋花洒套装', de: 'Duschset Regendusche', units: 240, sales: 8640, sessions: 2500, bsr: 203, bsrD: 12, spend: 760, acos: 24.8, stock: 460, inbound: 600, margin: null, rating: 3.9, reviews: 96, neg7: null, ret: 7.4 },
    { id: '412F', asin: 'B0DEMO412F', sku: 'KV-DE-12', kind: 'dispenser', title: '感应皂液器', de: 'Seifenspender Sensor', units: 300, sales: 5260, sessions: 3100, bsr: 341, bsrD: 0, spend: 330, acos: 12.1, stock: 5980, inbound: 0, margin: 1010, rating: 4.7, reviews: 1240, neg7: 0, ret: 1.2 }
  ];
  const PRODUCTS = RAW.map((p) => {
    const price = p.sales / p.units;
    const daily = p.units / 7;
    const days = p.stock / daily;
    const share = (p.sales / SITE.sales) * 100;
    const q = (p.title + ' ' + p.de + ' ' + p.asin + ' ' + p.sku).toLowerCase();
    return Object.assign({}, p, {
      price, cvr: (p.units / p.sessions) * 100, tacos: (p.spend / p.sales) * 100, adSales: p.spend / (p.acos / 100),
      daily, days, share, marginPct: p.margin === null ? null : (p.margin / p.sales) * 100, q
    });
  });
  const LISTED_SALES = sum(PRODUCTS.map((p) => p.sales));

  const splitTotal = (total, weights, dec) => {
    const f = Math.pow(10, dec || 0), s = sum(weights);
    const out = weights.map((w) => Math.round((total * w / s) * f) / f);
    out[out.length - 1] = Math.round((out[out.length - 1] + (total - sum(out))) * f) / f;
    return out;
  };

  const stockTone = (d) => (d < 14 ? 'red' : d < 30 ? 'amber' : d > 120 ? 'purple' : 'green');
  const acosTone = (a) => (a > 20 ? 'red' : a > 12 ? 'amber' : 'green');

  const productBadges = (p) => {
    const out = [];
    if (p.share >= 15) out.push(['主力款', 'blue']);
    if (p.days < 14) out.push(['库存告急', 'red']); else if (p.days < 30) out.push(['库存偏紧', 'amber']); else if (p.days > 120) out.push(['库存冗余', 'purple']);
    if (p.acos > 18) out.push(['ACOS 偏高', 'amber']);
    if (p.margin === null) out.push(['成本未录入', 'gray']);
    return out.slice(0, 3);
  };

  /* ---------- product detail drawer body ---------- */
  const kvRow = (k, v, tone) => {
    const r = el('div', 'kv-row');
    const val = el('span', 'num' + (tone ? ' t-' + tone : ''), v);
    r.append(el('span', 'kv-k', k), val);
    return r;
  };
  const productDrawerBody = (p) => {
    const body = el('div', 'dr-stack');
    const grid = el('div', 'dr-metrics');
    [['售价', eur(p.price, 2), ''], ['转化率 CVR', pct(p.cvr, 2), 'blue'], ['ACOS', pct(p.acos), acosTone(p.acos)], ['可售天数', nf(p.days, 1) + ' 天', stockTone(p.days)]].forEach(([k, v, tone]) => {
      const c = el('div', 'dr-metric');
      c.append(el('div', 'dr-metric-k', k), el('div', 'dr-metric-v num' + (tone ? ' t-' + tone : ''), v));
      grid.appendChild(c);
    });
    body.appendChild(grid);

    const trend = el('section', 'dr-section');
    trend.appendChild(el('h4', '', '近7日销量与销售额（按全站日趋势拆分的示例）'));
    const unitsD = splitTotal(p.units, D.units, 0), salesD = splitTotal(p.sales, D.units, 0);
    trend.appendChild(legend([['bar', '#2563eb', '销售额 (EUR)'], ['line', '#f59e0b', '销量 (件, 右轴)']]));
    trend.appendChild(comboChart({
      w: 520, h: 210, ml: 50, labels: DAYS, aria: p.title + ' 近7日趋势',
      bars: [{ name: '销售额', color: '#2563eb', values: salesD, fmt: (v) => eur(v) }],
      lines: [{ name: '销量', color: '#f59e0b', values: unitsD, axis: 'right', fmt: (v) => nf(v) + ' 件' }],
      yFmt: kfmt, rFmt: (v) => nf(v)
    }));
    body.appendChild(trend);

    const inv = el('section', 'dr-section');
    inv.appendChild(el('h4', '', '库存与广告'));
    const bar = el('div', 'stock-bar');
    const maxStock = p.stock + p.inbound || 1;
    const a = el('i', 'sb-avail'), b = el('i', 'sb-inb');
    a.style.width = ((p.stock / maxStock) * 100).toFixed(1) + '%';
    b.style.width = ((p.inbound / maxStock) * 100).toFixed(1) + '%';
    bar.append(a, b);
    inv.append(bar,
      kvRow('FBA 可售 / 在途', nf(p.stock) + ' / ' + nf(p.inbound) + ' 件'),
      kvRow('日均销量（近7天）', nf(p.daily, 1) + ' 件'),
      kvRow('7日广告花费', eur(p.spend)),
      kvRow('ACOS / TACOS', pct(p.acos) + ' / ' + pct(p.tacos)),
      kvRow('BSR', '#' + p.bsr + (p.bsrD > 0 ? ' ▲' + p.bsrD : p.bsrD < 0 ? ' ▼' + -p.bsrD : ' —')),
      kvRow('毛利（示例值）', p.margin === null ? '未知（成本未录入，不按 0 计）' : eur(p.margin, 2) + ' / ' + pct(p.marginPct), p.margin === null ? 'muted' : ''));
    body.appendChild(inv);

    const links = el('div', 'dr-links');
    [['#ops-fba-stock', 'FBA库存'], ['#ops-ads', '广告活动'], ['#ops-reviews-returns', '评论与退货']].forEach(([h, t]) => {
      const a2 = el('a', 'link-more', t + ' →');
      a2.href = h;
      links.appendChild(a2);
    });
    body.appendChild(links);
    return body;
  };
  const openProduct = (p, trigger) => openDrawer({
    title: p.title + ' · ' + p.de, thumbKind: p.kind, trigger: trigger,
    chips: ['DE', p.asin, p.sku], body: productDrawerBody(p)
  });

  /* ---------- the overview ---------- */
  const view = { mode: 'sales_acos', compare: true, filter: 'all', q: '', sort: 'sales' };

  const chartConfig = () => {
    const acosD = D.adSpend.map((s, i) => (s / D.adSales[i]) * 100);
    if (view.mode === 'organic_ad') {
      const organic = D.sales.map((s, i) => s - D.adSales[i]);
      const share = D.adSales.map((a, i) => (a / D.sales[i]) * 100);
      return {
        canCompare: false, aria: '自然与广告销售额堆叠柱状图', labels: DAYS, stack: true,
        bars: [{ name: '自然销售额', color: '#2563eb', values: organic, fmt: (v) => eur(v) }, { name: '广告销售额', color: '#7dd3fc', values: D.adSales, fmt: (v) => eur(v) }],
        lines: [{ name: '广告占比', color: '#8b5cf6', values: share, axis: 'right', fmt: (v) => pct(v) }],
        yFmt: kfmt, rFmt: (v) => nf(v) + '%',
        legend: [['bar', '#2563eb', '自然销售额'], ['bar', '#7dd3fc', '广告销售额'], ['line', '#8b5cf6', '广告占比 (右轴)']]
      };
    }
    if (view.mode === 'units_cvr') {
      const cvr = D.units.map((u, i) => (u / D.sessions[i]) * 100);
      const cfg = {
        canCompare: true, aria: '销量与转化率组合图', labels: DAYS,
        bars: [{ name: '销量', color: '#2563eb', values: D.units, fmt: (v) => nf(v) + ' 件' }],
        lines: [{ name: '转化率', color: '#14b8a6', values: cvr, axis: 'right', fmt: (v) => pct(v, 2) }],
        yFmt: (v) => nf(v), rFmt: (v) => nf(v, v % 1 ? 1 : 0) + '%',
        legend: [['bar', '#2563eb', '销量 (件)'], ['line', '#14b8a6', '转化率 (右轴)']]
      };
      if (view.compare) { cfg.compare = { name: '上周销量', values: PREV.units, fmt: (v) => nf(v) + ' 件' }; cfg.legend.push(['dash', '#94a3b8', '上周销量']); }
      return cfg;
    }
    const cfg = {
      canCompare: true, aria: '销售额与ACOS组合图', labels: DAYS,
      bars: [{ name: '销售额', color: '#2563eb', values: D.sales, fmt: (v) => eur(v) }],
      lines: [{ name: 'ACOS', color: '#f59e0b', values: acosD, axis: 'right', fmt: (v) => pct(v) }],
      yFmt: kfmt, rFmt: (v) => nf(v) + '%',
      legend: [['bar', '#2563eb', '销售额 (EUR)'], ['line', '#f59e0b', 'ACOS (右轴)']]
    };
    if (view.compare) { cfg.compare = { name: '上周销售额', values: PREV.sales, fmt: (v) => eur(v) }; cfg.legend.push(['dash', '#94a3b8', '上周销售额']); }
    return cfg;
  };

  const sectionHead = (title, sub, right) => {
    const h = el('div', 'ov-head');
    const t = el('div', 'ov-head-t');
    t.append(el('h2', '', title));
    if (sub) t.append(el('p', '', sub));
    h.appendChild(t);
    if (right) h.appendChild(right);
    return h;
  };
  const moreLink = (href, text) => { const a = el('a', 'link-more', text); a.href = href; return a; };

  function renderReferenceOverview(ctx) {
    const mainEl = ctx.mainEl;
    mainEl.replaceChildren();

    /* toolbar */
    const bar = el('div', 'ov-toolbar');
    const note = el('p', 'ov-note');
    note.append(el('strong', '', '近7天 vs 上周'), document.createTextNode(' · 04-08 ~ 04-14 对比 04-01 ~ 04-07 · 德国站 DE · 原币 EUR，不与其他币种混加'));
    const exp = el('button', 'btn-plain', '导出报表（示例不可用）');
    exp.type = 'button';
    exp.disabled = true;
    exp.title = '静态原型不提供导出';
    bar.append(note, exp);

    /* KPIs */
    const acos = (SITE.spend / SITE.adSales) * 100, tacos = (SITE.spend / SITE.sales) * 100;
    const prevAcos = (PREV.adSpend / PREV.adSales) * 100;
    const cvr = (SITE.units / SITE.sessions) * 100, prevCvr = (sum(PREV.units) / PREV.sessions) * 100;
    const dPct = (a, b) => ((a - b) / b) * 100;
    const sgn = (v, d) => (v >= 0 ? '+' : '') + nf(v, d === undefined ? 1 : d);
    const siteDays = SITE.fbaAvail / (SITE.units / 7);
    const tight = PRODUCTS.filter((p) => p.days < 14).length;
    const kpis = el('section', 'ov-kpis');
    kpis.setAttribute('aria-label', '核心经营指标');
    kpis.append(
      kpiCard({ icon: 'sales', tone: 'blue', label: '销售额', value: eur(SITE.sales), delta: '▲ ' + sgn(dPct(SITE.sales, sum(PREV.sales))) + '%', deltaTone: 'up', foot: ['订单 ' + nf(SITE.orders) + ' 单', 'ASP ' + eur(SITE.sales / SITE.units, 2)], spark: { values: D.sales, color: '#2563eb' } }),
      kpiCard({ icon: 'units', tone: 'violet', label: '销量', value: nf(SITE.units), unit: '件', delta: '▲ ' + sgn(dPct(SITE.units, sum(PREV.units))) + '%', deltaTone: 'up', foot: ['日均 ' + nf(SITE.units / 7) + ' 件', '表内6款占 ' + pct((LISTED_SALES / SITE.sales) * 100) + ' 销售额'], spark: { values: D.units, color: '#7c5cff' } }),
      kpiCard({ icon: 'ads', tone: 'amber', label: '广告花费', value: eur(SITE.spend), delta: '▲ ' + sgn(dPct(SITE.spend, PREV.adSpend)) + '%', deltaTone: 'flat', foot: ['ACOS ' + pct(acos) + '（上周 ' + pct(prevAcos) + '）', 'TACOS ' + pct(tacos)], spark: { values: D.adSpend, color: '#f59e0b' } }),
      kpiCard({ icon: 'traffic', tone: 'teal', label: '会话 / 转化率', value: nf(SITE.sessions), delta: '▲ ' + sgn(dPct(SITE.sessions, PREV.sessions)) + '%', deltaTone: 'up', foot: ['CVR ' + pct(cvr, 2), '较上周 ' + sgn(cvr - prevCvr, 2) + ' pp'], spark: { values: D.sessions, color: '#14b8a6' } }),
      kpiCard({ icon: 'stock', tone: 'rose', label: 'FBA 库存周转', value: nf(siteDays, 1), unit: '天', delta: tight + ' 款 <14天', deltaTone: tight ? 'down' : 'up', foot: ['可售 ' + nf(SITE.fbaAvail) + ' 件', '在途 ' + nf(SITE.fbaInbound) + ' 件'] })
    );

    /* trend + donut */
    const chartCard = el('section', 'card ov-card ov-chart-card');
    const chartBody = el('div', 'ov-chart-body');
    const legendBox = el('div');
    const compareBtn = el('button', 'chip-toggle', '对比上周');
    compareBtn.type = 'button';
    const drawChart = () => {
      const cfg = chartConfig();
      chartBody.replaceChildren(comboChart(cfg));
      legendBox.replaceChildren(legend(cfg.legend));
      compareBtn.hidden = !cfg.canCompare;
      compareBtn.setAttribute('aria-pressed', String(view.compare));
      compareBtn.classList.toggle('on', view.compare);
    };
    compareBtn.addEventListener('click', () => { view.compare = !view.compare; drawChart(); });
    const modeSeg = segment([['sales_acos', '销售额 · ACOS'], ['organic_ad', '自然 vs 广告'], ['units_cvr', '销量 · 转化率']], view.mode, (k) => { view.mode = k; drawChart(); }, '趋势图维度');
    const ctrl = el('div', 'ov-head-ctrl');
    ctrl.append(modeSeg, compareBtn);
    chartCard.append(sectionHead('销售与广告趋势', '按日 · 单位 EUR · 示例数据', ctrl), legendBox, chartBody);
    drawChart();

    const donutCard = el('section', 'card ov-card');
    const others = SITE.sales - LISTED_SALES;
    const palette = ['#2563eb', '#60a5fa', '#14b8a6', '#f59e0b', '#8b5cf6', '#ec4899'];
    const dItems = PRODUCTS.map((p, i) => ({ name: p.title, value: p.sales, color: palette[i] })).concat([{ name: '其他 ASIN', value: others, color: '#cbd5e1' }]);
    const dWrap = el('div', 'donut-wrap');
    dWrap.appendChild(donut({ items: dItems, centerValue: kfmt(SITE.sales), centerLabel: '7日销售额', aria: '7日销售额按商品构成' }));
    const dl = el('ul', 'donut-legend');
    dItems.forEach((it) => {
      const li = el('li', 'dl-item');
      const sw = el('i', 'dl-sw');
      sw.style.background = it.color;
      li.append(sw, el('span', 'dl-name', it.name), el('span', 'dl-val num', pct((it.value / SITE.sales) * 100)), el('span', 'dl-amt num', eur(it.value)));
      dl.appendChild(li);
    });
    dWrap.appendChild(dl);
    donutCard.append(sectionHead('销售额构成', '近7天 · 表内6款 + 其他', null), dWrap);

    const row2 = el('div', 'ov-row ov-row-main');
    row2.append(chartCard, donutCard);

    /* product table */
    const tableCard = el('section', 'card ov-card ov-table-card');
    tableCard.id = 'ov-products';
    const countBadge = badge('', 'blue');
    const search = el('input', 'ov-search');
    search.type = 'search';
    search.placeholder = '搜索商品 / ASIN / SKU';
    search.setAttribute('aria-label', '搜索商品、ASIN 或 SKU');
    search.value = view.q;
    const sortSel = el('select', 'ov-select');
    sortSel.setAttribute('aria-label', '排序');
    [['sales', '排序：销售额'], ['units', '排序：销量'], ['cvr', '排序：转化率'], ['acos', '排序：ACOS（高→低）'], ['days', '排序：可售天数（紧→松）']].forEach(([k, t]) => {
      const o = el('option', '', t);
      o.value = k;
      sortSel.appendChild(o);
    });
    sortSel.value = view.sort;
    const tools = el('div', 'ov-head-ctrl');
    tools.append(search, sortSel);
    const titleWrap = el('div', 'ov-head-t');
    const h2 = el('h2', '', '核心商品运营监控');
    h2.appendChild(countBadge);
    titleWrap.append(h2, el('p', '', '近7天 · 按父体 ASIN · 点击「详情」在右侧打开只读面板'));
    const head = el('div', 'ov-head');
    head.append(titleWrap, tools);

    const FILTERS = [
      ['all', '全部商品', () => true, ''],
      ['main', '主力款（占比≥15%）', (p) => p.share >= 15, 'blue'],
      ['low', '库存偏紧（<30天）', (p) => p.days < 30, 'red'],
      ['acos', 'ACOS>18%', (p) => p.acos > 18, 'amber'],
      ['unk', '利润未知', (p) => p.margin === null, 'gray']
    ];
    const pills = el('div', 'filter-pills');
    pills.setAttribute('role', 'group');
    pills.setAttribute('aria-label', '商品状态筛选');
    const pillBtns = FILTERS.map(([key, text, fn, tone]) => {
      const b = el('button', 'filter-pill ' + tone);
      b.type = 'button';
      b.dataset.key = key;
      b.append(el('span', '', text), el('span', 'fp-n num', String(PRODUCTS.filter(fn).length)));
      b.addEventListener('click', () => { view.filter = key; renderRows(); });
      pills.appendChild(b);
      return b;
    });

    const wrapT = el('div', 'table-wrap');
    const table = el('table', 'ptable');
    const thead = el('thead');
    const hr = el('tr');
    [['商品 / ASIN / SKU', ''], ['售价', 'r'], ['销量 / 销售额', 'r'], ['会话 / CVR', 'r'], ['BSR', 'r'], ['广告花费 / ACOS / TACOS', 'r'], ['FBA 可售 / 可售天数', ''], ['毛利（示例）', 'r'], ['', 'c']].forEach(([t, a]) => {
      const th = el('th', a ? 'al-' + a : '', t);
      th.scope = 'col';
      hr.appendChild(th);
    });
    thead.appendChild(hr);
    const tbody = el('tbody');
    table.append(thead, tbody);
    wrapT.appendChild(table);

    const sorters = { sales: (a, b) => b.sales - a.sales, units: (a, b) => b.units - a.units, cvr: (a, b) => b.cvr - a.cvr, acos: (a, b) => b.acos - a.acos, days: (a, b) => a.days - b.days };

    function renderRows() {
      const f = FILTERS.find((x) => x[0] === view.filter) || FILTERS[0];
      const q = view.q.trim().toLowerCase();
      const rows = PRODUCTS.filter(f[2]).filter((p) => !q || p.q.indexOf(q) !== -1).sort(sorters[view.sort] || sorters.sales);
      pillBtns.forEach((b) => { const on = b.dataset.key === view.filter; b.classList.toggle('active', on); b.setAttribute('aria-pressed', String(on)); });
      countBadge.textContent = '共 ' + rows.length + ' 款';
      tbody.replaceChildren();
      if (!rows.length) {
        const tr = el('tr');
        const td = el('td', 'empty-row', '没有符合当前搜索/筛选的商品，请调整关键词或筛选条件。');
        td.colSpan = 9;
        tr.appendChild(td);
        tbody.appendChild(tr);
        return;
      }
      const maxShare = Math.max.apply(null, PRODUCTS.map((p) => p.share));
      rows.forEach((p) => {
        const tr = el('tr');
        const c1 = el('td');
        const cell = productCell(p.kind, p.title + ' · ' + p.de, p.asin + ' · ' + p.sku, 44);
        const bds = el('div', 'bd-row');
        productBadges(p).forEach(([t, tone]) => bds.appendChild(badge(t, tone)));
        cell.querySelector('.prod-txt').appendChild(bds);
        c1.appendChild(cell);

        const c2 = el('td', 'al-r num', eur(p.price, 2));

        const c3 = el('td', 'al-r');
        c3.append(el('div', 'num strong', nf(p.units) + ' 件'), el('div', 'num sub', eur(p.sales)));
        const sb = el('div', 'mini-bar');
        const sbi = el('i');
        sbi.style.width = ((p.share / maxShare) * 100).toFixed(1) + '%';
        sb.appendChild(sbi);
        c3.append(sb, el('div', 'sub', '占比 ' + pct(p.share)));

        const c4 = el('td', 'al-r');
        c4.append(el('div', 'num strong', nf(p.sessions)), el('div', 'num sub', 'CVR ' + pct(p.cvr, 2)));

        const c5 = el('td', 'al-r');
        c5.append(el('div', 'num strong', '#' + p.bsr), el('div', 'num sub ' + (p.bsrD > 0 ? 't-green' : p.bsrD < 0 ? 't-red' : ''), p.bsrD > 0 ? '▲ ' + p.bsrD : p.bsrD < 0 ? '▼ ' + -p.bsrD : '—'));

        const c6 = el('td', 'al-r');
        c6.append(el('div', 'num strong', eur(p.spend)), el('div', 'num sub', 'ACOS '), el('div', 'num sub', 'TACOS ' + pct(p.tacos)));
        const acosLine = c6.children[1];
        acosLine.appendChild(el('b', 't-' + acosTone(p.acos), pct(p.acos)));

        const c7 = el('td');
        const tone = stockTone(p.days);
        const line = el('div', 'stock-line');
        line.append(el('span', 'num strong', nf(p.stock) + ' 件'), badge(nf(p.days, 1) + ' 天', tone));
        const st = el('div', 'mini-bar tone-' + tone);
        const sti = el('i');
        sti.style.width = Math.min(100, (p.days / 90) * 100).toFixed(1) + '%';
        st.appendChild(sti);
        c7.append(line, st, el('div', 'sub num', '在途 ' + nf(p.inbound) + ' 件'));

        const c8 = el('td', 'al-r');
        if (p.margin === null) c8.append(el('div', 'strong t-muted', '未知'), el('div', 'sub', '成本未录入'));
        else c8.append(el('div', 'num strong', eur(p.margin)), el('div', 'num sub', pct(p.marginPct)));

        const c9 = el('td', 'al-c');
        const btn = el('button', 'btn-detail', '详情');
        btn.type = 'button';
        btn.setAttribute('aria-label', '查看 ' + p.title + ' 详情');
        btn.setAttribute('aria-haspopup', 'dialog');
        btn.addEventListener('click', () => openProduct(p, btn));
        c9.appendChild(btn);

        tr.append(c1, c2, c3, c4, c5, c6, c7, c8, c9);
        tbody.appendChild(tr);
      });
    }
    search.addEventListener('input', () => { view.q = search.value; renderRows(); });
    sortSel.addEventListener('change', () => { view.sort = sortSel.value; renderRows(); });
    tableCard.append(head, pills, wrapT);
    renderRows();

    /* bottom three cards */
    const bottom = el('div', 'ov-row ov-row-3');

    // 1) ads performance
    const CAMPS = [
      { name: 'SP-Auto-Thermostat-DE-Main', type: 'SP', spend: 812.4, sales: 8290, budget: 840 },
      { name: 'SP-Exact-KitchenFaucet-DE', type: 'SP', spend: 645.2, sales: 4330, budget: 665 },
      { name: 'SB-Video-DrainKit-Broad-DE', type: 'SB', spend: 410, sales: 2091.8, budget: 420 },
      { name: 'SP-Exact-RainShower-DE', type: 'SP', spend: 330.6, sales: 1333, budget: 350 },
      { name: 'SB-Brand-DE-Defense', type: 'SB', spend: 288.4, sales: 2402, budget: 300 }
    ];
    const adCard = el('section', 'card ov-card');
    const campAcos = sum(CAMPS.map((c) => c.spend)) / sum(CAMPS.map((c) => c.sales)) * 100;
    adCard.appendChild(sectionHead('广告活动表现', 'Top 5 · 按7日花费 · 预算按日预算×7', badge('合计 ACOS ' + pct(campAcos), acosTone(campAcos))));
    const campList = el('div', 'camp-list');
    CAMPS.forEach((c) => {
      const a = (c.spend / c.sales) * 100, used = (c.spend / c.budget) * 100;
      const r = el('div', 'camp-row');
      const top = el('div', 'camp-top');
      const nm = el('span', 'camp-name');
      nm.append(el('i', 'camp-type ' + c.type.toLowerCase(), c.type), el('span', '', c.name));
      top.append(nm, badge('ACOS ' + pct(a), acosTone(a)));
      const pr = el('div', 'bar');
      const pi = el('i');
      pi.style.width = Math.min(100, used).toFixed(1) + '%';
      pr.appendChild(pi);
      const meta = el('div', 'camp-meta num');
      meta.append(el('span', '', '花费 ' + eur(c.spend, 2) + ' / 销售 ' + eur(c.sales, 2)), el('span', '', '预算使用 ' + pct(used, 0)));
      r.append(top, pr, meta);
      campList.appendChild(r);
    });
    adCard.append(campList, moreLink('#ops-ads', '全部广告活动 →'));

    // 2) stock warnings
    const stockCard = el('section', 'card ov-card');
    const byDays = PRODUCTS.slice().sort((a, b) => a.days - b.days);
    const picks = byDays.filter((p) => p.days < 30).concat(byDays.filter((p) => p.days > 120).slice(-1));
    stockCard.appendChild(sectionHead('FBA 库存预警', '按近7天日均销量估算可售天数', badge(PRODUCTS.filter((p) => p.days < 14).length + ' 款告急 · ' + PRODUCTS.filter((p) => p.days > 120).length + ' 款冗余', 'red')));
    const alertList = el('div', 'alert-list');
    picks.forEach((p) => {
      const tone = stockTone(p.days);
      const it = el('div', 'alert-item');
      const body = el('div', 'alert-body');
      body.append(
        el('strong', '', p.title),
        el('span', 'num', p.asin + ' · 可售 ' + nf(p.stock) + ' 件 · 日均 ' + nf(p.daily, 0) + ' 件 · 在途 ' + nf(p.inbound) + ' 件')
      );
      const right = el('div', 'alert-right');
      const btn = el('button', 'btn-link', '查看');
      btn.type = 'button';
      btn.setAttribute('aria-label', '查看 ' + p.title + ' 详情');
      btn.setAttribute('aria-haspopup', 'dialog');
      btn.addEventListener('click', () => openProduct(p, btn));
      right.append(badge(nf(p.days, 1) + ' 天', tone), btn);
      it.append(thumb(p.kind, 36), body, right);
      alertList.appendChild(it);
    });
    stockCard.append(alertList, moreLink('#ops-fba-stock', 'FBA库存详情 →'));

    // 3) reviews & returns
    const revCard = el('section', 'card ov-card');
    revCard.appendChild(sectionHead('评分与退货', '近30天退货率（示例）· 警戒线 6%', badge('2 款高于警戒线', 'amber')));
    const revList = el('div', 'review-list');
    PRODUCTS.slice().sort((a, b) => b.ret - a.ret).slice(0, 5).forEach((p) => {
      const it = el('div', 'review-row');
      const body = el('div', 'review-body');
      const topL = el('div', 'review-top');
      topL.append(el('strong', '', p.title), el('span', 'num ' + (p.ret > 6 ? 't-red' : ''), pct(p.ret)));
      const bar2 = el('div', 'bar ' + (p.ret > 6 ? 'is-red' : ''));
      const bi = el('i');
      bi.style.width = Math.min(100, (p.ret / 10) * 100).toFixed(1) + '%';
      bar2.appendChild(bi);
      body.append(topL, bar2, el('div', 'sub num', '★ ' + nf(p.rating, 1) + '（' + nf(p.reviews) + ' 条）· 近7天差评 ' + (p.neg7 === null ? '— 未采集' : p.neg7)));
      it.append(thumb(p.kind, 34), body);
      revList.appendChild(it);
    });
    revCard.append(revList, moreLink('#ops-reviews-returns', '评论与退货详情 →'));

    bottom.append(adCard, stockCard, revCard);

    mainEl.append(bar, kpis, row2, tableCard, bottom);
  }

  window.erpDraftKit = {
    el: el, sv: sv, sum: sum, nf: nf, eur: eur, pct: pct, kfmt: kfmt,
    thumb: thumb, icon: icon, badge: badge, delta: delta, spark: spark, segment: segment,
    comboChart: comboChart, legend: legend, donut: donut, kpiCard: kpiCard, productCell: productCell,
    openDrawer: openDrawer, closeDrawer: closeDrawer, isDrawerOpen: () => drawerOpen,
    kvRow: kvRow, sectionHead: sectionHead, moreLink: moreLink, splitTotal: splitTotal, DAYS: DAYS
  };
  window.renderReferenceOverview = renderReferenceOverview;
})();
