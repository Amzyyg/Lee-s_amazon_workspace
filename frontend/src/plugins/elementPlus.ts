// Explicit Element Plus registration: startup keeps shared shell / default-landing controls eager, while low-frequency
// route-only widgets register locally in their consumer SFCs (with their public `style/css` entrypoints) and MessageBox
// loads both its JS service and CSS on first confirmation.
import type { App, Plugin } from 'vue'
import zhCn from 'element-plus/es/locale/lang/zh-cn'
import { ElAlert } from 'element-plus/es/components/alert/index'
import { ElButton } from 'element-plus/es/components/button/index'
import { ElCheckbox, ElCheckboxGroup } from 'element-plus/es/components/checkbox/index'
import { ElConfigProvider, provideGlobalConfig } from 'element-plus/es/components/config-provider/index'
import { ElDatePicker } from 'element-plus/es/components/date-picker/index'
import { ElDialog } from 'element-plus/es/components/dialog/index'
import { ElDrawer } from 'element-plus/es/components/drawer/index'
import { ElInput } from 'element-plus/es/components/input/index'
import { ElPagination } from 'element-plus/es/components/pagination/index'
import { ElPopover } from 'element-plus/es/components/popover/index'
import { ElRadio, ElRadioButton, ElRadioGroup } from 'element-plus/es/components/radio/index'
import { ElOption, ElSelect } from 'element-plus/es/components/select/index'
import { ElSwitch } from 'element-plus/es/components/switch/index'
import { ElTable, ElTableColumn } from 'element-plus/es/components/table/index'
import { ElTabPane, ElTabs } from 'element-plus/es/components/tabs/index'
import { ElTag } from 'element-plus/es/components/tag/index'
import { ElTooltip } from 'element-plus/es/components/tooltip/index'
import { bindMessageBoxApp, loadMessageBox, markMessageBoxLocaleReady, type MessageBoxService } from './messageBox'

export { bindMessageBoxApp, loadMessageBox, type MessageBoxService }

/** Components registered globally when the authenticated ERP workbench boots (resolved by templates as `<el-*>`). */
export const ELEMENT_COMPONENTS: readonly Plugin[] = [
  ElAlert,
  ElButton,
  ElCheckbox,
  ElCheckboxGroup,
  ElConfigProvider,
  ElDatePicker,
  ElDialog,
  ElDrawer,
  ElInput,
  ElOption,
  ElPagination,
  ElPopover,
  ElRadio,
  ElRadioButton,
  ElRadioGroup,
  ElSelect,
  ElSwitch,
  ElTabPane,
  ElTable,
  ElTableColumn,
  ElTabs,
  ElTag,
  ElTooltip,
]

/** Low-frequency `<el-*>` components co-located with their consumer SFCs mapped to required `element-plus/theme-chalk/*.css`. */
export const LOCAL_ELEMENT_COMPONENTS: Readonly<Record<string, readonly string[]>> = {
  ElCollapse: ['el-collapse.css', 'el-collapse-item.css'],
  ElCollapseItem: ['el-collapse.css', 'el-collapse-item.css'],
  ElEmpty: ['el-empty.css'],
  ElImage: ['el-image-viewer.css', 'el-image.css'],
  ElInputNumber: ['el-input-number.css'],
  ElPopconfirm: ['el-popconfirm.css'],
  ElProgress: ['el-progress.css'],
  ElTreeSelect: ['el-text.css', 'el-tree.css', 'el-tree-select.css'],
}

/**
 * Programmatic services are not registered at startup. `loadMessageBox` (./messageBox.ts) imports MessageBox + CSS on the
 * first confirmation and binds it to this app's context so its dialog inherits the global zh-CN locale.
 */
export const ELEMENT_SERVICES: readonly Plugin[] = []

let installedApp: App | null = null
const registeredLocalComponents = new Set<Plugin>()

/**
 * Registers a route-local Element Plus component plugin on the installed app without shadowing DOM-free test stubs when
 * `installElementPlus` was not run. Stylesheets are statically co-located in the consumer SFC.
 */
export function registerLocalElementPlus(component: Plugin): void {
  registeredLocalComponents.add(component)
  if (installedApp !== null) installedApp.use(component)
}

/** Same effect as `app.use(ElementPlus, { locale: zhCn })` for the registered subset: default locale zh-CN, global config. */
export function installElementPlus(app: App): void {
  installedApp = app
  bindMessageBoxApp(app)
  for (const component of ELEMENT_COMPONENTS) app.use(component)
  for (const component of registeredLocalComponents) app.use(component)
  for (const service of ELEMENT_SERVICES) app.use(service)
  provideGlobalConfig({ locale: zhCn }, app, true)
  markMessageBoxLocaleReady(app)
}
