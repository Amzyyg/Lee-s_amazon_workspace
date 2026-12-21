<script setup lang="ts">
// v1.2 Search-term result toolbar (DESIGN_APPROVAL_V1_2 4.2). Top of the result region on the Search terms tab only.
// Identity mode, the window switch and the window metrics are view selectors of the applied query: they apply at
// once (like sort and page), write `ident`, `win` and `wm` to the URL, and never touch the draft scope.
// The definition line always states the window dates and the fixed selected-period population.
import { computed } from 'vue'
import { CAMPAIGN_METRICS, metricDef } from '../../../config/metrics'
import { t, type MessageKey } from '../../../i18n'
import type { CampaignMetricKey } from '../../../types/advertising'
import {
  IDENTITY_MODES,
  MAX_WINDOW_METRICS,
  TERM_WINDOW_KEYS,
  WINDOW_METRIC_KEYS,
  type IdentityMode,
  type WindowsMeta,
} from '../../../types/adsParity'

const props = withDefaults(
  defineProps<{
    identityMode: IdentityMode
    windowsOn: boolean
    windowMetrics: CampaignMetricKey[]
    meta: WindowsMeta | null
    disabled?: boolean
  }>(),
  { disabled: false },
)

const emit = defineEmits<{
  'update:identityMode': [value: IdentityMode]
  'update:windowsOn': [value: boolean]
  'update:windowMetrics': [value: CampaignMetricKey[]]
}>()

const metricOptions = WINDOW_METRIC_KEYS.map((key) => ({ key, label: t(metricDef(CAMPAIGN_METRICS, key).labelKey) }))

const ranges = computed(() => {
  const meta = props.meta
  if (meta === null) return []
  return TERM_WINDOW_KEYS.flatMap((key) => {
    const range = meta[key]
    return range ? [t('window.range', { label: t(`window.${key}` as MessageKey), start: range.start, end: range.end })] : []
  })
})

const definition = computed(() => {
  const meta = props.meta
  const end = meta?.d7?.end ?? meta?.d14?.end ?? meta?.d30?.end ?? null
  return end === null ? t('window.definitionPending') : t('window.definition', { end })
})

const population = computed(() => {
  const count = props.meta?.populationCount ?? null
  return count === null ? t('window.populationUnknown') : t('window.population', { count })
})

function modeLabel(mode: IdentityMode): string {
  return t(`identity.${mode}` as MessageKey)
}

function onMode(value: string | number | boolean | undefined): void {
  if (value === 'separate' || value === 'merged') emit('update:identityMode', value)
}

function onWindows(value: string | number | boolean): void {
  emit('update:windowsOn', value === true)
}

function onMetrics(value: CampaignMetricKey[]): void {
  if (value.length === 0 || value.length > MAX_WINDOW_METRICS) return
  emit('update:windowMetrics', value)
}
</script>

<template>
  <div class="wl">
    <div class="wl__row">
      <div class="wl__field">
        <span class="wl__label" aria-hidden="true">{{ t('identity.label') }}</span>
        <el-radio-group class="yfn-seg" :model-value="identityMode" size="small" :disabled="disabled" :aria-label="t('identity.label')" @update:model-value="onMode">
          <el-radio-button v-for="mode in IDENTITY_MODES" :key="mode" :value="mode">{{ modeLabel(mode) }}</el-radio-button>
        </el-radio-group>
      </div>
      <el-switch :model-value="windowsOn" size="small" :disabled="disabled" :active-text="t('window.toggle')" @update:model-value="onWindows" />
      <div v-if="windowsOn" class="wl__field">
        <span class="wl__label" aria-hidden="true">{{ t('window.metrics') }}</span>
        <el-select
          :model-value="windowMetrics"
          multiple
          collapse-tags
          size="small"
          class="wl__metrics"
          :multiple-limit="MAX_WINDOW_METRICS"
          :disabled="disabled"
          :aria-label="t('window.metrics')"
          @update:model-value="onMetrics"
        >
          <el-option v-for="option in metricOptions" :key="option.key" :label="option.label" :value="option.key" />
        </el-select>
      </div>
    </div>
    <p class="wl__hint">
      {{ identityMode === 'merged' ? t('identity.mergedHint') : t('identity.separateHint') }}
      {{ t('identity.clearsSelection') }}
    </p>
    <div v-if="windowsOn" class="wl__def" role="note">
      <p>{{ definition }} {{ population }}</p>
      <p v-if="ranges.length > 0" class="wl__ranges yfn-num">{{ ranges.join(' | ') }}</p>
    </div>
  </div>
</template>

<style scoped>
.wl {
  display: flex;
  flex-direction: column;
  gap: var(--yfn-space-1);
  padding: var(--yfn-space-2) var(--yfn-space-3);
  border: 1px solid var(--yfn-border);
  border-radius: var(--yfn-radius-md);
  background: var(--yfn-surface-panel);
}

.wl__row {
  display: flex;
  flex-wrap: wrap;
  gap: var(--yfn-space-2) var(--yfn-space-4);
  align-items: center;
}

.wl__field {
  display: flex;
  gap: var(--yfn-space-2);
  align-items: center;
  min-width: 0;
}

.wl__label {
  font-size: var(--yfn-fs-xs);
  font-weight: var(--yfn-fw-semibold);
  color: var(--yfn-text-secondary);
}

.wl__metrics {
  width: 240px;
}

.wl__hint,
.wl__def p {
  margin: 0;
  font-size: var(--yfn-fs-xs);
  color: var(--yfn-text-muted);
}

.wl__def {
  padding: var(--yfn-space-1) var(--yfn-space-2);
  border-left: 3px solid var(--yfn-period-head-fg);
  background: var(--yfn-period-head-bg);
}

.wl__def p {
  color: var(--yfn-text-secondary);
}

.wl__ranges {
  overflow-wrap: anywhere;
}

@media (max-width: 639px) {
  .wl__field,
  .wl__metrics {
    width: 100%;
  }
}
</style>
