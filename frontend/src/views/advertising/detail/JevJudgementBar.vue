<script setup lang="ts">
// Explicit JEV entry point of a search-term page: the button, the ASIN/model choice, the quota warning and the run actions.
// Nothing here runs on mount; the first request happens only when the user opens or clicks the panel.
import { computed } from 'vue'
import { t, type MessageKey } from '../../../i18n'
import type { JevController } from '../../../composables/useJevJudgements'

const props = defineProps<{
  jev: JevController
  terms: string[]
  disabled: boolean
  disabledReason?: string
}>()

const state = computed(() => props.jev.state)
const settingsPath = computed(() => state.value.options?.settingsPath ?? '/settings/api-keys')
const maxTerms = computed(() => state.value.options?.maxTermsPerRequest ?? 10)
const distinct = computed(() => [...new Set(props.terms.map((term) => term.trim()).filter((term) => term.length > 0))])
const batches = computed(() => Math.ceil(distinct.value.length / Math.max(1, maxTerms.value)))
const multipleAsins = computed(() => (state.value.options?.asin.choices.length ?? 0) > 1)
const unavailableAsins = computed(() => {
  const asin = state.value.options?.asin
  return asin ? (asin.state === 'selectionRequired' || asin.state === 'noAsin' || asin.state === 'unavailable') : false
})
const unsupportedText = computed(() =>
  (state.value.options?.unsupported ?? []).map((entry) => `${entry.channel} · ${entry.model}`).join('; '))
const windowLabel = (key: string): string => t(`jev.window.${key}` as MessageKey)

const selectionReady = computed(() => {
  const options = state.value.options
  const asin = state.value.selectedAsin
  const credential = state.value.credentialId
  return (
    options !== null && options.available &&
    asin !== null && options.asin.choices.includes(asin) &&
    credential !== null && options.models.some((model) => model.credentialId === credential)
  )
})
const canJudge = computed(() =>
  !props.disabled &&
  !props.jev.busy() &&
  selectionReady.value &&
  distinct.value.length > 0)
const product = computed(() => state.value.last?.product ?? null)
const titleSource = computed(() => {
  const first = product.value?.titles[0]
  return first ? `${first.source}${first.date ? ` (${first.date})` : ''}` : null
})
const failure = computed(() => state.value.failure)
/** Upstream origins get an operator label; "httpStatus" is the provider's non-success answer (e.g. HTTP 404), not a page route. */
function originLabel(origin: string): string {
  const known: Record<string, MessageKey> = {
    httpStatus: 'jev.failure.origin.httpStatus',
    transport: 'jev.failure.origin.transport',
    timeout: 'jev.failure.origin.timeout',
    malformed: 'jev.failure.origin.malformed',
  }
  const key = known[origin]
  return key ? t(key) : t('jev.failure.origin.other', { origin })
}

function setAsin(value: string): void {
  props.jev.selectAsin(value === '' ? null : value)
}
function setModel(value: string): void {
  props.jev.selectCredential(value === '' ? null : value)
}
</script>

<template>
  <div class="jev-bar">
    <div class="jev-bar__entry">
      <el-button size="small" :type="state.open ? 'primary' : 'default'" :disabled="disabled"
        :title="disabled ? (disabledReason ?? t('jev.error.stale')) : t('jev.title')" @click="jev.toggle()">
        {{ t('jev.action', { count: distinct.length }) }}
      </el-button>
      <span v-if="disabled" class="ads-sub">{{ disabledReason ?? t('jev.error.stale') }}</span>
    </div>

    <section v-if="state.open" class="jev-bar__panel" :aria-label="t('jev.title')">
      <header class="jev-bar__head">
        <strong>{{ t('jev.title') }}</strong>
        <span class="ads-sub">{{ t('jev.progress', { done: state.progress.done, total: state.progress.total }) }}</span>
        <span class="ads-sub">{{ state.progress.label }}</span>
        <el-button size="small" text @click="jev.close()">{{ t('jev.close') }}</el-button>
      </header>

      <p v-if="state.error" class="ads-notice ads-notice--err" role="alert">{{ state.error }}</p>
      <!-- Grouped cause of a failed run: upstream non-success, batches not sent, persistence. Nothing retries silently. -->
      <ul v-if="failure" class="jev-bar__failure" :aria-label="t('jev.failure.title')">
        <li v-for="group in failure.upstream" :key="group.origin">
          <strong>{{ originLabel(group.origin) }}</strong>
          <template v-if="group.columns > 0"> · {{ t('jev.failure.columns', { count: group.columns }) }}</template>
          <template v-if="group.reasons.length > 0">: {{ group.reasons.join(' ') }}</template>
        </li>
        <li v-if="failure.persistenceFailed"><strong>{{ t('jev.failure.persistence') }}</strong><template v-if="failure.persistenceReason">: {{ failure.persistenceReason }}</template></li>
        <li v-if="failure.unsentBatches > 0 || failure.notAttemptedColumns > 0">
          <strong>{{ t('jev.failure.notSent') }}</strong>
          {{ t('jev.failure.notSentDetail', { batches: failure.unsentBatches, columns: failure.notAttemptedColumns }) }}
        </li>
        <li v-if="failure.succeededColumns > 0" class="ads-sub">{{ t('jev.failure.kept', { count: failure.succeededColumns }) }}</li>
        <li class="ads-sub">{{ t('jev.failure.noAutoRetry') }}</li>
      </ul>
      <div class="jev-bar__row">
        <span class="ads-sub">
          {{ t('jev.scope') }}: {{ t('jev.anchor', { date: state.options?.anchorDate ?? '—' }) }}
        </span>
        <span v-if="state.options" class="ads-sub">
          <template v-for="window in state.options.windows" :key="window.key">
            {{ windowLabel(window.key) }} {{ window.start }} ~ {{ window.end }} ·
          </template>
        </span>
      </div>

      <p v-if="product" class="ads-sub jev-bar__product">
        {{ t('jev.product.asin') }} <code>{{ product.asin }}</code> ·
        {{ t('jev.product.titleSource') }} {{ titleSource ?? '—' }} ·
        {{ t('jev.product.site') }}
        {{ product.site.marketName ?? product.site.marketId }}
        / {{ product.site.countryCode ?? t('jev.product.countryUnknown') }}
      </p>

      <div class="jev-bar__row">
        <label class="jev-bar__field">
          <span>{{ t('jev.asin') }}</span>
          <template v-if="state.options">
            <el-select v-if="multipleAsins" :model-value="state.selectedAsin ?? ''" size="small" class="jev-bar__select"
              :placeholder="t('jev.asin.choose')" :aria-label="t('jev.asin.choose')"
              @update:model-value="(value: string) => setAsin(value)">
              <el-option v-for="choice in state.options.asin.choices" :key="choice" :label="choice" :value="choice" />
            </el-select>
            <code v-else-if="state.selectedAsin">{{ state.selectedAsin }}</code>
            <span v-else class="ads-sub">{{ t('jev.asin.none') }}</span>
          </template>
        </label>

        <label class="jev-bar__field">
          <span>{{ t('jev.model') }}</span>
          <el-select v-if="state.options && state.options.models.length > 0" :model-value="state.credentialId ?? ''"
            size="small" class="jev-bar__select" :aria-label="t('jev.model')"
            @update:model-value="(value: string) => setModel(value)">
            <el-option v-for="model in state.options.models" :key="model.credentialId"
              :label="`${model.channel} · ${model.model}`" :value="model.credentialId" />
          </el-select>
          <span v-else class="ads-sub">{{ t('jev.model.none') }}</span>
        </label>
        <span v-if="multipleAsins && !state.selectedAsin" class="ads-sub">{{ t('jev.asin.required') }}</span>
        <span v-if="unavailableAsins && !state.selectedAsin" class="ads-sub">{{ t('jev.asin.none') }}</span>
      </div>

      <p v-if="state.options && state.options.models.length === 0" class="ads-sub">
        <a :href="settingsPath">{{ t('jev.settings') }}</a>
      </p>
      <p v-if="unsupportedText" class="ads-sub">{{ t('jev.model.unsupported', { items: unsupportedText }) }}</p>
      <p class="ads-sub">{{ t('jev.quota') }}</p>
      <p v-if="distinct.length > 0" class="ads-sub">
        {{ t('jev.cell.spellings', { count: distinct.length }) }} · {{ batches }}
      </p>
      <p v-if="state.options && !state.options.available" class="ads-notice" role="note">
        {{ t('jev.model.none') }} <a :href="settingsPath">{{ t('jev.settings') }}</a>
      </p>

      <div class="jev-bar__row">
        <el-button size="small" :disabled="props.jev.busy() || disabled || !selectionReady || distinct.length === 0"
          @click="jev.lookup()">
          {{ t('jev.readCache') }}
        </el-button>
        <el-button size="small" type="warning" plain :disabled="!canJudge" @click="jev.judge()">{{ t('jev.judge') }}</el-button>
        <el-button v-if="props.jev.busy()" size="small" @click="jev.stop()">{{ t('jev.stop') }}</el-button>
      </div>

      <p v-if="state.stopped" class="ads-notice" role="status">{{ state.stopped }}</p>
      <ul v-if="state.notices.length" class="jev-bar__notes">
        <li v-for="(notice, index) in state.notices" :key="index" class="ads-sub">{{ notice }}</li>
      </ul>
      <p class="ads-sub">{{ t('jev.disclaimer') }}</p>
      <p class="ads-sub">{{ t('jev.feeUnknown') }}</p>
    </section>
  </div>
</template>

<style scoped>
.jev-bar {
  display: flex;
  flex-direction: column;
  gap: var(--yfn-space-1);
}

.jev-bar__entry {
  display: inline-flex;
  align-items: center;
  gap: var(--yfn-space-2);
}

.jev-bar__panel {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: var(--yfn-space-2);
  border: 1px solid var(--yfn-border-strong);
  border-radius: var(--yfn-radius-sm);
  background: var(--yfn-surface-panel);
}

.jev-bar__head,
.jev-bar__row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--yfn-space-1) var(--yfn-space-3);
}

.jev-bar__head {
  justify-content: space-between;
}

.jev-bar__field {
  display: inline-flex;
  align-items: center;
  gap: var(--yfn-space-1);
}

.jev-bar__select {
  width: 220px;
}

.jev-bar__notes,
.jev-bar__failure {
  margin: 0;
  padding-left: var(--yfn-space-4);
}

.jev-bar__failure {
  font-size: var(--yfn-fs-sm);
  overflow-wrap: anywhere;
}
</style>
