<script setup lang="ts">
// Independent full ASIN diagnostics page: /overview/diagnostics/asin/:asin?acct&mkt&end&cur. It is its own shell tab (one tab per
// account + market + ASIN) and never an overlay. The exact shop identity, end date and display currency come from the URL, so
// the view is reproducible and shareable; the page requests ONLY the ASIN diagnosis (plus the small options reply for the date
// bounds and currency modes) and never the shop dashboard. Date and currency changes rewrite the URL (replace); an invalid URL
// value is reported, never silently replaced.
import { computed, onMounted } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { fetchDiagnosticsOptions } from '../../api/businessDiagnostics'
import PageFrame from '../../components/layout/PageFrame.vue'
import StateNotice from '../../components/state/StateNotice.vue'
import { useRequest } from '../../composables/useRequest'
import { t } from '../../i18n'
import type { DiagnosticsAsinQuery } from '../../types/businessDiagnostics'
import type { DisplayCurrency } from '../../types/currency'
import { asinPageLocation, readAsinPageParams } from './asinRoute'
import BdAsinWorkspace from './BdAsinWorkspace.vue'
import './diagnostics.css'

const route = useRoute()
const router = useRouter()
const options = useRequest(fetchDiagnosticsOptions)
onMounted(() => {
  void options.run(null)
})

const params = computed(() => readAsinPageParams(route.params as Record<string, string | string[] | undefined>, route.query))
const opts = computed(() => options.data.value)
const scope = computed<DiagnosticsAsinQuery | null>(() => {
  const p = params.value
  return p.problem === null ? { sourceAccount: p.sourceAccount, marketId: p.marketId, endDate: p.endDate, displayCurrency: p.currency, asin: p.asin } : null
})
// Same exact shop + ASIN = same page instance; another shop or ASIN starts a clean workspace.
const identityKey = computed(() => JSON.stringify([params.value.sourceAccount, params.value.marketId, params.value.asin]))
const notices = computed(() => {
  const p = params.value
  const out: string[] = []
  if (p.invalidEnd !== null) out.push(t('bd.asin.urlDateInvalid', { end: p.invalidEnd }))
  if (p.invalidCurrency !== null) out.push(t('bd.asin.urlCurrencyInvalid', { cur: p.invalidCurrency }))
  return out
})
const currencyModes = computed<readonly DisplayCurrency[]>(() => opts.value?.currencies.modes ?? [params.value.currency])
const ratesAvailable = computed(() => opts.value?.currencies.state === 'available')

function replaceScope(patch: { endDate?: string | null; currency?: DisplayCurrency }): void {
  const p = params.value
  if (p.problem !== null) return
  void router.replace(
    asinPageLocation({
      sourceAccount: p.sourceAccount,
      marketId: p.marketId,
      asin: p.asin,
      endDate: patch.endDate === undefined ? p.endDate : patch.endDate,
      displayCurrency: patch.currency ?? p.currency,
    }),
  )
}
</script>

<template>
  <el-config-provider size="small">
    <PageFrame dense layout="analysis" :title="t('bd.asin.pageTitle')">
      <template v-if="notices.length > 0" #notices>
        <StateNotice v-for="(notice, index) in notices" :key="index" kind="partial" variant="banner" :title="notice" />
      </template>
      <StateNotice v-if="params.problem !== null" kind="invalid" :title="params.problem === 'shop' ? t('bd.asin.problem.shop') : t('bd.asin.problem.asin')" variant="block">
        <template #actions><router-link class="bd-link" :to="{ name: 'business-diagnostics' }">{{ t('bd.asin.openCockpit') }}</router-link></template>
      </StateNotice>
      <BdAsinWorkspace
        v-else-if="scope"
        :key="identityKey"
        :scope="scope"
        :time-zone="opts?.timeZone ?? 'Asia/Shanghai'"
        title-id="bd-asin-title"
        :currency-modes="currencyModes"
        :rates-available="ratesAvailable"
        :default-end-date="opts?.defaultEndDate ?? null"
        :last-complete-day="opts?.lastCompleteDay ?? null"
        @currency="replaceScope({ currency: $event })"
        @end="replaceScope({ endDate: $event })"
      />
    </PageFrame>
  </el-config-provider>
</template>
