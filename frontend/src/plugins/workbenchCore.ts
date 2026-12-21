// Pure JS/Vue core of the authenticated ERP workbench (imported by ./workbenchBoot.ts alongside stylesheets in browser
// builds, and directly in DOM-free SSR unit tests where node_modules CSS entrypoints are not loaded).
import { defineComponent, h, type App, type Component } from 'vue'
import { ElConfigProvider } from 'element-plus/es/components/config-provider/index'
import AppShell from '../components/shell/AppShell.vue'
import { installElementPlus } from './elementPlus'

const installedApps = new WeakSet<App>()

export const WorkbenchShell: Component = defineComponent({
  name: 'WorkbenchShell',
  setup(_props, { slots }) {
    return () => h(ElConfigProvider, { size: 'small' }, () => h(AppShell, null, { default: () => slots.default?.() }))
  },
})

export function installWorkbench(app: App): Component {
  if (!installedApps.has(app)) {
    installedApps.add(app)
    installElementPlus(app)
  }
  return WorkbenchShell
}
