import assert from 'node:assert/strict';
import test from 'node:test';
import { renderReportHtml, renderReportMarkdown, sendReportExport } from './report-document.mjs';

const document = {
  title: '类目调研 <script>',
  scope: '英国站',
  times: [{ label: '观察时间', value: '2026-12-24' }],
  conclusion: '第一行\n第二行',
  metrics: [{ label: '样本', value: '0', note: '' }, { label: '销量', value: null, note: '估算' }],
  findings: [{
    name: '规格', badge: '优先关注', supporting: ['支持项'], opposing: ['反对项'], condition: '成立条件',
  }],
  sections: [
    { title: '一页摘要', onePage: true, blocks: [{ type: 'text', text: '一页正文' }] },
    { title: '完整数据', onePage: false, blocks: [
      { type: 'list', items: ['列表项'] },
      { type: 'table', columns: ['名称|分类', '值'], rows: [['甲\r\n乙', '<img onerror="x">']] },
    ] },
    { title: '空章节', onePage: true, blocks: [
      { type: 'text', text: null }, { type: 'list', items: [] }, { type: 'table', columns: ['空列'], rows: [] },
    ] },
  ],
  limits: ['覆盖限制'],
};

test('Markdown includes the full report and escapes table separators and line breaks', () => {
  const markdown = renderReportMarkdown(document);
  assert.ok(markdown.includes('| 名称\\|分类 | 值 |\n| --- | --- |'));
  assert.ok(markdown.includes('甲<br>乙'));
  assert.ok(markdown.includes('第一行<br>第二行'));
  assert.ok(markdown.includes('&lt;img onerror="x">'));
  assert.ok(markdown.includes('样本：0'));
  assert.ok(markdown.includes('销量：未知（估算）'));
  assert.ok(markdown.includes('完整数据'));
  assert.ok(markdown.includes('覆盖限制'));
  assert.ok(markdown.includes('**反面证据与风险**'));
  assert.doesNotMatch(markdown, /<script>|空章节/);
});

test('Markdown keeps ordinary punctuation and escapes rendering markers', () => {
  const markdown = renderReportMarkdown({
    ...document,
    conclusion: '24.0% 2026-12-24 B0DEMO-01 & R&D &copy;\n# 标题\n> 引用\n- 条目\n+ 条目\n1. 条目\n2) 条目',
  });
  assert.ok(markdown.includes('24.0% 2026-12-24 B0DEMO-01 & R&D &amp;copy;'));
  for (const marker of ['#', '>', '-', '+']) assert.ok(markdown.includes('<br>\\' + marker + ' '));
  assert.ok(markdown.includes('<br>1\\. 条目<br>2\\) 条目'));
});

test('HTML selects the one-page sections and escapes all dynamic content', () => {
  const html = renderReportHtml(document);
  assert.ok(html.includes('size: A4'));
  assert.ok(html.includes('一页正文'));
  assert.ok(html.includes('&lt;script&gt;'));
  assert.match(html, /class="evidence">\s*<div><strong>支持证据<.*\s*<div><strong>反面证据与风险</);
  assert.doesNotMatch(html, /<script|完整数据|空章节|<link/);
});

test('empty arrays and null fields omit their blocks in both formats', () => {
  const empty = {
    title: '空报告', scope: '', times: [], conclusion: null, metrics: [], findings: [],
    sections: document.sections.slice(-1), limits: [],
  };
  assert.equal(renderReportMarkdown(empty), '# 空报告\n');
  const html = renderReportHtml(empty);
  assert.ok(html.includes('<h1>空报告</h1>'));
  assert.doesNotMatch(html, /<section|<dl|<ul|空章节/);
});

test('attachment headers and body match the requested format', () => {
  for (const [format, type, render] of [
    ['md', 'text/markdown', renderReportMarkdown], ['html', 'text/html', renderReportHtml],
  ]) {
    const headers = new Map();
    let responseBody;
    const response = {
      setHeader: (name, value) => headers.set(name, value),
      end: body => { responseBody = body; },
    };
    sendReportExport(response, format, document);
    assert.equal(response.statusCode, 200);
    assert.equal(headers.get('Content-Type'), type + '; charset=utf-8');
    assert.equal(headers.get('X-Content-Type-Options'), 'nosniff');
    const disposition = headers.get('Content-Disposition');
    assert.ok(disposition.startsWith('attachment; filename="report.' + format + '"'));
    assert.ok(decodeURIComponent(disposition.split("UTF-8''")[1]).startsWith('类目调研'));
    assert.equal(headers.get('Content-Security-Policy'), format === 'html'
      ? "sandbox; default-src 'none'; style-src 'unsafe-inline'" : undefined);
    assert.equal(responseBody, render(document));
  }
});
