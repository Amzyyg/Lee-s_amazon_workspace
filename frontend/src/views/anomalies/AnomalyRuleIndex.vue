<script setup lang="ts">
import { computed, useId } from 'vue'
import { t } from '../../i18n'
import type { AnomalyQuery, AnomalyResponse } from '../../types/anomalies'
import { formatCount } from '../../utils/format'
import { ruleFilters } from './anomaliesCodec'
import { ruleLabel } from './anomalyFormat'

const props = defineProps<{
  applied: AnomalyQuery
  response: AnomalyResponse | null
}>()
const emit = defineEmits<{ rule: [code: string] }>()
const uid = useId()

// Counts are scoped to the published evaluation, BEFORE rule selection and pagination.
// An absent key is not a count of zero. Never infer another rule's count from these rows.
const groups = computed(() => {
  const counts = props.response?.ruleMatchCounts
  const entries = ruleFilters(props.applied.section).map((code) => {
    const n = counts?.[code]
    return {
      code,
      label: code === 'all' ? t('anomalies.rule.all') : ruleLabel(code),
      count: n === undefined ? null : (formatCount(n) ?? String(n)),
    }
  })
  if (props.applied.section !== 'advertising') return [{ label: null, entries }]
  return [
    { label: null, entries: entries.filter(({ code }) => code === 'all') },
    { label: t('anomalies.ws.campaignRules'), entries: entries.filter(({ code }) => code !== 'all' && code !== 'highTacos') },
    { label: t('anomalies.ws.asinRules'), entries: entries.filter(({ code }) => code === 'highTacos') },
  ]
})
</script>

<template>
  <section class="an-index" :aria-labelledby="`${uid}-rules`">
    <header class="an-index__head"><h2 :id="`${uid}-rules`">{{ t('anomalies.ws.ruleIndex') }}</h2></header>
    <div class="an-index__choices" role="group" :aria-labelledby="`${uid}-rules`" :aria-describedby="response && !response.ruleMatchCounts ? `${uid}-counts` : undefined">
      <div v-for="group in groups" :key="group.label ?? 'rules'" class="an-index__group">
        <h3 v-if="group.label" class="an-index__label">{{ group.label }}</h3>
        <div class="an-chips">
          <button v-for="entry in group.entries" :key="entry.code" type="button" class="an-chip"
            :class="{ 'an-chip--on': entry.code === applied.rule }" :data-rule="entry.code"
            :aria-pressed="entry.code === applied.rule" @click="entry.code !== applied.rule && emit('rule', entry.code)">
            <span>{{ entry.label }}</span><span v-if="entry.count !== null" class="an-chip__count">{{ entry.count }}</span>
          </button>
        </div>
      </div>
    </div>
    <p v-if="response && !response.ruleMatchCounts" :id="`${uid}-counts`" class="an-index__note">{{ t('anomalies.ws.noCounts') }}</p>
  </section>
</template>
