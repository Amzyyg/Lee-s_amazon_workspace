const htmlEntities = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const csp = "sandbox; default-src 'none'; style-src 'unsafe-inline'";

function html(value) {
  return String(value ?? '未知').replace(/[&<>"']/g, character => htmlEntities[character]);
}

function markdown(value) {
  return String(value ?? '未知')
    .replace(/[\\`*_~[\]|]/g, '\\$&')
    .replace(/&(?=(?:#[0-9]+|#[xX][0-9a-fA-F]+|[a-zA-Z][a-zA-Z0-9]*);)/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/^([ \t]{0,3})(\d{1,9})([.)])(?=[ \t]|$)/gm, '$1$2\\$3')
    .replace(/^([ \t]{0,3})(?=>|#{1,6}(?:[ \t]|$)|[+-](?:[ \t]|$)|-{2,}[ \t]*$)/gm, '$1\\')
    .replace(/\r\n?|\n/g, '<br>');
}

function markdownList(items) {
  return items.map(item => '- ' + markdown(item)).join('\n');
}

function markdownBlock(block) {
  if (!block) return '';
  if (block.type === 'text') return block.text == null ? '' : markdown(block.text);
  if (block.type === 'list') return markdownList(block.items);
  if (!block.columns.length || !block.rows.length) return '';
  const row = cells => '| ' + cells.join(' | ') + ' |';
  return [
    row(block.columns.map(markdown)),
    row(block.columns.map(() => '---')),
    ...block.rows.map(cells => row(cells.map(markdown))),
  ].join('\n');
}

function htmlList(items) {
  return items.length ? '<ul>' + items.map(item => '<li>' + html(item) + '</li>').join('') + '</ul>' : '';
}

function htmlBlock(block) {
  if (!block) return '';
  if (block.type === 'text') return block.text == null ? '' : '<p>' + html(block.text) + '</p>';
  if (block.type === 'list') return htmlList(block.items);
  if (!block.columns.length || !block.rows.length) return '';
  const head = block.columns.map(column => '<th scope="col">' + html(column) + '</th>').join('');
  const rows = block.rows.map(row => '<tr>' + row.map(cell => '<td>' + html(cell) + '</td>').join('') + '</tr>');
  return '<table><thead><tr>' + head + '</tr></thead><tbody>' + rows.join('') + '</tbody></table>';
}

export function renderReportMarkdown(document) {
  const { title, scope, times, conclusion, metrics, findings, sections, limits } = document;
  const output = ['# ' + markdown(title)];
  if (scope) output.push(markdown(scope));
  if (times.length) output.push(markdownList(times.map(({ label, value }) => label + '：' + (value ?? '未知'))));
  if (conclusion) output.push('## 结论\n\n' + markdown(conclusion));
  if (metrics.length) output.push('## 指标\n\n' + markdownList(metrics.map(({ label, value, note }) =>
    label + '：' + (value ?? '未知') + (note ? '（' + note + '）' : ''))));
  if (findings.length) {
    output.push('## 判断');
    for (const { name, badge, supporting, opposing, condition } of findings) {
      output.push('### ' + markdown(name) + (badge ? '（' + markdown(badge) + '）' : ''));
      if (supporting.length) output.push('**支持证据**\n\n' + markdownList(supporting));
      if (opposing.length) output.push('**反面证据与风险**\n\n' + markdownList(opposing));
      if (condition) output.push(markdown(condition));
    }
  }
  for (const { title, blocks } of sections) {
    const content = blocks.map(markdownBlock).filter(Boolean);
    if (content.length) output.push('## ' + markdown(title), ...content);
  }
  if (limits.length) output.push('## 限制\n\n' + markdownList(limits));
  return output.join('\n\n') + '\n';
}

const printStyles = `
@page { size: A4; margin: 12mm; }
* { box-sizing: border-box; }
body { margin: 0 auto; padding: 18px; max-width: 190mm; background: #fff; color: #17212b;
  font: 14px/1.45 system-ui, sans-serif; overflow-wrap: anywhere; }
h1, h2, h3, p, ul, dl { margin: 0 0 .45em; }
h1 { font-size: 1.65em; }
h2 { font-size: 1.15em; border-bottom: 1px solid #d5dfe6; }
h3 { font-size: 1em; }
h1, h2, h3 { break-after: avoid; }
section, article, table { margin: .65em 0; }
ul { padding-left: 1.4em; }
dl { display: grid; grid-template-columns: auto 1fr; gap: .12em .65em; }
dt { font-weight: 600; }
dd { margin: 0; }
.evidence { display: grid; grid-auto-flow: column; grid-auto-columns: minmax(0, 1fr); gap: .7em; }
.evidence > div { background: #f5f8fa; border: 1px solid #d5dfe6; padding: .4em; }
table { width: 100%; table-layout: fixed; border-collapse: collapse; }
th, td { padding: .25em .4em; border: 1px solid #d5dfe6; text-align: left; vertical-align: top; }
th { background: #f5f8fa; }
p, li, td { white-space: pre-line; }
@media screen and (max-width: 600px) { dl { grid-template-columns: minmax(0, 1fr); } dd { margin-bottom: .3em; } }
@media print { body { padding: 0; font-size: 10pt; } .evidence, tr { break-inside: avoid; } }
`;

export function renderReportHtml(document) {
  const { title, scope, times, conclusion, metrics, findings, sections, limits } = document;
  const output = ['<h1>' + html(title) + '</h1>'];
  if (scope) output.push('<p>' + html(scope) + '</p>');
  if (times.length) output.push('<dl>' + times.map(({ label, value }) =>
    '<dt>' + html(label) + '</dt><dd>' + html(value) + '</dd>').join('') + '</dl>');
  if (conclusion) output.push('<section><h2>结论</h2><p>' + html(conclusion) + '</p></section>');
  if (metrics.length) output.push('<section><h2>指标</h2><dl>' + metrics.map(({ label, value, note }) =>
    '<dt>' + html(label) + '</dt><dd>' + html(value) + (note ? '（' + html(note) + '）' : '') + '</dd>'
  ).join('') + '</dl></section>');
  if (findings.length) {
    output.push('<section><h2>判断</h2>');
    for (const { name, badge, supporting, opposing, condition } of findings) {
      output.push('<article><h3>' + html(name) + (badge ? '（' + html(badge) + '）' : '') + '</h3>');
      if (supporting.length || opposing.length) {
        output.push('<div class="evidence">');
        if (supporting.length) output.push('<div><strong>支持证据</strong>' + htmlList(supporting) + '</div>');
        if (opposing.length) output.push('<div><strong>反面证据与风险</strong>' + htmlList(opposing) + '</div>');
        output.push('</div>');
      }
      if (condition) output.push('<p>' + html(condition) + '</p>');
      output.push('</article>');
    }
    output.push('</section>');
  }
  for (const { title, onePage, blocks } of sections) {
    if (!onePage) continue;
    const content = blocks.map(htmlBlock).join('');
    if (content) output.push('<section><h2>' + html(title) + '</h2>' + content + '</section>');
  }
  if (limits.length) output.push('<section><h2>限制</h2>' + htmlList(limits) + '</section>');
  return '<!doctype html>\n<html lang="zh-CN"><head><meta charset="utf-8"><title>' +
    html(title) + '</title><style>' + printStyles + '</style></head><body>\n' +
    output.join('\n') + '\n</body></html>\n';
}

export function sendReportExport(res, format, document) {
  const isHtml = format === 'html';
  const content = isHtml ? renderReportHtml(document) : renderReportMarkdown(document);
  const title = document.title.replace(/[\u0000-\u001f\u007f<>:"/\\|?*]/g, '_').toWellFormed();
  const encoded = encodeURIComponent(title + '.' + format)
    .replace(/['()*]/g, character => '%' + character.charCodeAt(0).toString(16).toUpperCase());
  res.statusCode = 200;
  res.setHeader('Content-Type', (isHtml ? 'text/html' : 'text/markdown') + '; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="report.' + format + '"; filename*=UTF-8\'\'' + encoded);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  if (isHtml) res.setHeader('Content-Security-Policy', csp);
  res.end(content);
}
