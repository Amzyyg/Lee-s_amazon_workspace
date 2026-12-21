// Shared 3-state theme controller ('light' | 'dark' | 'system', default 'light').
// Syncs localStorage['yfn.theme'], <html data-theme="...">, and OS prefers-color-scheme changes.
import { computed, ref, type ComputedRef } from 'vue'

export const THEME_STORAGE_KEY = 'yfn.theme'
export type ThemeMode = 'light' | 'dark' | 'system'
export type ResolvedTheme = 'light' | 'dark'

export function parseThemeMode(stored: string | null | undefined): ThemeMode {
  return stored === 'dark' || stored === 'system' || stored === 'light' ? stored : 'light'
}

export function resolveTheme(stored: string | null | undefined, systemPrefersDark: boolean): ResolvedTheme {
  const mode = parseThemeMode(stored)
  if (mode === 'system') return systemPrefersDark ? 'dark' : 'light'
  return mode
}

const modeRef = ref<ThemeMode>('light')
const resolvedRef = ref<ResolvedTheme>('light')
let initialized = false

function systemPrefersDark(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-color-scheme: dark)').matches
}

function applyResolved(next: ResolvedTheme): void {
  if (typeof document !== 'undefined') {
    document.documentElement.setAttribute('data-theme', next)
  }
  resolvedRef.value = next
}

function ensureTheme(): void {
  if (initialized || typeof window === 'undefined') return
  initialized = true
  const initialMode = parseThemeMode(window.localStorage.getItem(THEME_STORAGE_KEY))
  modeRef.value = initialMode
  applyResolved(resolveTheme(initialMode, systemPrefersDark()))
  if (typeof window.matchMedia === 'function') {
    const mql = window.matchMedia('(prefers-color-scheme: dark)')
    mql.addEventListener('change', (event) => {
      if (modeRef.value === 'system') {
        applyResolved(event.matches ? 'dark' : 'light')
      }
    })
  }
}

export function setThemeMode(next: ThemeMode): void {
  ensureTheme()
  modeRef.value = next
  if (typeof window !== 'undefined') {
    window.localStorage.setItem(THEME_STORAGE_KEY, next)
  }
  applyResolved(resolveTheme(next, systemPrefersDark()))
}

export const resolvedTheme: ComputedRef<ResolvedTheme> = computed(() => {
  ensureTheme()
  return resolvedRef.value
})

export interface ThemeState {
  mode: ComputedRef<ThemeMode>
  resolved: ComputedRef<ResolvedTheme>
  setMode: (next: ThemeMode) => void
}

export function useTheme(): ThemeState {
  ensureTheme()
  return {
    mode: computed(() => modeRef.value),
    resolved: resolvedTheme,
    setMode: setThemeMode,
  }
}
