// Standalone on-demand MessageBox loader. Kept free of static Element Plus imports so SessionControl (shared by the
// standalone Agent header and the ERP top bar) never pulls ELEMENT_COMPONENTS into the startup or Agent bundles.
import type { App } from 'vue'

/** The MessageBox service surface, typed from its public entrypoint without importing it at startup. */
export type MessageBoxService = (typeof import('element-plus/es/components/message-box/index'))['ElMessageBox']

let boundApp: App | null = null
let messageBoxLoad: Promise<MessageBoxService> | null = null
const localeReadyApps = new WeakSet<App>()

/** Binds the single Vue application instance so on-demand confirmations inherit its app context. */
export function bindMessageBoxApp(app: App): void {
  boundApp = app
}

/** Marks that `provideGlobalConfig({ locale: zhCn })` has already been installed on `app`. */
export function markMessageBoxLocaleReady(app: App): void {
  localeReadyApps.add(app)
}

/**
 * Loads the shared MessageBox service + CSS on first confirmation, provides zh-CN locale if `installElementPlus` has not
 * run yet (e.g. direct standalone Agent logout with a running stream), and binds `app.use(service)` once. Retries on failure.
 */
export function loadMessageBox(): Promise<MessageBoxService> {
  if (messageBoxLoad === null) {
    const cssTask = import.meta.env.SSR
      ? Promise.resolve()
      : Promise.all([
          import('element-plus/theme-chalk/base.css'),
          import('element-plus/theme-chalk/el-button.css'),
          import('element-plus/theme-chalk/el-input.css'),
          import('element-plus/theme-chalk/el-overlay.css'),
          import('element-plus/theme-chalk/el-message-box.css'),
        ])
    const attempt = Promise.all([
      import('element-plus/es/components/message-box/index'),
      import('element-plus/es/components/config-provider/index'),
      import('element-plus/es/locale/lang/zh-cn'),
      cssTask,
    ]).then(([mbMod, cfgMod, localeMod]) => {
      const service = mbMod.ElMessageBox
      if (boundApp !== null) {
        if (!localeReadyApps.has(boundApp)) {
          localeReadyApps.add(boundApp)
          cfgMod.provideGlobalConfig({ locale: localeMod.default }, boundApp, true)
        }
        boundApp.use(service)
      }
      return service
    })
    messageBoxLoad = attempt
    attempt.catch(() => {
      if (messageBoxLoad === attempt) messageBoxLoad = null
    })
  }
  return messageBoxLoad
}
