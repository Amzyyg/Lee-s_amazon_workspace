<script setup lang="ts">
// Data-quality badge with an on-demand panel: coverage, missing dates, translated reason codes and warnings. Known
// server warnings are shown in the dictionary wording; every original server sentence stays reachable, collapsed.
import { computed, ref } from 'vue'
import { t } from '../../i18n'
import type { BdCompleteness, BdCoverage } from '../../types/businessDiagnostics'
import { reasonText, tx, warningText } from './diagnosticsFormat'

const props = withDefaults(
  defineProps<{ completeness: BdCompleteness; coverage: BdCoverage; warnings: readonly string[]; reasons?: readonly string[]; panelId: string }>(),
  { reasons: () => [] },
)
const open = ref(false)
const codes = computed(() => [...new Set([...props.coverage.reasonCodes, ...props.reasons])])
const known = computed(() => [...new Set(props.warnings.map(warningText).filter((text): text is string => text !== null))])
const raw = computed(() => props.warnings.filter((warning) => warningText(warning) === null))
</script>

<template>
  <div class="bd-quality">
    <button type="button" class="bd-qbadge" :class="`bd-qbadge--${completeness}`" :aria-expanded="open" :aria-controls="panelId" @click="open = !open">
      <span class="bd-qbadge__dot" aria-hidden="true" />
      {{ t('bd.quality.button') }} · {{ tx(`bd.completeness.${completeness}`, completeness) }}
      <span v-if="warnings.length > 0" class="bd-qbadge__count">{{ warnings.length }}</span>
    </button>
    <div v-show="open" :id="panelId" class="bd-qpanel" role="region" :aria-label="t('bd.quality.title')">
      <p>{{ t('bd.quality.coverage', { present: coverage.presentDays, expected: coverage.expectedDays }) }}</p>
      <p v-if="coverage.missingDates.length > 0">
        <span class="bd-muted">{{ t('bd.quality.missingDates') }}：</span>
        <span class="bd-mono">{{ coverage.missingDates.join(', ') }}</span>
      </p>
      <p>
        <span class="bd-muted">{{ t('bd.quality.reasons') }}：</span>
        <template v-if="codes.length > 0">
          <span v-for="code in codes" :key="code" class="bd-chip" :title="code">{{ reasonText(code) }}</span>
        </template>
        <span v-else>{{ t('bd.quality.none') }}</span>
      </p>
      <ul v-if="known.length > 0" class="bd-qpanel__list">
        <li v-for="text in known" :key="text">{{ text }}</li>
      </ul>
      <details v-if="warnings.length > 0" class="bd-raw">
        <summary>{{ t('bd.quality.raw') }}</summary>
        <ul class="bd-qpanel__list">
          <li v-for="(warning, index) in raw.length > 0 ? raw : warnings" :key="index" class="bd-raw__text">{{ warning }}</li>
        </ul>
      </details>
    </div>
  </div>
</template>
