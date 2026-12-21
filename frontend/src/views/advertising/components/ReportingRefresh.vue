<script setup lang="ts">
// Legacy "update reporting data" entry points, kept inside the advertising workflow.
// It reuses the EXISTING fixed collection actions, gating, confirmation and pending/running/history mechanism
// (stores/collection.ts, the same Start flow as the Collection page). Nothing is started by rendering this component:
// only an explicit, confirmed click sends { capabilityKey } of a fixed action. No job ids, windows or new tasks.
// recentTwoDayAdsSales now updates yesterday/today advertising only; the historical key is retained for task binding.
// salesYesterdayToday updates yesterday/today sales through the same fixed-task UI.
import { loadMessageBox } from '../../../plugins/elementPlus'
import { computed, onMounted, onUnmounted, watch } from 'vue'
import CapabilityGate from '../../../components/state/CapabilityGate.vue'
import TagBadge from '../../../components/value/TagBadge.vue'
import { t, type MessageKey } from '../../../i18n'
import { useCollectionStore } from '../../../stores/collection'
import { ACTIVE_RUN_STATES, type CollectionCapabilityKey, type RunState } from '../../../types/collection'
import { formatTimestamp } from '../../../utils/format'

const emit = defineEmits<{ completed: [] }>()

const props = withDefaults(defineProps<{ capability?: CollectionCapabilityKey }>(), { capability: 'recentTwoDayAdsSales' })
const KEYS = computed<readonly CollectionCapabilityKey[]>(() => [props.capability])
const collection = useCollectionStore()
onMounted(() => collection.startPolling())
onUnmounted(() => collection.stopPolling())

const runs = computed(() => KEYS.value.map((key) => ({ key, run: collection.latestRun(key), capability: collection.capability(key), gate: collection.startGate(key) })))
const activeCount = computed(() => runs.value.filter((entry) => entry.run && ACTIVE_RUN_STATES.includes(entry.run.state)).length)

// A fixed action that was running and has now finished successfully (or partially) means new data: the page re-queries.
const states = computed(() => runs.value.map((entry) => `${entry.run?.runId ?? ''}:${entry.run?.state ?? ''}`).join('|'))
const lastState = new Map<string, RunState>()
watch(
  states,
  () => {
    let done = false
    for (const { key, run } of runs.value) {
      if (!run) continue
      const id = `${key}:${run.runId}`
      const before = lastState.get(id)
      if (before !== undefined && ACTIVE_RUN_STATES.includes(before) && (run.state === 'succeeded' || run.state === 'partial')) done = true
      lastState.set(id, run.state)
    }
    if (done) emit('completed')
  },
  { immediate: true },
)

const tone = (state: RunState) => (state === 'succeeded' ? 'success' : state === 'failed' ? 'danger' : state === 'partial' ? 'warning' : 'info')

async function start(key: CollectionCapabilityKey): Promise<void> {
  try {
    const messageBox = await loadMessageBox()
    await messageBox.confirm(t('collection.confirm.body'), t('collection.confirm.title', { task: t(`collection.task.${key}` as MessageKey) }), {
      confirmButtonText: t('collection.confirm.ok'),
      cancelButtonText: t('common.cancel'),
      type: 'info',
    })
  } catch {
    return
  }
  await collection.requestRun(key)
}
</script>

<template>
  <el-popover trigger="click" placement="bottom-end" :width="440">
    <template #reference>
      <el-button size="small" :aria-label="t(`collection.task.${props.capability}` as MessageKey)">
        {{ t(`collection.task.${props.capability}` as MessageKey) }}
        <span v-if="activeCount > 0" class="ads-chip ads-chip--info rr__count">{{ t('ads.refresh.running', { count: activeCount }) }}</span>
      </el-button>
    </template>
    <div class="rr">
      <p class="ads-sub">{{ t('ads.refresh.intro') }}</p>
      <article v-for="entry in runs" :key="entry.key" class="rr__task">
        <header>
          <strong>{{ t(`collection.task.${entry.key}` as MessageKey) }}</strong>
          <TagBadge v-if="entry.run" :label="t(`runState.${entry.run.state}` as MessageKey)" :tone="tone(entry.run.state)" />
        </header>
        <p class="ads-sub">{{ entry.capability?.windowDescription ?? t('collection.windowUnknown') }}</p>
        <p v-if="entry.run" class="ads-sub yfn-num">
          {{ t('collection.startedAt') }}: {{ formatTimestamp(entry.run.startedAt) ?? t('collection.notStarted') }} ·
          {{ t('collection.finishedAt') }}: {{ formatTimestamp(entry.run.finishedAt) ?? t('collection.notFinished') }}
          <template v-if="entry.run.window"> · {{ t('collection.runWindowValue', { start: entry.run.window.start, end: entry.run.window.end }) }}</template>
        </p>
        <p v-if="entry.run?.errorSummary" class="rr__err">{{ entry.run.errorSummary }}</p>
        <p v-else-if="!entry.run" class="ads-sub">{{ t('collection.noRuns') }}</p>
        <p v-if="collection.isUnconfirmed(entry.key)" class="ads-notice" role="status">{{ t('collection.unconfirmedNotice') }}</p>
        <p v-if="collection.startErrors[entry.key]" class="rr__err" role="alert">
          {{ t('collection.startFailed', { reason: collection.startErrors[entry.key]?.reason ?? collection.startErrors[entry.key]?.message ?? '' }) }}
        </p>
        <div class="rr__actions">
          <CapabilityGate :gate="entry.gate" v-slot="{ disabled, describedBy }">
            <el-button type="primary" size="small" :disabled="disabled" :aria-describedby="describedBy" @click="start(entry.key)">{{ t('collection.start') }}</el-button>
          </CapabilityGate>
          <el-button size="small" @click="collection.refresh()">{{ t('collection.checkStatus') }}</el-button>
        </div>
      </article>
      <RouterLink :to="{ name: 'collection' }" class="rr__link">{{ t('ads.refresh.history') }}</RouterLink>
    </div>
  </el-popover>
</template>

<style scoped>
.rr {
  display: flex;
  flex-direction: column;
  gap: var(--yfn-space-3);
}

.rr__task {
  display: flex;
  flex-direction: column;
  gap: var(--yfn-space-1);
  padding: var(--yfn-space-2);
  border: 1px solid var(--yfn-border);
  border-radius: var(--yfn-radius-sm);
}

.rr__task header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--yfn-space-2);
}

.rr__task p {
  margin: 0;
}

.rr__actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--yfn-space-2);
}

.rr__err {
  color: var(--yfn-danger-600);
  overflow-wrap: anywhere;
}

.rr__count {
  margin-left: 6px;
}
</style>
