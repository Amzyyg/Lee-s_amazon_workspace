<script setup lang="ts">
// Background translation automation status (Qinglong scheduler + cached translations).
// Read-only view of server state plus three explicit actions: refresh (GET), key sync retry and a manual
// full-missing dispatch. No polling, no timer, no automatic resubmission after an unknown outcome.
import { computed, onBeforeUnmount, onMounted, ref, shallowRef } from 'vue'
import { ElPopconfirm as epPopconfirm } from 'element-plus/es/components/popconfirm/index'
import { toApiError } from '../../api/http'
import { syncModelSettings } from '../../api/modelSettings'
import {
  fetchTranslationAutomation,
  isTranslationAutomationUnavailable,
  runTranslationAutomation,
  type TranslationAutomationStatus,
} from '../../api/translations'
import { t, type MessageKey } from '../../i18n'
import { registerLocalElementPlus } from '../../plugins/elementPlus'
import 'element-plus/theme-chalk/el-popconfirm.css'

registerLocalElementPlus(epPopconfirm)

type ActionKind = 'sync' | 'run'

const status = shallowRef<TranslationAutomationStatus | null>(null)
const loading = ref(false)
const action = ref<ActionKind | ''>('')
const error = ref('')
const notice = ref('')
const uncertain = ref(false)
const unavailable = ref(false)
const unavailableReason = ref('')
let controller: AbortController | null = null

const busy = computed(() => action.value !== '')
const locked = computed(() => loading.value || busy.value || uncertain.value || !status.value || unavailable.value)
const lastRun = computed(() => status.value?.lastRun ?? null)
const syncLabel = computed(() => (status.value ? t(`automation.sync.${status.value.sync.state}` as MessageKey) : ''))
const syncTagType = computed(() => {
  const state = status.value?.sync.state
  return state === 'synced' ? 'success' : state === 'failed' ? 'danger' : state === 'pending' ? 'warning' : 'info'
})
const scheduleLabel = computed(() => {
  const schedule = status.value?.schedule
  if (!schedule) return ''
  if (!schedule.configured) return t('automation.scheduleMissing')
  return schedule.enabled
    ? t('automation.scheduleEnabled', { minutes: status.value?.intervalMinutes ?? 0 })
    : t('automation.scheduleDisabled')
})
const runLabel = computed(() => (lastRun.value ? t(`automation.run.${lastRun.value.status}` as MessageKey) : ''))

/** Cache-only status read (GET). Also used to reflect newly translated terms without refetching reports. */
async function load(): Promise<void> {
  controller?.abort()
  const active = new AbortController()
  controller = active
  loading.value = true
  try {
    const result = await fetchTranslationAutomation(active.signal)
    if (active.signal.aborted) return
    status.value = result
    unavailable.value = false
    unavailableReason.value = ''
    error.value = ''
    uncertain.value = false
  } catch (caught) {
    if (active.signal.aborted) return
    const api = toApiError(caught)
    if (api.kind === 'aborted') return
    status.value = null
    unavailable.value = isTranslationAutomationUnavailable(api)
    unavailableReason.value = unavailable.value ? [api.code, api.reason].filter(Boolean).join(' · ') : ''
    error.value = unavailable.value ? '' : `${t('automation.loadFailed')} ${api.reason ?? api.code ?? api.message}`
  } finally {
    if (controller === active) loading.value = false
  }
}

/** One explicit action; an unknown network/timeout/invalid outcome is never retried automatically. */
async function perform<T>(kind: ActionKind, work: (signal: AbortSignal) => Promise<T>): Promise<T | null> {
  if (locked.value) return null
  controller?.abort()
  const active = new AbortController()
  controller = active
  action.value = kind
  error.value = ''
  notice.value = ''
  uncertain.value = false
  try {
    const value = await work(active.signal)
    if (active.signal.aborted) return null
    return value
  } catch (caught) {
    if (active.signal.aborted) return null
    const api = toApiError(caught)
    uncertain.value = api.kind === 'network' || api.kind === 'timeout' || api.kind === 'invalid'
    error.value = uncertain.value
      ? t('automation.unknown')
      : `${t('automation.actionFailed')} ${[api.code, api.reason].filter(Boolean).join(' · ') || api.message}`
    return null
  } finally {
    if (action.value === kind) action.value = ''
  }
}

async function syncNow(): Promise<void> {
  const result = await perform('sync', signal => syncModelSettings(signal))
  if (!result) return
  notice.value = t('automation.syncAccepted')
  await load()
}

async function runNow(): Promise<void> {
  const result = await perform('run', signal => runTranslationAutomation(signal))
  if (!result) return
  notice.value = result.alreadyRunning ? t('automation.runAlreadyRunning') : t('automation.runAccepted')
  await load()
}

onMounted(() => { void load() })
onBeforeUnmount(() => controller?.abort())
defineExpose({ refresh: load })
</script>

<template>
  <section class="automation" :aria-label="t('automation.title')">
    <header class="automation__head">
      <div class="automation__head-left">
        <h3 class="automation__title">{{ t('automation.title') }}</h3>
        <el-tag v-if="status" size="small" :type="status.enabled ? 'success' : 'info'">{{ status.enabled ? t('automation.enabled') : t('automation.disabled') }}</el-tag>
        <el-tag v-if="status" size="small" :type="syncTagType">{{ syncLabel }}</el-tag>
        <el-tag v-if="status" size="small" :type="status.schedule.configured && status.schedule.enabled ? 'success' : 'info'">{{ scheduleLabel }}</el-tag>
      </div>
      <el-button size="small" :loading="loading" :disabled="busy" @click="load">{{ t('automation.refresh') }}</el-button>
    </header>

    <div class="automation__body">
      <el-alert v-if="unavailable" type="info" :closable="false" :title="[t('automation.unavailable'), unavailableReason].filter(Boolean).join(' ')" />
      <el-alert v-else-if="error" type="error" :closable="false" :title="error" />
      <p v-if="uncertain" class="automation__status automation__status--warn" role="status">{{ t('automation.refreshFirst') }}</p>
      <p v-else-if="notice" class="automation__status automation__status--ok" role="status">{{ notice }}</p>
      <p v-if="loading && !status" class="automation__hint" role="status">{{ t('automation.loading') }}</p>
      <p class="automation__note">{{ t('automation.note', { minutes: status?.intervalMinutes ?? 10 }) }}</p>
      <p v-if="status && !status.schedule.configured" class="automation__status automation__status--warn" role="status">{{ t('automation.scheduleMissingNote') }}</p>

      <template v-if="status">
        <dl class="automation__counts">
          <div class="automation__kpi"><dt>{{ t('automation.countTotal') }}</dt><dd class="yfn-num">{{ status.counts.total }}</dd></div>
          <div class="automation__kpi"><dt>{{ t('automation.countCached') }}</dt><dd class="yfn-num is-good">{{ status.counts.cached }}</dd></div>
          <div class="automation__kpi"><dt>{{ t('automation.countPending') }}</dt><dd class="yfn-num">{{ status.counts.pending }}</dd></div>
          <div class="automation__kpi"><dt>{{ t('automation.countFailed') }}</dt><dd class="yfn-num" :class="{ 'is-bad': status.counts.failed > 0 }">{{ status.counts.failed }}</dd></div>
          <div class="automation__kpi"><dt>{{ t('automation.countExcluded') }}</dt><dd class="yfn-num">{{ status.counts.excluded }}</dd></div>
        </dl>

        <div class="automation__toolbar">
          <div class="automation__meta">
            <span v-if="status.sync.desiredRevision || status.sync.appliedRevision" class="automation__chip yfn-mono">
              {{ t('automation.syncRevisions', { applied: status.sync.appliedRevision ?? '—', desired: status.sync.desiredRevision ?? '—' }) }}
            </span>
            <span v-if="status.sync.lastSyncedAt" class="automation__chip yfn-num">{{ t('automation.lastSyncedAt', { at: status.sync.lastSyncedAt }) }}</span>
            <span v-if="status.sync.errorCode" class="automation__chip is-bad">{{ t('automation.errorCode', { code: status.sync.errorCode }) }}</span>
            <span v-if="status.schedule.reason" class="automation__chip">{{ t('automation.scheduleReason', { reason: status.schedule.reason }) }}</span>
            <code v-if="status.schedule.configured && status.schedule.cron" class="automation__cron">{{ status.schedule.cron }}</code>
          </div>
          <div class="automation__actions">
            <el-button size="small" :loading="action === 'sync'" :disabled="locked" @click="syncNow">{{ t('automation.sync') }}</el-button>
            <el-popconfirm
              :title="t('automation.runConfirm')"
              :width="340"
              :confirm-button-text="t('automation.run')"
              :cancel-button-text="t('models.cancel')"
              :disabled="locked"
              @confirm="runNow"
            >
              <template #reference>
                <el-button size="small" type="primary" :loading="action === 'run'" :disabled="locked">{{ t('automation.run') }}</el-button>
              </template>
            </el-popconfirm>
          </div>
        </div>

        <div class="automation__run">
          <div class="automation__run-head">
            <strong>{{ t('automation.lastRun') }}</strong>
            <template v-if="lastRun">
              <span class="automation__run-badge">{{ runLabel }}</span>
              <span class="yfn-num yfn-muted">{{ lastRun.startedAt }}<template v-if="lastRun.finishedAt"> ~ {{ lastRun.finishedAt }}</template></span>
              <span class="yfn-num">{{ t('automation.runCounts', { translated: lastRun.translated, failed: lastRun.failed }) }}</span>
            </template>
            <span v-else class="yfn-muted">{{ t('automation.noRun') }}</span>
          </div>
          <ul v-if="lastRun && lastRun.channels.length" class="automation__channels">
            <li v-for="(channel, index) in lastRun.channels" :key="`${index}-${channel.channel}-${channel.model ?? ''}`">
              {{ t('automation.channelResult', { channel: channel.channel, model: channel.model ?? '—', translated: channel.translated, failed: channel.failed }) }}
              <span v-if="channel.errorCode" class="automation__errcode"> · {{ t('automation.errorCode', { code: channel.errorCode }) }}</span>
            </li>
          </ul>
        </div>
      </template>
    </div>
  </section>
</template>

<style scoped>
.automation {
  display: flex;
  flex-direction: column;
  border: 1px solid var(--yfn-border);
  border-radius: var(--yfn-radius-md);
  background: var(--yfn-surface-subtle);
  overflow: hidden;
}

.automation__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 6px 10px;
  padding: 6px 10px;
  background: var(--yfn-surface-head);
  border-bottom: 1px solid var(--yfn-border-subtle);
}

.automation__head-left {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
}

.automation__title {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: var(--yfn-fs-base);
  font-weight: var(--yfn-fw-bold);
  margin: 0;
  color: var(--yfn-text-primary);
}

.automation__title::before {
  content: '';
  width: 3px;
  height: 11px;
  border-radius: 2px;
  background: var(--yfn-brand-600);
  flex-shrink: 0;
}

.automation__body {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 8px 10px;
}

.automation__counts {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(112px, 1fr));
  gap: 6px;
  margin: 0;
}

.automation__kpi {
  display: flex;
  flex-direction: column;
  gap: 1px;
  padding: 6px 8px;
  border: 1px solid var(--yfn-border-subtle);
  border-radius: var(--yfn-radius-sm);
  background: var(--yfn-surface-panel);
}

.automation__counts dt {
  color: var(--yfn-text-muted);
  font-size: var(--yfn-fs-xs);
}

.automation__counts dd {
  margin: 0;
  font-size: var(--yfn-fs-md);
  font-weight: var(--yfn-fw-bold);
  color: var(--yfn-text-primary);
  font-variant-numeric: tabular-nums;
}

.automation__counts dd.is-good {
  color: var(--yfn-success-600);
}

.automation__counts dd.is-bad {
  color: var(--yfn-danger-600);
}

.automation__note,
.automation__hint {
  margin: 0;
  color: var(--yfn-text-secondary);
  font-size: var(--yfn-fs-xs);
  overflow-wrap: anywhere;
}

.automation__status {
  margin: 0;
  padding: 5px 8px;
  border-radius: var(--yfn-radius-sm);
  font-size: var(--yfn-fs-xs);
  font-weight: var(--yfn-fw-medium);
}

.automation__status--warn {
  border: 1px solid var(--yfn-warning-border);
  border-left: 3px solid var(--yfn-warning-600);
  background: var(--yfn-warning-50);
  color: var(--yfn-warning-600);
}

.automation__status--ok {
  border: 1px solid var(--yfn-success-border);
  border-left: 3px solid var(--yfn-success-600);
  background: var(--yfn-success-50);
  color: var(--yfn-success-600);
}

.automation__toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 6px 12px;
}

.automation__meta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 5px;
  min-width: 0;
}

.automation__chip,
.automation__cron {
  padding: 1px 6px;
  border: 1px solid var(--yfn-border);
  border-radius: var(--yfn-radius-sm);
  background: var(--yfn-surface-panel);
  font-size: var(--yfn-fs-xs);
  color: var(--yfn-text-secondary);
}

.automation__chip.is-bad {
  border-color: var(--yfn-danger-border);
  background: var(--yfn-danger-50);
  color: var(--yfn-danger-600);
}

.automation__cron {
  font-family: var(--yfn-font-mono);
  color: var(--yfn-brand-700);
}

.automation__actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  margin-left: auto;
}

.automation__run {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 6px 8px;
  border: 1px solid var(--yfn-border-subtle);
  border-radius: var(--yfn-radius-sm);
  background: var(--yfn-surface-panel);
  font-size: var(--yfn-fs-xs);
}

.automation__run-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px 10px;
}

.automation__run-badge {
  padding: 0 6px;
  border: 1px solid var(--yfn-brand-200);
  border-radius: var(--yfn-radius-sm);
  background: var(--yfn-brand-50);
  color: var(--yfn-brand-600);
  font-weight: var(--yfn-fw-semibold);
}

.automation__channels {
  margin: 0;
  padding-left: 16px;
  color: var(--yfn-text-secondary);
}

.automation__errcode {
  color: var(--yfn-danger-600);
}
</style>
