// Explicit Element Plus registration: ONLY the components/services the app templates and scripts actually use.
// Replaces `app.use(ElementPlus)` (which pulls every component, directive and service into the startup bundle).
// Component modules are imported from the installed public `element-plus/es/components/<name>/index` entrypoints; their
// stylesheets are imported separately in ./elementPlusStyles.ts (kept apart because CSS cannot be loaded by the Node
// test runner, while this module must stay importable there).
//
// Maintenance: when a template starts using another `<el-*>` tag, add it here AND in ./elementPlusStyles.ts.
// tests/shared-performance.test.ts scans src/ and fails when a used tag, directive or service is not registered.
import type { App, Plugin } from 'vue'
import zhCn from 'element-plus/es/locale/lang/zh-cn'
import { ElAlert } from 'element-plus/es/components/alert/index'
import { ElButton } from 'element-plus/es/components/button/index'
import { ElCheckbox, ElCheckboxGroup } from 'element-plus/es/components/checkbox/index'
import { ElCollapse, ElCollapseItem } from 'element-plus/es/components/collapse/index'
import { ElConfigProvider, provideGlobalConfig } from 'element-plus/es/components/config-provider/index'
import { ElDatePicker } from 'element-plus/es/components/date-picker/index'
import { ElDialog } from 'element-plus/es/components/dialog/index'
import { ElDrawer } from 'element-plus/es/components/drawer/index'
import { ElEmpty } from 'element-plus/es/components/empty/index'
import { ElImage } from 'element-plus/es/components/image/index'
import { ElInput } from 'element-plus/es/components/input/index'
import { ElMessageBox } from 'element-plus/es/components/message-box/index'
import { ElPagination } from 'element-plus/es/components/pagination/index'
import { ElPopconfirm } from 'element-plus/es/components/popconfirm/index'
import { ElPopover } from 'element-plus/es/components/popover/index'
import { ElProgress } from 'element-plus/es/components/progress/index'
import { ElRadio, ElRadioButton, ElRadioGroup } from 'element-plus/es/components/radio/index'
import { ElOption, ElSelect } from 'element-plus/es/components/select/index'
import { ElSwitch } from 'element-plus/es/components/switch/index'
import { ElTable, ElTableColumn } from 'element-plus/es/components/table/index'
import { ElTabPane, ElTabs } from 'element-plus/es/components/tabs/index'
import { ElTag } from 'element-plus/es/components/tag/index'
import { ElTooltip } from 'element-plus/es/components/tooltip/index'
import { ElTreeSelect } from 'element-plus/es/components/tree-select/index'

/** Components registered globally (resolved by templates as `<el-*>`). */
export const ELEMENT_COMPONENTS: readonly Plugin[] = [
  ElAlert,
  ElButton,
  ElCheckbox,
  ElCheckboxGroup,
  ElCollapse,
  ElCollapseItem,
  ElConfigProvider,
  ElDatePicker,
  ElDialog,
  ElDrawer,
  ElEmpty,
  ElImage,
  ElInput,
  ElOption,
  ElPagination,
  ElPopconfirm,
  ElPopover,
  ElProgress,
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
  ElTreeSelect,
]

/**
 * Programmatic services. `ElMessageBox` is imported by views straight from its public entrypoint; `app.use` binds the
 * service to this app's context so its dialog inherits the global locale. No `v-loading`, `ElMessage`, `ElNotification`
 * or `ElLoading` use exists in src/ (guarded by the registration test).
 */
export const ELEMENT_SERVICES: readonly Plugin[] = [ElMessageBox]

/** Same effect as `app.use(ElementPlus, { locale: zhCn })` for the registered subset: default locale zh-CN, global config. */
export function installElementPlus(app: App): void {
  for (const component of ELEMENT_COMPONENTS) app.use(component)
  for (const service of ELEMENT_SERVICES) app.use(service)
  provideGlobalConfig({ locale: zhCn }, app, true)
}
