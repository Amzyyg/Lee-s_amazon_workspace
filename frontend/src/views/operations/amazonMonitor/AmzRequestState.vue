<script setup lang="ts">
// Request states of the Amazon monitor, kept honest and distinct: loading, not configured, source database unavailable,
// bad query, unknown record, network / invalid response, genuine empty. An error is never rendered as an empty list.
import { computed } from 'vue'
import type { ApiError } from '../../../api/http'
import StateNotice from '../../../components/state/StateNotice.vue'
import type { NoticeKind } from '../../../components/state/notice'
import type { RequestPhase } from '../../../composables/useRequest'
import { t, type MessageKey } from '../../../i18n'
import { classifyAmzError, type AmzErrorKind } from './amazonMonitorModel'

const props = withDefaults(
  defineProps<{
    phase: RequestPhase
    error: ApiError | null
    hasData: boolean
    isEmpty?: boolean
    emptyTitle?: string | null
    emptyDetail?: string | null
  }>(),
  { isEmpty: false, emptyTitle: null, emptyDetail: null },
)
const emit = defineEmits<{ retry: [] }>()

const TITLES: Record<AmzErrorKind, MessageKey> = {
  notConfigured: 'amz.error.notConfigured',
  unavailable: 'amz.error.unavailable',
  invalidQuery: 'amz.error.invalidQuery',
  notFound: 'amz.error.notFound',
  loginRequired: 'amz.error.loginRequired',
  network: 'amz.error.network',
  timeout: 'amz.error.timeout',
  invalid: 'amz.error.invalid',
  http: 'amz.error.http',
}
const kind = computed(() => (props.error ? classifyAmzError(props.error) : null))
const noticeKind = computed<NoticeKind>(() => (kind.value === 'notConfigured' || kind.value === 'unavailable' ? 'unavailable' : 'error'))
const title = computed(() => (kind.value === null ? t('amz.error.http', { status: '?' }) : t(TITLES[kind.value], { status: props.error?.status ?? '?' })))
// Server prose (message) is shown as plain text only; it never carries credentials per contract.
const detail = computed(() => props.error?.reason ?? null)
const failedFirst = computed(() => props.phase === 'error' && !props.hasData)
// A settled response that does not belong to the current selection is discarded and said so; it is never an endless skeleton.
const discarded = computed(() => props.phase === 'success' && !props.hasData)
const loadingFirst = computed(() => !failedFirst.value && !props.hasData && props.phase !== 'error' && props.phase !== 'success')
const refreshing = computed(() => props.hasData && props.phase === 'loading')
const refreshFailed = computed(() => props.hasData && props.phase === 'error')
</script>

<template>
  <div class="amz-state" :aria-busy="phase === 'loading'">
    <StateNotice v-if="failedFirst" :kind="noticeKind" :title="title" :detail="detail">
      <template v-if="kind !== 'loginRequired'" #actions>
        <el-button size="small" @click="emit('retry')">{{ t('state.retry') }}</el-button>
      </template>
    </StateNotice>
    <StateNotice v-else-if="discarded" kind="error" :title="t('amz.error.invalid')" :detail="t('amz.error.discarded')">
      <template #actions>
        <el-button size="small" @click="emit('retry')">{{ t('state.retry') }}</el-button>
      </template>
    </StateNotice>
    <div v-else-if="loadingFirst" class="amz-state__skeleton" role="status">
      <div v-for="index in 5" :key="index" class="amz-state__bar" :style="{ width: `${100 - index * 9}%` }" />
      <span class="yfn-sr-only">{{ t('state.loading') }}</span>
    </div>
    <template v-else>
      <div v-if="refreshing" class="amz-state__progress" role="progressbar" :aria-label="t('state.refreshing')" />
      <StateNotice v-if="refreshFailed" kind="error" variant="banner" :title="t('state.refreshFailed')" :detail="detail ?? title">
        <template #actions>
          <el-button size="small" @click="emit('retry')">{{ t('state.retry') }}</el-button>
        </template>
      </StateNotice>
      <StateNotice v-if="isEmpty" kind="empty" :title="emptyTitle ?? t('state.empty.title')" :detail="emptyDetail ?? t('state.empty.detail')" />
      <div v-else class="amz-state__content" :class="{ 'amz-state__content--busy': refreshing }"><slot /></div>
    </template>
  </div>
</template>

<style scoped>
.amz-state { display: flex; flex-direction: column; gap: 8px; min-width: 0; }
.amz-state__skeleton { display: flex; flex-direction: column; gap: 10px; padding: 16px; background: var(--yfn-surface-panel); border: 1px solid var(--yfn-border); border-radius: var(--yfn-radius-panel); }
.amz-state__bar { height: 14px; border-radius: 999px; background: var(--yfn-gray-100); }
.amz-state__progress { height: 2px; border-radius: 2px; background: linear-gradient(90deg, transparent, var(--yfn-brand-500), transparent); }
.amz-state__content { min-width: 0; }
.amz-state__content--busy { opacity: 0.62; }
@media (prefers-reduced-motion: no-preference) {
  .amz-state__content { transition: opacity 0.15s ease; }
}
</style>
