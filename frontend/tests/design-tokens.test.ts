// Presentation guardrail for the shared design tokens (2026-10 UI/UX refinement).
// Reads the real stylesheets and component <style> blocks as raw text through Vite (no Node types, no browser):
//  1) every var(--yfn-*) a style references is declared somewhere (an undefined token silently drops the declaration:
//     that is how the Top100 family toggle lost its hover and focus colours);
//  2) colour literals (hex / rgb[a]) live only in styles/tokens.css, as the token file header requires.
// It proves nothing about rendering; visual results still need a real browser review.
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

const sources = import.meta.glob(['../src/**/*.vue', '../src/**/*.css'], { query: '?raw', import: 'default', eager: true }) as Record<string, string>

/** The CSS a file contributes: the whole file for .css, only the <style> blocks for .vue (scripts may hold JS fallbacks). */
function styleText(path: string, text: string): string {
  if (path.endsWith('.css')) return text
  const blocks = text.match(/<style[^>]*>[\s\S]*?<\/style>/g) ?? []
  return blocks.join('\n')
}

const styles = Object.entries(sources).map(([path, text]) => ({ path, css: styleText(path, text) }))

describe('design tokens', () => {
  it('finds the stylesheets and component styles', () => {
    assert.ok(styles.some((entry) => entry.path.endsWith('styles/tokens.css')), 'tokens.css is collected')
    assert.ok(styles.filter((entry) => entry.css.length > 0).length > 50, 'component styles are collected')
  })

  it('declares every --yfn-* token that a style references', () => {
    const declared = new Set<string>()
    for (const { css } of styles) for (const match of css.matchAll(/(--yfn-[a-z0-9-]+)\s*:/g)) declared.add(match[1]!)
    const missing: string[] = []
    for (const { path, css } of styles) {
      for (const match of css.matchAll(/var\(\s*(--yfn-[a-z0-9-]+)/g)) {
        if (!declared.has(match[1]!)) missing.push(`${path}: ${match[1]}`)
      }
    }
    assert.deepEqual(missing, [])
  })

  it('keeps colour literals inside styles/tokens.css only', () => {
    const offenders: string[] = []
    for (const { path, css } of styles) {
      if (path.endsWith('styles/tokens.css')) continue
      for (const line of css.split('\n')) {
        // Only declaration values: selectors such as #main-content or #app are not colours.
        const value = line.includes(':') ? line.slice(line.indexOf(':') + 1) : ''
        if (/#[0-9a-fA-F]{3,8}\b/.test(value) || /\brgba?\(/.test(value)) offenders.push(`${path}: ${line.trim()}`)
      }
    }
    assert.deepEqual(offenders, [])
  })

  it('defines identical --yfn-* and --el-* token names across light and dark theme blocks', () => {
    const tokensCss = styles.find((entry) => entry.path.endsWith('styles/tokens.css'))?.css ?? ''
    const lightBlock = /:root,\s*:root\[data-theme='light'\]\s*\{([\s\S]*?)\n\}/.exec(tokensCss)?.[1] ?? ''
    const darkBlock = /:root\[data-theme='dark'\]\s*\{([\s\S]*?)\n\}/.exec(tokensCss)?.[1] ?? ''
    assert.match(lightBlock, /color-scheme:\s*light;/, 'light block sets color-scheme: light')
    assert.match(darkBlock, /color-scheme:\s*dark;/, 'dark block sets color-scheme: dark')
    const tokenNames = (block: string): string[] =>
      [...block.matchAll(/(--(?:yfn|el)-[a-z0-9-]+)\s*:/g)].map((m) => m[1]!).sort()
    const lightTokens = tokenNames(lightBlock)
    const darkTokens = tokenNames(darkBlock)
    assert.ok(lightTokens.length >= 180, 'full theme token palette is present')
    assert.deepEqual(lightTokens, darkTokens)
  })
})
