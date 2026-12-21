<script setup lang="ts">
// One fixed collection task (AC-COL-02..10). Start is gated with a visible reason and confirmed;
// the request carries only the capability key. Never presented as an ERP change.
import { loadMessageBox } from '../../plugins/elementPlus'
import { computed } from 'vue'
import CapabilityGate from '../../components/state/CapabilityGate.vue'
import TagBadge from '../../components/value/TagBadge.vue'
import { t, type MessageKey } from '../../i18n'
import type { BadgeTone } from '../../components/value/badge'
import { useCollectionStore } from '../../stores/collection'
import type { CollectionBlockCode, CollectionCapabilityKey } from '../../types/collection'
import RunLifecycle from './RunLifecycle.vue'

const props = defineProps<{ capabilityKey: CollectionCapabilityKey }>()

const collection = useCollectionStore()
const capability = computed(() => collection.capability(props.capabilityKey))
const run = computed(() => collection.latestRun(props.capabilityKey))
const gate = computed(() => collection.startGate(props.capabilityKey))
const startError = computed(() => collection.startErrors[props.capabilityKey] ?? null)
const labelKey = computed(() => `collection.task.${props.capabilityKey}` as MessageKey)

// v1.2 (DESIGN_APPROVAL_V1_2 4.5): server-reported block cause, shown next to the availability badge.
// The reason text stays under Start (CapabilityGate). The client never derives a cause or enables Start from it.
const BLOCK_TONES: Record<CollectionBlockCode, BadgeTone> = {
  backfillActive: 'warning',
  sourceIncomplete: 'warning',
  timezoneUnverified: 'warning',
  schedulerUnreachable: 'danger',
  notConfigured: 'neutral',
  activeRun: 'info',
  other: 'neutral',
}
const block = computed(() => {
  const code = capability.value?.blockCode ?? null
  if (code === null || capability.value?.available) return null
  return { label: t(`collection.block.${code}` as MessageKey), tone: BLOCK_TONES[code] }
})

async function start(): Promise<void> {
  try {
    const messageBox = await loadMessageBox()
    await messageBox.confirm(t('collection.confirm.body'), t('collection.confirm.title', { task: t(labelKey.value) }), {
      confirmButtonText: t('collection.confirm.ok'),
      cancelButtonText: t('common.cancel'),
      type: 'info',
    })
  } catch {
    return
  }
  await collection.requestRun(props.capabilityKey)
}
</script>

<template>
  <article
    class="task yfn-panel"
    :class="{
      'task--ok': capability?.available && !startError,
      'task--warn': !startError && block?.tone === 'warning',
      'task--danger': !!startError || block?.tone === 'danger',
    }"
  >
    <div class="task__main">
      <div class="task__titles">
        <div class="task__title-line">
          <h2 class="task__title">{{ t(labelKey) }}</h2>
          <TagBadge
            :label="capability === null ? t('collection.notDeclared') : capability.available ? t('collection.available') : t('collection.unavailable')"
            :tone="capability?.available ? 'success' : 'neutral'"
          />
          <TagBadge v-if="block" :label="block.label" :tone="block.tone" />
        </div>
        <p class="task__window">
          {{ capability?.windowDescription ?? t('collection.windowUnknown') }}
          <span v-if="capability && capability.label" class="yfn-muted">({{ capability.label }})</span>
        </p>
      </div>
      <div class="task__actions">
        <CapabilityGate :gate="gate">
          <template #default="{ disabled, describedBy }">
            <el-button type="primary" plain size="small" :disabled="disabled" :aria-describedby="describedBy" @click="start">
              {{ t('collection.start') }}
            </el-button>
          </template>
        </CapabilityGate>
        <el-button size="small" @click="collection.refresh()">{{ t('collection.checkStatus') }}</el-button>
      </div>
    </div>

    <p v-if="collection.isUnconfirmed(capabilityKey)" class="task__unconfirmed" role="status">{{ t('collection.unconfirmedNotice') }}</p>
    <p v-if="startError" class="task__error" role="alert">
      {{ t('collection.startFailed', { reason: startError.reason ?? startError.message }) }}
    </p>
    <RunLifecycle v-if="run" :run="run" />
    <p v-else class="yfn-muted task__idle">{{ t('collection.noRuns') }}</p>
  </article>
</template>

<style scoped>
.task {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 10px var(--yfn-bar-px) 10px calc(var(--yfn-bar-px) + 3px);
}

.task::before {
  content: '';
  position: absolute;
  left: 0;
  top: 0;
  bottom: 0;
  width: 3px;
  background: var(--yfn-border-strong);
}

.task--ok::before {
  background: var(--yfn-brand-600);
}

.task--warn::before {
  background: var(--yfn-warning-600);
}

.task--danger::before {
  background: var(--yfn-danger-600);
}

.task__main {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  justify-content: space-between;
  gap: 8px 14px;
}

.task__titles {
  display: flex;
  flex-direction: column;
  gap: 3px;
  min-width: 0;
  flex: 1 1 280px;
}

.task__title-line {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}

.task__title {
  font-size: var(--yfn-fs-base);
  font-weight: var(--yfn-fw-bold);
  color: var(--yfn-text-primary);
}

.task__window {
  margin: 0;
  color: var(--yfn-text-secondary);
  font-size: var(--yfn-fs-xs);
}

.task__actions {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  align-items: flex-start;
  margin-left: auto;
}

.task__unconfirmed {
  margin: 0;
  padding: 6px 10px;
  border: 1px solid var(--yfn-warning-border);
  border-left: 3px solid var(--yfn-warning-600);
  border-radius: var(--yfn-radius-sm);
  background: var(--yfn-warning-50);
  color: var(--yfn-warning-600);
  font-size: var(--yfn-fs-xs);
}

.task__error {
  margin: 0;
  padding: 6px 10px;
  border: 1px solid var(--yfn-danger-border);
  border-left: 3px solid var(--yfn-danger-600);
  border-radius: var(--yfn-radius-sm);
  background: var(--yfn-danger-50);
  color: var(--yfn-danger-600);
  font-size: var(--yfn-fs-xs);
}

.task__idle {
  margin: 0;
  font-size: var(--yfn-fs-xs);
}
</style>
