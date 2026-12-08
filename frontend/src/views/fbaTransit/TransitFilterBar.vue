<script setup lang="ts">
// FBA transit scope filter strip: receipt end date, region and mode.
// Draft / apply / discard / reset like the other dense bars: Ctrl or Cmd + Enter applies, a validation issue blocks
// Apply. The detail window (30 / 60 days) is controlled directly on the shipment detail section header; the summary
// visualization always shows both trailing windows.
import { computed, useId } from 'vue'
import type { QueryIssue } from '../../composables/useQueryState'
import { t } from '../../i18n'
import type { TransitQuery } from '../../types/fbaTransit'
import { defaultEndDate, TRANSIT_MODE_FILTERS, TRANSIT_REGION_FILTERS } from './fbaTransitCodec'
import './fbaTransit.css'

const props = defineProps<{ draft: TransitQuery; dirty: boolean; issues: QueryIssue[]; loading: boolean }>()
const emit = defineEmits<{ patch: [value: Partial<TransitQuery>]; apply: []; discard: []; reset: [] }>()

const uid = useId()
const endId = `${uid}-end`
const regionLabelId = `${uid}-region`
const modeLabelId = `${uid}-mode`

const blocked = computed(() => props.issues.length > 0)
const applyLabel = computed(() => (props.dirty ? t('query.apply') : t('query.rerun')))

function disabledDate(date: Date): boolean {
  const iso = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
  return iso > defaultEndDate()
}

function onApply(): void {
  if (!blocked.value) emit('apply')
}

function onKeydown(event: KeyboardEvent): void {
  if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
    event.preventDefault()
    onApply()
  }
}

function onRegion(value: string | number | boolean | undefined): void {
  emit('patch', { region: value as TransitQuery['region'] })
}

function onMode(value: string | number | boolean | undefined): void {
  emit('patch', { mode: value as TransitQuery['mode'] })
}

function onEnd(value: string | null): void {
  emit('patch', { endDate: value ?? '' })
}
</script>

<template>
  <div class="ft-bar" role="search" :aria-label="t('query.region')" @keydown="onKeydown">
    <div class="ft-bar__row">
      <div class="ft-f">
        <label class="ft-f__l" :for="endId">{{ t('fbaTransit.filter.endDate') }}</label>
        <el-date-picker
          :id="endId"
          class="ft-f__date"
          type="date"
          value-format="YYYY-MM-DD"
          format="YYYY-MM-DD"
          :model-value="draft.endDate"
          :clearable="false"
          :disabled-date="disabledDate"
          @update:model-value="onEnd"
        />
      </div>

      <div class="ft-f">
        <span :id="regionLabelId" class="ft-f__l">{{ t('fbaTransit.filter.region') }}</span>
        <el-radio-group :model-value="draft.region" :aria-labelledby="regionLabelId" @update:model-value="onRegion">
          <el-radio-button v-for="entry in TRANSIT_REGION_FILTERS" :key="entry" :value="entry">{{ t(`fbaTransit.region.${entry}`) }}</el-radio-button>
        </el-radio-group>
      </div>

      <div class="ft-f">
        <span :id="modeLabelId" class="ft-f__l">{{ t('fbaTransit.filter.mode') }}</span>
        <el-radio-group :model-value="draft.mode" :aria-labelledby="modeLabelId" @update:model-value="onMode">
          <el-radio-button v-for="entry in TRANSIT_MODE_FILTERS" :key="entry" :value="entry">{{ t(`fbaTransit.mode.${entry}`) }}</el-radio-button>
        </el-radio-group>
      </div>

      <div class="ft-bar__actions">
        <span v-if="dirty" class="ft-bar__dirty" role="status">{{ t('query.unapplied') }}</span>
        <el-button v-if="dirty" text @click="emit('discard')">{{ t('query.discard') }}</el-button>
        <el-button @click="emit('reset')">{{ t('query.reset') }}</el-button>
        <el-button type="primary" :loading="loading" :disabled="blocked" @click="onApply">{{ applyLabel }}</el-button>
      </div>
    </div>

    <ul v-if="issues.length > 0" class="ft-bar__issues" aria-live="polite">
      <li v-for="issue in issues" :key="`${issue.field}:${issue.messageKey}`">{{ t(issue.messageKey) }}</li>
    </ul>
  </div>
</template>
