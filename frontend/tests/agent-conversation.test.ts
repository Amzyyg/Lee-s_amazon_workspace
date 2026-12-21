// Assistant reply Markdown: pure parser tree and link safety.
// Offline evidence only (pure functions, no browser, no network, no model).
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { parseMarkdown, safeHref } from '../src/views/agent/agentMarkdown'

describe('Markdown parsing (assistant replies)', () => {
  const sample = [
    '# Title',
    '',
    'Intro with **bold**, *italic*, ~~gone~~ and `code`.',
    '',
    '- one',
    '- two',
    '  - nested',
    '',
    '1. first',
    '2. second',
    '',
    '> quoted',
    '',
    '---',
    '',
    '| Name | Qty |',
    '| :--- | ---: |',
    '| A | 1 |',
  ].join('\n')

  it('parses fenced code with its language, byte-exact (tabs, ampersands, angle brackets)', () => {
    const block = parseMarkdown("```python\nprint('<b>')\n\tx = 1 & 2\n```")[0]
    assert.deepEqual(block, { t: 'code', lang: 'python', text: "print('<b>')\n\tx = 1 & 2", closed: true })
  })

  it('handles longer fences, tilde fences and unterminated (streaming) fences', () => {
    assert.deepEqual(parseMarkdown('````md\n```js\nx\n```\n````')[0], { t: 'code', lang: 'md', text: '```js\nx\n```', closed: true })
    assert.deepEqual(parseMarkdown('~~~sh\nls\n~~~')[0], { t: 'code', lang: 'sh', text: 'ls', closed: true })
    assert.deepEqual(parseMarkdown('```js\nconst a = 1')[0], { t: 'code', lang: 'js', text: 'const a = 1', closed: false })
    assert.equal((parseMarkdown('inline ```not a fence``` here')[0] as { t: string }).t, 'p')
  })

  it('parses every streamed prefix without throwing, and a half-written table stays a paragraph until its header row is complete', () => {
    for (let end = 0; end <= sample.length; end += 1) assert.ok(Array.isArray(parseMarkdown(sample.slice(0, end))))
    assert.equal(parseMarkdown('| a | b |\n|---')[0]!.t, 'p')
    assert.equal(parseMarkdown('| a | b |\n|---|---|\n| 1 | 2 |')[0]!.t, 'table')
  })
})

describe('Markdown URL safety', () => {
  it('accepts only http(s) and mailto destinations', () => {
    for (const ok of ['https://example.com', 'http://example.com/a?b#c', 'mailto:a@b.co']) assert.ok(safeHref(ok), ok)
    const bad = [
      'javascript:alert(1)', ' javascript:alert(1)', 'JAVASCRIPT:x', 'data:text/html,x', 'vbscript:x', 'file:///x', '//evil', '/rel', 'rel', 'https://',
      'https://u:p@h.com', 'https://a b.com', 'https://a\u0000b.com', `https://${'a'.repeat(3000)}.com`, 'mailto:', 'mailto:no-at', 'ftp://h/x', 'ws://h', 'http://[::1',
    ]
    for (const value of bad) assert.equal(safeHref(value), null, value)
  })
})

describe('Markdown input bounds', () => {
  it('stays bounded on hostile or oversized input', () => {
    const started = Date.now()
    const hostile = ['> '.repeat(500) + 'deep', '- '.repeat(500) + 'deep', '['.repeat(6000), '*a '.repeat(6000), '`'.repeat(30000), '**'.repeat(15000), 'x'.repeat(400000), '| a |\n|---|\n'.repeat(500)]
    for (const input of hostile) assert.ok(Array.isArray(parseMarkdown(input)))
    assert.ok(Date.now() - started < 8000, 'parsing finished in a reasonable time')
    assert.equal(parseMarkdown('x'.repeat(400000))[0]!.t, 'code', 'oversized replies fall back to plain preformatted text')
  })
})
