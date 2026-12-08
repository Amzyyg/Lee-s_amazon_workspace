<script setup lang="ts">
// Issue distribution: one horizontal bar per rule (ASIN count). Rules overlap (one ASIN can hit several), so the bars
// are never added and no spend is summed across rules.
import { computed } from 'vue'
import { t } from '../../i18n'
import type { BdIssueGroup } from '../../types/businessDiagnostics'
import { evidenceText, findingTitle, groupText, severityText } from './diagnosticsFormat'

// `complete` = the dashboard completeness is complete; an empty list on incomplete data or with unassessable ASINs is
// never worded as "no issue".
const props = withDefaults(defineProps<{ headingId: string; groups: readonly BdIssueGroup[]; assessed: number; unassessable: number; complete?: boolean }>(), { complete: false })
const max = computed(() => Math.max(1, ...props.groups.map((group) => group.asinCount)))
</script>

<template>
  <section class="bd-panel bd-issues" :aria-labelledby="headingId">
    <header class="bd-panel__head">
      <h2 :id="headingId" class="bd-panel__title">{{ t('bd.issues.title') }}</h2>
      <span class="bd-chip bd-chip--rule">{{ t('bd.rules.badge') }}</span>
    </header>
    <p class="bd-muted">{{ t('bd.issues.assessed', { assessed, unassessable }) }}</p>
    <p v-if="groups.length === 0" class="bd-empty">{{ complete && unassessable === 0 ? t('bd.issues.empty') : t('bd.issues.emptyPartial') }}</p>
    <ul v-else class="bd-bars" role="list">
      <li v-for="group in groups" :key="group.code" class="bd-bar" :class="`bd-bar--${group.group}`">
        <span class="bd-bar__label" :title="findingTitle(group.code, group.title)">
          <span class="bd-sev" :class="`bd-sev--${group.severity}`" :title="severityText(group.severity)" aria-hidden="true" />
          {{ findingTitle(group.code, group.title) }}
        </span>
        <span class="bd-bar__track" aria-hidden="true">
          <span class="bd-bar__fill" :style="{ width: `${(group.asinCount / max) * 100}%` }" />
        </span>
        <span class="bd-bar__value">{{ t('bd.issues.count', { count: group.asinCount }) }}</span>
        <span class="bd-bar__meta">
          {{ groupText(group.group) }} · {{ severityText(group.severity) }} ·
          <span class="bd-ev" :class="`bd-ev--${group.evidenceState}`">{{ evidenceText(group.evidenceState) }}</span>
        </span>
      </li>
    </ul>
    <p class="bd-note">{{ t('bd.issues.hint') }}</p>
  </section>
</template>
