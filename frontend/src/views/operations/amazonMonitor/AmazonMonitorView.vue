<script setup lang="ts">
// Cloud monitoring dashboard: a local board header (title, three monitor modes, global collection switch, add target,
// refresh) over three date-driven desks of stored amz_monitor data. The global switch is a settings flag only: never an
// online / freshness claim. Data flow: options -> active desk (KeepAlive) -> exactly one content request per resolved query.
// The board owns its own palette (CSS custom properties on .cmb); nothing here changes global styles.
import { computed, nextTick, ref, shallowRef, useId, watch } from 'vue'
import { fetchAmzOptions } from '../../../api/amazonMonitor'
import { useRequest } from '../../../composables/useRequest'
import { t } from '../../../i18n'
import AmzAsinDay from './AmzAsinDay.vue'
import AmzKeywords from './AmzKeywords.vue'
import AmzRequestState from './AmzRequestState.vue'
import AmzShopDay from './AmzShopDay.vue'
import { AMZ_TABS, targetsOfType, type AmzLayout, type AmzTab } from './amazonMonitorModel'
import AmzCollectionSwitch from './AmzCollectionSwitch.vue'
import { useAmzSwitches } from './useAmzSwitches'
import { useAmzAutoRefresh } from './useAmzAutoRefresh'
import AmzCreateTarget from './AmzCreateTarget.vue'
import AmzManageTarget from './AmzManageTarget.vue'
import AmzTargetActions from './AmzTargetActions.vue'
import AmzGroupEditor from './AmzGroupEditor.vue'
import { UNGROUPED, useAmzGroups, type AmzLocalGroup } from './useAmzGroups'
import type { AmzOptions, AmzTarget, AmzTargetAction } from '../../../types/amazonMonitor'

const tab = ref<AmzTab>('shop')
/** Gallery first: the merchandise is the content; the ledger is the alternate view of the same response. */
const layout = ref<AmzLayout>('cards')

const options = useRequest(fetchAmzOptions)
const switches = useAmzSwitches(options)
const dialog = shallowRef<{ action: 'create'; type: AmzTab } | { action: AmzTargetAction; target: AmzTarget } | null>(null)
const { groups, selected: groupFilter, matches, persist, load: loadGroups, storageError } = useAmzGroups()
const groupEditing = ref(false)
const mutationLocked = computed(() => switches.locked.value || dialog.value !== null || groupEditing.value)
function openGroups() {
  if (mutationLocked.value) return
  loadGroups(); groupEditing.value = true
}
function commitGroups(next: AmzLocalGroup[], select: string) {
  if (persist(next)) { groupFilter.value = select; groupEditing.value = false }
}
const panel = shallowRef<{ refresh: () => void; chooseTarget: (id: string) => void; loading: boolean } | null>(null)
function refreshAll(): void {
  if (mutationLocked.value || loading.value) return
  void options.run(null)
  panel.value?.refresh()
}
useAmzAutoRefresh(refreshAll)
void options.run(null)

const data = computed(() => options.data.value)
// Preserve mounted KeepAlive desk identity & non-data UI state across options refreshes without ever rendering stale options/data.
const mountedCatalog = shallowRef<AmzOptions | null>(null)
watch(options.data, (value) => { if (value !== null) mountedCatalog.value = value }, { flush: 'sync' })
const deskMounted = computed(() => mountedCatalog.value !== null && mountedCatalog.value.targets.length > 0)
const deskActive = computed(() => data.value !== null && data.value.targets.length > 0)
const deskTargets = computed(() => mountedCatalog.value?.targets ?? [])
const shopTargets = computed(() => targetsOfType(deskTargets.value, 'shop'))
const asinTargets = computed(() => targetsOfType(deskTargets.value, 'asin'))
const keywordTargets = computed(() => targetsOfType(deskTargets.value, 'keyword'))
const shownShops = computed(() => shopTargets.value.filter(matches))
const shownKeywords = computed(() => keywordTargets.value.filter(matches))
const counts = computed<Record<AmzTab, number>>(() => {
  const fresh = data.value?.targets ?? []
  return {
    shop: targetsOfType(fresh, 'shop').length,
    asin: targetsOfType(fresh, 'asin').length,
    keyword: targetsOfType(fresh, 'keyword').length,
  }
})
const loading = computed(() => options.phase.value === 'loading' || panel.value?.loading === true)
const createSites = computed(() => data.value?.createSites ?? [])
const createReason = computed(() => switches.disabledReason.value || (createSites.value.length === 0 ? t('amz.add.unavailable') : ''))
function openCreate(): void {
  if (mutationLocked.value || createReason.value) return
  switches.notice.value = ''
  dialog.value = { type: tab.value, action: 'create' }
}
function manage(action: AmzTargetAction, target: AmzTarget): void {
  if (mutationLocked.value || (action !== 'view' && switches.disabledReason.value)) return
  switches.notice.value = ''
  dialog.value = { action, target }
}
async function targetSaved(target: AmzTarget): Promise<void> {
  const previous = dialog.value && dialog.value.action !== 'create' ? dialog.value.target.id : undefined
  const current = options.data.value
  if (current) options.data.value = { ...current, targets: previous ? current.targets.map(entry => entry.id === previous ? target : entry) : [...current.targets, target] }
  if (target.type !== 'asin' && !matches(target)) groupFilter.value = ''
  dialog.value = null
  tab.value = target.type
  switches.failed.value = false
  switches.notice.value = t(previous ? 'amz.manage.saved' : 'amz.add.saved', { name: target.name })
  await nextTick()
  if (target.id !== previous) panel.value?.chooseTarget(target.id)
  else if (target.type === 'keyword') panel.value?.refresh()
}
function targetDeleted(target: AmzTarget): void {
  const current = options.data.value
  if (current) options.data.value = { ...current, targets: current.targets.filter(entry => entry.id !== target.id) }
  dialog.value = null
  switches.failed.value = false
  switches.notice.value = t('amz.manage.deleted', { name: target.name })
}

const ids = useId()
const tabId = (value: AmzTab): string => `${ids}-tab-${value}`
const panelId = `${ids}-panel`
/** Manual activation: arrows / Home / End move focus between modes, Enter / Space (native click) switches. */
function onTabKey(event: KeyboardEvent, index: number): void {
  const last = AMZ_TABS.length - 1
  const next = event.key === 'ArrowRight' ? (index === last ? 0 : index + 1) : event.key === 'ArrowLeft' ? (index === 0 ? last : index - 1) : event.key === 'Home' ? 0 : event.key === 'End' ? last : -1
  if (next < 0) return
  event.preventDefault()
  const list = (event.currentTarget as HTMLElement | null)?.parentElement
  list?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next]?.focus()
}

const pendingSubject = computed(() => {
  const change = switches.pending.value
  return change === null ? '' : change.targetId === null ? t('amz.switch.global') : change.label
})
</script>

<template>
  <el-config-provider size="small">
    <div class="cmb">
      <header class="cmb-head">
        <div class="cmb-head__brand">
          <span class="cmb-head__mark" aria-hidden="true"><span /><span /><span /></span>
          <h1 class="cmb-head__title">{{ t('amz.title') }}</h1>
        </div>
        <div class="cmb-modes" role="tablist" :aria-label="t('amz.tabs.label')">
          <button
            v-for="(value, index) in AMZ_TABS"
            :id="tabId(value)"
            :key="value"
            type="button"
            role="tab"
            class="cmb-modes__tab"
            :aria-selected="tab === value"
            :aria-controls="panelId"
            :tabindex="tab === value ? 0 : -1"
            :data-amz="`tab-${value}`"
            @click="tab = value"
            @keydown="onTabKey($event, index)"
          >
            <span>{{ t(`amz.tab.${value}`) }}</span>
            <span v-if="data" class="cmb-modes__count">{{ counts[value] }}</span>
          </button>
        </div>
        <div class="cmb-head__controls">
          <AmzCollectionSwitch v-if="data" :enabled="data.automationEnabled" :label="t('amz.switch.global')" :reason="switches.globalReason.value" :busy="mutationLocked" @toggle="switches.ask()" />
          <el-button type="primary" data-amz="add-target" :disabled="mutationLocked || !!createReason" :title="createReason || undefined" @click="openCreate">+ {{ t(`amz.add.${tab}`) }}</el-button>
          <el-button data-amz="refresh-all" class="cmb-head__refresh" :loading="loading" :disabled="mutationLocked || loading" @click="refreshAll">{{ t('amz.refresh.now') }}</el-button>
        </div>
      </header>
      <div v-if="data && tab !== 'asin'" class="group-bar">
        <label class="group-bar__field">
          <span>{{ t('amz.group.label') }}</span>
          <select :value="groupFilter" :disabled="mutationLocked" data-amz="group-filter" @change="groupFilter = ($event.target as HTMLSelectElement).value">
            <option value="">{{ t('amz.group.all') }}</option>
            <option v-for="g in groups" :key="g.id" :value="g.id">{{ g.name }}</option>
            <option :value="UNGROUPED">{{ t('amz.group.none') }}</option>
          </select>
        </label>
        <el-button data-amz="group-manage" :disabled="mutationLocked" @click="openGroups">{{ t('amz.group.manage') }}</el-button>
        <span v-if="storageError" role="alert">{{ t('amz.group.storageError') }}</span>
      </div>

      <div v-if="switches.notice.value || (data && data.warnings.length > 0)" class="cmb-alerts">
        <p v-if="switches.notice.value" class="cmb-alert" :class="switches.failed.value ? 'cmb-alert--error' : 'cmb-alert--ok'" :role="switches.failed.value ? 'alert' : 'status'">{{ switches.notice.value }}</p>
        <ul v-if="data && data.warnings.length > 0" class="cmb-alert cmb-alert--warn" :aria-label="t('amz.options.warning')">
          <li v-for="(warning, index) in data.warnings" :key="index">{{ warning }}</li>
        </ul>
      </div>

      <div :id="panelId" class="cmb-body" role="tabpanel" :aria-labelledby="tabId(tab)">
        <AmzRequestState
          v-if="!deskActive"
          :phase="options.phase.value"
          :error="options.error.value"
          :has-data="data !== null"
          :is-empty="data !== null && data.targets.length === 0"
          :empty-title="t('amz.targets.noneAll')"
          :empty-detail="t('amz.targets.noneAllDetail')"
          @retry="refreshAll"
        />
        <div v-if="deskMounted" v-show="deskActive" class="cmb-body__panel">
          <KeepAlive>
            <AmzShopDay v-if="tab === 'shop'" key="shop" ref="panel" v-model:layout="layout" :targets="shownShops" :filtered="!!groupFilter" :suspended="!deskActive">
              <template #target-switch="{ target }">
                <AmzTargetActions v-if="target" :target="target" :reason="switches.disabledReason.value" :busy="mutationLocked" @open="manage" @toggle="switches.ask" />
              </template>
            </AmzShopDay>
            <AmzAsinDay v-else-if="tab === 'asin'" key="asin" ref="panel" v-model:layout="layout" :targets="asinTargets" :suspended="!deskActive">
              <template #target-switch="{ target }">
                <AmzTargetActions v-if="target" :target="target" :reason="switches.disabledReason.value" :busy="mutationLocked" @open="manage" @toggle="switches.ask" />
              </template>
            </AmzAsinDay>
            <AmzKeywords v-else key="keyword" ref="panel" :targets="shownKeywords" :filtered="!!groupFilter" :suspended="!deskActive">
              <template #target-switch="{ target }">
                <AmzTargetActions v-if="target" :target="target" :reason="switches.disabledReason.value" :busy="mutationLocked" @open="manage" @toggle="switches.ask" />
              </template>
            </AmzKeywords>
          </KeepAlive>
        </div>
      </div>
    </div>

    <AmzGroupEditor v-if="groupEditing && data" :groups="groups" :selected="groupFilter" :targets="data.targets" :storage-error="storageError" @commit="commitGroups" @close="groupEditing = false" />
    <AmzCreateTarget v-if="dialog?.action === 'create'" :type="dialog.type" :sites="createSites" :writable="!createReason" :global-enabled="data?.automationEnabled ?? null" @close="dialog = null" @saved="targetSaved" @reconcile="options.run(null)" />
    <AmzManageTarget v-else-if="dialog" :key="`${dialog.action}:${dialog.target.id}`" :target="dialog.target" :action="dialog.action" :sites="createSites" :writable="dialog.action === 'delete' ? !switches.disabledReason.value : !createReason" :global-enabled="data?.automationEnabled ?? null" @close="dialog = null" @saved="targetSaved" @deleted="targetDeleted" @reconcile="options.run(null)" />

    <el-dialog
      :model-value="switches.pending.value !== null"
      :title="switches.pending.value?.targetId ? `${t(switches.pending.value.enabled ? 'amz.manage.resume' : 'amz.manage.pause')} · ${pendingSubject}` : t('amz.switch.confirmTitle')"
      width="min(460px, 94vw)"
      :close-on-click-modal="false"
      :close-on-press-escape="!switches.busy.value"
      :show-close="!switches.busy.value"
      @update:model-value="switches.cancel"
    >
      <div v-if="switches.pending.value" class="cmb-confirm">
        <p class="cmb-confirm__change">
          <span class="cmb-confirm__subject">{{ pendingSubject }}</span>
          <span class="cmb-confirm__from">{{ t(switches.pending.value.enabled ? 'amz.switch.off' : 'amz.switch.on') }}</span>
          <span class="cmb-confirm__arrow" aria-hidden="true">→</span>
          <strong class="cmb-confirm__to" :class="{ 'cmb-confirm__to--off': !switches.pending.value.enabled }">{{ t(switches.pending.value.enabled ? 'amz.switch.on' : 'amz.switch.off') }}</strong>
        </p>
        <p class="cmb-confirm__text">{{ switches.confirmation.value }}</p>
      </div>
      <template #footer>
        <el-button :disabled="switches.busy.value" @click="switches.cancel">{{ t('amz.switch.cancel') }}</el-button>
        <el-button type="primary" data-amz="switch-confirm" :loading="switches.busy.value" :disabled="switches.busy.value" @click="switches.confirm">{{ t('amz.switch.confirm') }}</el-button>
      </template>
    </el-dialog>
  </el-config-provider>
</template>

<style scoped>
.cmb {
  display: flex;
  flex-direction: column;
  gap: 8px;
  min-width: 0;
  min-height: 100%;
  padding: 0 var(--yfn-canvas-px) 16px;
  background: var(--yfn-surface-app);
  color: var(--yfn-text-body);
}

/* Precision masthead: title + segmented mode tabs + global switch & actions on one compact white band. */
.cmb-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 14px;
  min-height: var(--yfn-bar-h);
  margin: 0 calc(var(--yfn-canvas-px) * -1);
  padding: 6px var(--yfn-canvas-px);
  background: var(--yfn-surface-panel);
  border-bottom: 1px solid var(--yfn-border);
}

.cmb-head__brand { display: flex; align-items: center; gap: 8px; min-width: 0; }
.cmb-head__mark { display: inline-grid; grid-template-columns: repeat(3, 3px); align-items: end; gap: 2px; height: 14px; }
.cmb-head__mark > span { display: block; border-radius: 1px; background: var(--yfn-brand-600); }
.cmb-head__mark > span:nth-child(1) { height: 6px; opacity: 0.55; }
.cmb-head__mark > span:nth-child(2) { height: 10px; opacity: 0.8; }
.cmb-head__mark > span:nth-child(3) { height: 14px; }
.cmb-head__title { margin: 0; color: var(--yfn-text-primary); font-size: var(--yfn-fs-md); font-weight: var(--yfn-fw-semibold); line-height: 20px; white-space: nowrap; }

.cmb-modes { display: inline-flex; gap: 1px; min-width: 0; padding: 2px; border-radius: var(--yfn-radius-md); background: var(--yfn-seg-track); }
.cmb-modes__tab { display: inline-flex; align-items: center; gap: 6px; min-height: 24px; padding: 0 10px; border: 0; border-radius: var(--yfn-radius-sm); background: transparent; color: var(--yfn-text-secondary); font: inherit; font-size: var(--yfn-fs-xs); font-weight: var(--yfn-fw-medium); white-space: nowrap; cursor: pointer; transition: var(--yfn-transition-colors); }
.cmb-modes__tab:hover { color: var(--yfn-text-primary); }
.cmb-modes__tab[aria-selected="true"] { background: var(--yfn-surface-panel); color: var(--yfn-brand-700); font-weight: var(--yfn-fw-semibold); box-shadow: var(--yfn-seg-shadow); }
.cmb-modes__tab:focus-visible { outline: none; box-shadow: var(--yfn-focus-ring); }
.cmb-modes__count { min-width: 18px; padding: 0 5px; border-radius: var(--yfn-radius-sm); background: var(--yfn-surface-panel); color: var(--yfn-text-secondary); font-size: 11px; font-weight: var(--yfn-fw-semibold); line-height: 16px; text-align: center; font-variant-numeric: tabular-nums; }
.cmb-modes__tab[aria-selected="true"] .cmb-modes__count { background: var(--yfn-brand-50); color: var(--yfn-brand-700); }

.cmb-head__controls { display: flex; flex-wrap: wrap; align-items: center; justify-content: flex-end; gap: 6px 8px; margin-left: auto; min-width: 0; }
.cmb-head__controls :deep(.el-button + .el-button) { margin-left: 0; }

.group-bar { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 10px; padding: 5px 10px; border: 1px solid var(--yfn-border); border-radius: var(--yfn-radius-panel); background: var(--yfn-surface-panel); font-size: var(--yfn-fs-xs); color: var(--yfn-text-secondary); }
.group-bar__field { display: inline-flex; align-items: center; gap: 6px; font-weight: var(--yfn-fw-medium); }
.group-bar select { max-width: 220px; height: 26px; padding: 0 8px; border: 1px solid var(--yfn-border-strong); border-radius: var(--yfn-radius-sm); background: var(--yfn-surface-panel); color: var(--yfn-text-primary); font: inherit; font-size: var(--yfn-fs-xs); }
.group-bar select:focus-visible { outline: none; border-color: var(--yfn-brand-500); box-shadow: var(--yfn-brand-focus-glow); }
.group-bar [role=alert] { color: var(--yfn-danger-600); }

/* Alerts belong to real write results or source warnings only; no normal-state banner. */
.cmb-alerts { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
.cmb-alert { margin: 0; padding: 5px 10px; border: 1px solid var(--yfn-border); border-left-width: 3px; border-radius: var(--yfn-radius-sm); background: var(--yfn-surface-panel); font-size: var(--yfn-fs-xs); line-height: 1.4; overflow-wrap: anywhere; }
.cmb-alert--ok { border-left-color: var(--yfn-success-600); background: var(--yfn-success-50); color: var(--yfn-trend-up-fg); }
.cmb-alert--error { border-color: var(--yfn-danger-600); background: var(--yfn-danger-50); color: var(--yfn-danger-600); }
.cmb-alert--warn { padding-left: 24px; border-left-color: var(--yfn-warning-600); background: var(--yfn-warning-50); color: var(--yfn-warning-600); }

.cmb-body, .cmb-body__panel { min-width: 0; }

.cmb-confirm { display: flex; flex-direction: column; gap: 10px; }
.cmb-confirm__change { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 10px; margin: 0; padding: 8px 10px; border: 1px solid var(--yfn-border); border-radius: var(--yfn-radius-panel); background: var(--yfn-surface-subtle); font-size: var(--yfn-fs-sm); }
.cmb-confirm__subject { flex: 1 1 100%; color: var(--yfn-text-primary); font-weight: var(--yfn-fw-semibold); overflow-wrap: anywhere; }
.cmb-confirm__from { color: var(--yfn-text-muted); text-decoration: line-through; }
.cmb-confirm__arrow { color: var(--yfn-text-muted); }
.cmb-confirm__to { color: var(--yfn-brand-700); }
.cmb-confirm__to--off { color: var(--yfn-warning-600); }
.cmb-confirm__text { margin: 0; color: var(--yfn-text-body); font-size: var(--yfn-fs-sm); line-height: 1.5; }

@media (prefers-reduced-motion: reduce) { .cmb-modes__tab { transition: none; } }
@media (max-width: 900px) {
  .cmb-head { gap: 6px 10px; }
  .cmb-modes { order: 3; flex: 1 1 100%; overflow-x: auto; scrollbar-width: thin; }
  .cmb-modes__tab { flex: 1 0 auto; justify-content: center; min-height: 28px; }
}
@media (max-width: 560px) {
  .cmb { gap: 8px; }
  .cmb-head__controls { flex: 1 1 100%; justify-content: flex-start; margin-left: 0; }
}
</style>
