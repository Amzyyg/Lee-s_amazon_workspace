<script setup lang="ts">
// Priority ASINs (risks.top, at most 12 – never presented as the complete list) as compact cards with a risk bar, the
// image, the strongest findings and the 7-day profit / stock facts. Each card is one button that opens the ASIN
// workspace. A search field opens ANY real ASIN of the shop (the server answers 404 when it has no evidence).
import { computed, ref } from 'vue'
import type { RouteLocationRaw } from 'vue-router'
import { normalizeAsin } from '../../api/businessDiagnostics'
import { t } from '../../i18n'
import { BD_ASIN_MAX, type DiagnosticsDashboard } from '../../types/businessDiagnostics'
import BdThumb from './BdThumb.vue'
import { evidenceText, findingTitle, fmt, fmtPct, severityText, toNum } from './diagnosticsFormat'

// `asinLink` gives every card a real same-app link to the independent ASIN page (a normal click opens it as a shell tab; the
// browser's "open in new tab" works too). Without a link (no scope) the card is inert, never a drawer.
const props = defineProps<{ headingId: string; risks: DiagnosticsDashboard['risks']; cohortTruncated: boolean; unit: string | null; asinLink: (asin: string) => RouteLocationRaw | null }>()
const emit = defineEmits<{ open: [asin: string] }>()

const maxScore = computed(() => Math.max(1, ...props.risks.top.map((risk) => risk.score)))
const query = ref('')
const tooLong = computed(() => normalizeAsin(query.value).length > BD_ASIN_MAX)

function submit(): void {
  const asin = normalizeAsin(query.value)
  if (asin === '' || tooLong.value) return
  emit('open', asin)
}

function sellable(state: string, days: string | null): string {
  if (state === 'infinite') return t('bd.sellable.infinite')
  if (state === 'missing' || days === null) return t('bd.sellable.missing')
  return t('bd.days', { value: fmt(days, 'days') })
}

const lossOf = (value: string | null): boolean => (toNum(value) ?? 0) < 0
</script>

<template>
  <section class="bd-panel bd-risks" :aria-labelledby="headingId">
    <header class="bd-panel__head bd-risks__head">
      <div class="bd-risks__titles">
        <h2 :id="headingId" class="bd-panel__title">{{ t('bd.risks.title') }}</h2>
        <span class="bd-chip bd-chip--scope">{{ t('bd.risks.count', { shown: risks.top.length, assessed: risks.totalAssessed, unassessable: risks.totalUnassessable }) }}</span>
      </div>
      <form class="bd-search" role="search" @submit.prevent="submit">
        <label class="bd-search__label" for="bd-asin-search">{{ t('bd.search.label') }}</label>
        <el-input id="bd-asin-search" v-model="query" size="small" clearable :maxlength="BD_ASIN_MAX + 1" :placeholder="t('bd.search.placeholder')" class="bd-search__input" />
        <el-button size="small" type="primary" native-type="submit" :disabled="normalizeAsin(query) === '' || tooLong">{{ t('bd.search.go') }}</el-button>
        <span v-if="tooLong" class="bd-field-error" role="alert">{{ t('bd.search.tooLong') }}</span>
      </form>
    </header>
    <div class="bd-risks__meta">
      <span class="bd-muted">{{ t('bd.risks.hint') }}</span>
      <span v-if="risks.truncated" class="bd-chip bd-chip--warn">{{ t('bd.risks.truncated', { shown: risks.top.length }) }}</span>
      <span v-if="cohortTruncated" class="bd-chip bd-chip--warn">{{ t('bd.risks.cohortTruncated') }}</span>
    </div>
    <p v-if="risks.top.length === 0" class="bd-empty">{{ t('bd.risks.empty') }}</p>
    <ol v-else class="bd-risk-grid">
      <li v-for="(risk, index) in risks.top" :key="risk.asin">
        <component :is="asinLink(risk.asin) === null ? 'div' : 'router-link'" :to="asinLink(risk.asin) ?? undefined" class="bd-risk" :class="`bd-risk--${risk.severity}`" :aria-label="t('bd.risks.openAria', { asin: risk.asin })" data-asin-link>
          <span class="bd-risk__rank" aria-hidden="true">{{ index + 1 }}</span>
          <BdThumb :url="risk.imageUrl" :asin="risk.asin" />
          <span class="bd-risk__main">
            <span class="bd-risk__id">
              <span class="bd-risk__asin">{{ risk.asin }}</span>
              <span class="bd-sevtag" :class="`bd-sevtag--${risk.severity}`">{{ severityText(risk.severity) }}</span>
              <span class="bd-ev" :class="`bd-ev--${risk.evidenceState}`">{{ evidenceText(risk.evidenceState) }}</span>
            </span>
            <span class="bd-risk__title" :title="risk.title ?? undefined">{{ risk.title ?? t('bd.ws.noTitle') }}</span>
            <span class="bd-risk__score" :title="t('bd.risks.score', { score: risk.score })">
              <span class="bd-risk__scorebar" aria-hidden="true"><span :style="{ width: `${(risk.score / maxScore) * 100}%` }" /></span>
              <span class="bd-risk__scoretext">{{ t('bd.risks.score', { score: risk.score }) }}</span>
            </span>
            <span class="bd-risk__codes">
              <span v-for="code in risk.findingCodes.slice(0, 3)" :key="code" class="bd-chip">{{ findingTitle(code, code) }}</span>
              <span v-if="risk.findingCodes.length > 3" class="bd-chip bd-chip--ghost">+{{ risk.findingCodes.length - 3 }}</span>
            </span>
            <span class="bd-risk__facts">
              <span class="bd-fact">
                <span class="bd-fact__k">{{ t('bd.risks.netProfit7') }}</span>
                <span class="bd-fact__v" :class="{ 'bd-loss': lossOf(risk.netProfit7) }">{{ fmt(risk.netProfit7, 'money') }}<small v-if="unit && risk.netProfit7 !== null"> {{ unit }}</small></span>
              </span>
              <span class="bd-fact">
                <span class="bd-fact__k">{{ t('bd.risks.netMargin7') }}</span>
                <span class="bd-fact__v" :class="{ 'bd-loss': (risk.netMargin7 ?? 0) < 0 }">{{ fmtPct(risk.netMargin7) }}</span>
              </span>
              <span class="bd-fact">
                <span class="bd-fact__k">{{ t('bd.risks.units7') }}</span>
                <span class="bd-fact__v">{{ fmt(risk.units7, 'count') }}</span>
              </span>
              <span class="bd-fact">
                <span class="bd-fact__k">{{ t('bd.risks.stock') }}</span>
                <span class="bd-fact__v">{{ fmt(risk.available, 'count') }}</span>
              </span>
              <span class="bd-fact">
                <span class="bd-fact__k">{{ t('bd.risks.sellable') }}</span>
                <span class="bd-fact__v">{{ sellable(risk.sellableDaysState, risk.sellableDays) }}</span>
              </span>
            </span>
          </span>
        </component>
      </li>
    </ol>
  </section>
</template>
