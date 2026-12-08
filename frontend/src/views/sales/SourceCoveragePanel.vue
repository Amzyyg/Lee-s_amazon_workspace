<script setup lang="ts">
// Source coverage (AC-SAL-13/14), now an inline disclosure of the sales info bar: a chip with the status (missing fields are
// shown in warning tone with their count) and a body with fields available / missing with reasons, dates and as-of.
// Collapsed when nothing is missing; expanded when anything is, so a critical gap is never hidden.
import { computed, ref, watch } from 'vue'
import { t } from '../../i18n'
import type { SalesSourceCoverage } from '../../types/sales'
import { formatTimestamp } from '../../utils/format'

const props = defineProps<{ coverage: SalesSourceCoverage | null }>()

const missingCount = computed(() => props.coverage?.fieldsMissing.length ?? 0)
const open = ref(false)
watch(missingCount, (count) => {
  open.value = count > 0
}, { immediate: true })
</script>

<template>
  <button v-if="coverage !== null && missingCount > 0" type="button" class="sl-chip sl-chip--warn" :aria-expanded="open" @click="open = !open">
    <span aria-hidden="true">{{ open ? '\u25be' : '\u25b8' }}</span>
    {{ t('sales.coverage.title') }}
    <span>{{ t('sales.coverage.missingCount', { count: missingCount }) }}</span>
  </button>
  <div v-if="open && coverage && missingCount > 0" class="sl-cov">
    <div>
      <p>
        <code>{{ coverage.sourceId }}</code> &middot; {{ t('provenance.asOf') }}: {{ formatTimestamp(coverage.asOf) ?? t('provenance.asOfUnknown') }}
        <template v-if="coverage.datesCovered">
          &middot;
          {{
            t('trend.coverage', {
              covered: coverage.datesCovered.coveredDays ?? '?',
              expected: coverage.datesCovered.expectedDays ?? '?',
              missing: coverage.datesCovered.missingDates.length,
            })
          }}
        </template>
      </p>
    </div>
    <div v-if="coverage.fieldsMissing.length > 0">
      <h3>{{ t('sales.coverage.missing') }}</h3>
      <ul>
        <li v-for="field in coverage.fieldsMissing" :key="field.field"><code>{{ field.field }}</code>: {{ field.reason }}</li>
      </ul>
    </div>
    <div>
      <h3>{{ t('sales.coverage.available') }}</h3>
      <p><code>{{ coverage.fieldsAvailable.join(', ') || t('sales.coverage.noneListed') }}</code></p>
    </div>
  </div>
</template>
