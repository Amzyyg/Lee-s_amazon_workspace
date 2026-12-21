// Lightweight startup controller for the single Vue application. Keeps LoginView (meta.public) and standalone Agent
// routes (meta.standalone) free of Element Plus and AppShell downloads while ensuring authenticated ERP routes load and
// install them once before navigation commits (with automatic retry if a lazy chunk load fails).
import { shallowRef, type App, type Component } from 'vue'
import type { RouteLocationNormalized, Router } from 'vue-router'
import { armFirstPageRequest } from '../api/http'
import { loadMessageFamilies, type MessageFamily } from '../i18n'
import { bindMessageBoxApp } from './messageBox'

export interface WorkbenchBootModule {
  WorkbenchShell: Component
  installWorkbench: (app: App) => Component
}

export type WorkbenchBootLoader = () => Promise<WorkbenchBootModule>

const defaultLoader: WorkbenchBootLoader = () =>
  import.meta.env.SSR ? import('./workbenchCore') : import('./workbenchBoot')

let boundApp: App | null = null
let bootPromise: Promise<Component> | null = null
let customLoader: WorkbenchBootLoader | null = null

/** Reactive shell component consumed by App.vue; populated before the first authenticated ERP navigation commits. */
export const workbenchShell = shallowRef<Component | null>(null)

/** Binds the single Vue application at startup (no duplicate app, no Element Plus imported yet). */
export function bindWorkbenchApp(app: App): void {
  boundApp = app
  bindMessageBoxApp(app)
}

/** True only for authenticated ERP workbench routes (excludes public `/login` and standalone `/agent*`). */
export function needsWorkbenchShell(to: Pick<RouteLocationNormalized, 'meta'>): boolean {
  return to.meta.public !== true && to.meta.standalone !== true
}

/**
 * Loads and installs the ERP workbench UI + AppShell once on the bound app. Concurrent calls share one promise; a rejected
 * chunk import clears `bootPromise` so a subsequent navigation retries cleanly instead of sticking in a broken state.
 */
export function ensureWorkbenchLoaded(): Promise<Component> {
  if (workbenchShell.value !== null && bootPromise !== null) return bootPromise
  if (bootPromise === null) {
    const load = customLoader ?? defaultLoader
    const attempt = load().then((mod) => {
      const shell = boundApp !== null ? mod.installWorkbench(boundApp) : mod.WorkbenchShell
      workbenchShell.value = shell
      return shell
    })
    bootPromise = attempt
    attempt.catch(() => {
      if (bootPromise === attempt) bootPromise = null
    })
  }
  return bootPromise
}

/**
 * Single production post-auth guard: once `installAuthGuard` accepts a navigation, loads that route's on-demand i18n
 * families and (for non-public, non-standalone ERP routes) the Element Plus + AppShell workbench bundle in parallel, then
 * arms the first-page request gate before navigation commits.
 */
export function installPostAuthGuard(
  router: Router,
  routeFamilies: Readonly<Record<string, readonly MessageFamily[]>>,
  requestFreeRoutes: ReadonlySet<string>,
): () => void {
  return router.beforeEach(async (to) => {
    const name = typeof to.name === 'string' ? to.name : null
    const families = name === null ? undefined : routeFamilies[name]
    const tasks: Array<Promise<unknown>> = []
    if (families !== undefined) tasks.push(loadMessageFamilies(families))
    if (needsWorkbenchShell(to)) tasks.push(ensureWorkbenchLoaded())
    if (tasks.length > 0) await Promise.all(tasks)
    if (needsWorkbenchShell(to) && (name === null || !requestFreeRoutes.has(name))) armFirstPageRequest()
    return true
  })
}

/** Test-only hooks for verifying lazy load counts, failure recovery, and clean state resets across test cases. */
export function setWorkbenchBootLoaderForTests(loader: WorkbenchBootLoader | null): void {
  customLoader = loader
}

export function resetWorkbenchForTests(): void {
  boundApp = null
  bootPromise = null
  customLoader = null
  workbenchShell.value = null
}
