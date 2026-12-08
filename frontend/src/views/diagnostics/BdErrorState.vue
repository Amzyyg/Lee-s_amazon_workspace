<script setup lang="ts">
// One request failure in fixed localized wording. The three contract errors (400 / 404 / 409) and transport failures
// stay distinct; the server's own prose detail is reachable but collapsed (never the primary message).
import { computed } from 'vue'
import { diagnosticsErrorKind } from '../../api/businessDiagnostics'
import type { ApiError } from '../../api/http'
import StateNotice from '../../components/state/StateNotice.vue'
import type { NoticeKind } from '../../components/state/notice'
import { t } from '../../i18n'
import { unavailableDetailKey } from './diagnosticsFormat'

const props = withDefaults(defineProps<{ error: ApiError; notFoundText?: string | null; retryable?: boolean }>(), { notFoundText: null, retryable: true })
const emit = defineEmits<{ retry: [] }>()

const view = computed<{ kind: NoticeKind; title: string; detail: string | null }>(() => {
  const error = props.error
  switch (diagnosticsErrorKind(error)) {
    case 'invalidQuery':
      return { kind: 'invalid', title: t('bd.err.invalidQuery'), detail: t('bd.err.invalidQueryDetail') }
    case 'notFound':
      return { kind: 'empty', title: t('bd.err.notFound'), detail: props.notFoundText }
    case 'unavailable': {
      const key = unavailableDetailKey(error.detail)
      return { kind: 'unavailable', title: t('bd.err.unavailable'), detail: key === null ? null : t(key) }
    }
    case 'endpointMissing':
      return { kind: 'unavailable', title: t('bd.err.endpointMissing'), detail: null }
    case 'serviceUnavailable':
      return { kind: 'unavailable', title: t('bd.err.serviceUnavailable'), detail: null }
    case 'network':
      return { kind: 'error', title: t('bd.err.network'), detail: null }
    case 'timeout':
      return { kind: 'error', title: t('bd.err.timeout'), detail: null }
    case 'invalidResponse':
      return { kind: 'error', title: t('bd.err.invalidResponse'), detail: null }
    default:
      return { kind: 'error', title: t('bd.err.server', { status: error.status ?? '?' }), detail: null }
  }
})

/** Server prose (detail of 400/404/409, or the validation path of a rejected reply), shown only on demand. */
const serverDetail = computed(() => props.error.detail ?? (props.error.kind === 'invalid' ? props.error.message : null))
</script>

<template>
  <StateNotice :kind="view.kind" :title="view.title" :detail="view.detail" variant="block">
    <template v-if="retryable" #actions>
      <el-button size="small" @click="emit('retry')">{{ t('bd.err.retry') }}</el-button>
    </template>
  </StateNotice>
  <details v-if="serverDetail" class="bd-raw">
    <summary>{{ t('bd.err.detail') }}</summary>
    <p class="bd-raw__text">{{ serverDetail }}</p>
  </details>
</template>
