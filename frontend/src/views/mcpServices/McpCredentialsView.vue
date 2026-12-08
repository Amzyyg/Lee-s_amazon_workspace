<script setup lang="ts">
// 服务密钥 (SHARED_SERVICES_DESIGN.md 3): one GLOBAL ordered key ring per provider, shared by every project, site and
// module. No project or site appears on this page. Reads are local; writes are explicit add / edit / disable / delete only.
import '../operations/operations.css'
import './mcpServices.css'
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { fetchSharedOptions } from '../../api/sharedServices'
import PageFrame from '../../components/layout/PageFrame.vue'
import DataState from '../../components/state/DataState.vue'
import StateNotice from '../../components/state/StateNotice.vue'
import { useRequest } from '../../composables/useRequest'
import { t } from '../../i18n'
import type { SharedOptions } from '../../types/sharedServices'
import McpProviderCard from './McpProviderCard.vue'

const route = useRoute()
const request = useRequest<{ at: number }, SharedOptions>((_params, signal) => fetchSharedOptions(signal))
const writeUnavailable = ref<string | null>(null)
const highlighted = ref<string | null>(null)
let highlightTimer: ReturnType<typeof setTimeout> | null = null

function load(): void {
  void request.run({ at: Date.now() })
}

onMounted(load)
onBeforeUnmount(() => {
  if (highlightTimer !== null) clearTimeout(highlightTimer)
})

const options = computed(() => request.data.value)
const focusProvider = computed(() => {
  const raw = route.query.provider
  const text = Array.isArray(raw) ? raw[0] : raw
  return typeof text === 'string' && text !== '' ? text : null
})
const invalidProvider = computed(() =>
  focusProvider.value !== null && options.value !== null && !options.value.providers.some((item) => item.providerId === focusProvider.value)
    ? focusProvider.value
    : null,
)
const pageUnavailable = computed(() =>
  request.error.value?.kind === 'unavailable' && !options.value ? (request.error.value.reason ?? t('state.unavailable.noReason')) : null,
)

// ?provider= scrolls to, focuses and briefly highlights that card; it never hides the other providers.
watch(
  () => [focusProvider.value, options.value !== null] as const,
  async ([providerId, loaded]) => {
    if (!providerId || !loaded || invalidProvider.value) return
    await nextTick()
    const card = document.querySelector<HTMLElement>(`[data-provider="${CSS.escape(providerId)}"]`)
    if (!card) return
    card.scrollIntoView({ block: 'start' })
    card.focus({ preventScroll: true })
    highlighted.value = providerId
    if (highlightTimer !== null) clearTimeout(highlightTimer)
    highlightTimer = setTimeout(() => (highlighted.value = null), 2000)
  },
  { immediate: true },
)

function onUnavailable(reason: string): void {
  writeUnavailable.value = reason
}
</script>

<template>
  <PageFrame dense layout="platform" :title="t('mcpsvc.credentials.title')" :subtitle="t('mcpsvc.credentials.subtitle')">
    <template v-if="writeUnavailable || invalidProvider" #notices>
      <StateNotice v-if="writeUnavailable" kind="unavailable" variant="banner" :title="t('mcpsvc.writeUnavailable')" :detail="writeUnavailable" />
      <StateNotice v-if="invalidProvider" kind="invalid" variant="banner" :title="t('mcpsvc.invalidQuery')" :detail="`provider=${invalidProvider}`" />
    </template>

    <StateNotice v-if="pageUnavailable" kind="unavailable" :title="t('mcpsvc.layerUnavailable')" :detail="pageUnavailable" />
    <DataState v-else :phase="request.phase.value" :error="request.error.value" :has-data="options !== null" :is-empty="false" :skeleton-rows="9" @retry="load">
      <div v-if="options" class="mcv__cards">
        <McpProviderCard
          v-for="provider in options.providers"
          :key="provider.providerId"
          :provider="provider"
          :disabled="writeUnavailable !== null"
          :highlighted="highlighted === provider.providerId"
          @changed="load"
          @unavailable="onUnavailable"
        />
      </div>
    </DataState>
  </PageFrame>
</template>

<style scoped>
/* Each provider is a full-width configuration section, not a floating tile. */
.mcv__cards {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 10px;
  align-items: start;
}
</style>
