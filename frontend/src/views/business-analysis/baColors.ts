// Theme-reactive palette reading --yfn-* CSS variables (blue good / amber thin / red loss; never green).
import { computed, onBeforeUnmount, onMounted, ref, type ComputedRef } from 'vue'
import { useTheme } from '../../composables/useTheme'

export type BaTone = 'pos' | 'neg' | 'warn' | 'info'

export const BA_TONE_WORDS: Record<'pos' | 'warn' | 'neg', string> = {
  pos: '健康',
  warn: '薄利',
  neg: '预警',
}

export interface BaPalette {
  pos: string
  posStrong: string
  neg: string
  warn: string
  info: string
  neutral: string
  muted: string
  grid: string
  text: string
  ink: string
  surface: string
  subtle: string
  border: string
  fontSans: string
  fontMono: string
  series: [string, string, string, string, string, string, string, string]
}

const LIGHT_FALLBACK: BaPalette = {
  pos: '#2059cf',
  posStrong: '#1c4fc0',
  neg: '#c53030',
  warn: '#b45309',
  info: '#375785',
  neutral: '#8395ad',
  muted: '#cbd7e6',
  grid: '#dce5f1',
  text: '#586c87',
  ink: '#0f1d33',
  surface: '#ffffff',
  subtle: '#f3f7fc',
  border: '#cbd7e6',
  fontSans: '"Microsoft YaHei UI", "PingFang SC", sans-serif',
  fontMono: '"Cascadia Mono", ui-monospace, monospace',
  series: ['#2059cf', '#133982', '#b45309', '#375785', '#2b74e2', '#c53030', '#4f46e5', '#7e3af2'],
}

function token(styles: CSSStyleDeclaration | null, name: string, fallback: string): string {
  const raw = styles?.getPropertyValue(name).trim()
  return raw ? raw : fallback
}

export function readBaPalette(): BaPalette {
  const styles =
    typeof window !== 'undefined' && typeof document !== 'undefined'
      ? window.getComputedStyle(document.documentElement)
      : null
  return {
    pos: token(styles, '--yfn-brand-600', LIGHT_FALLBACK.pos),
    posStrong: token(styles, '--yfn-brand-700', LIGHT_FALLBACK.posStrong),
    neg: token(styles, '--yfn-danger-600', LIGHT_FALLBACK.neg),
    warn: token(styles, '--yfn-warning-600', LIGHT_FALLBACK.warn),
    info: token(styles, '--yfn-info-600', LIGHT_FALLBACK.info),
    neutral: token(styles, '--yfn-gray-400', LIGHT_FALLBACK.neutral),
    muted: token(styles, '--yfn-gray-200', LIGHT_FALLBACK.muted),
    grid: token(styles, '--yfn-chart-grid', LIGHT_FALLBACK.grid),
    text: token(styles, '--yfn-chart-text', LIGHT_FALLBACK.text),
    ink: token(styles, '--yfn-text-primary', LIGHT_FALLBACK.ink),
    surface: token(styles, '--yfn-surface-overlay', LIGHT_FALLBACK.surface),
    subtle: token(styles, '--yfn-surface-subtle', LIGHT_FALLBACK.subtle),
    border: token(styles, '--yfn-border', LIGHT_FALLBACK.border),
    fontSans: token(styles, '--yfn-font-sans', LIGHT_FALLBACK.fontSans),
    fontMono: token(styles, '--yfn-font-mono', LIGHT_FALLBACK.fontMono),
    series: [
      token(styles, '--yfn-chart-1', LIGHT_FALLBACK.series[0]),
      token(styles, '--yfn-chart-2', LIGHT_FALLBACK.series[1]),
      token(styles, '--yfn-chart-3', LIGHT_FALLBACK.series[2]),
      token(styles, '--yfn-chart-4', LIGHT_FALLBACK.series[3]),
      token(styles, '--yfn-chart-5', LIGHT_FALLBACK.series[4]),
      token(styles, '--yfn-chart-6', LIGHT_FALLBACK.series[5]),
      token(styles, '--yfn-chart-7', LIGHT_FALLBACK.series[6]),
      token(styles, '--yfn-chart-8', LIGHT_FALLBACK.series[7]),
    ],
  }
}

export function useBaPalette(): ComputedRef<BaPalette> {
  const theme = useTheme()
  const attrTick = ref(0)
  let observer: MutationObserver | null = null

  onMounted(() => {
    attrTick.value += 1
    if (typeof MutationObserver !== 'undefined' && typeof document !== 'undefined') {
      observer = new MutationObserver(() => {
        attrTick.value += 1
      })
      observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
    }
  })

  onBeforeUnmount(() => {
    observer?.disconnect()
    observer = null
  })

  return computed(() => {
    void theme.resolved.value
    void attrTick.value
    return readBaPalette()
  })
}
