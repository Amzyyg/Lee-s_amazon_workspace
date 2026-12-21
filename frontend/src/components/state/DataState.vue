<script setup lang="ts">
// Record-state precedence. Exactly one primary state renders; loading/error/invalid/unavailable never show stale rows.
import { computed } from 'vue'
import type { ApiError } from '../../api/http'
import type { RequestPhase } from '../../composables/useRequest'
import { t } from '../../i18n'
import type { ResponseMeta } from '../../types/common'
import StateNotice from './StateNotice.vue'

const props = withDefaults(
  defineProps<{
    phase: RequestPhase
    error: ApiError | null
    hasData: boolean
    isEmpty: boolean
    meta?: ResponseMeta | null
    stale?: boolean
    invalid?: string[]
    idleTitle?: string | null
    idleDetail?: string | null
    emptyTitle?: string | null
    emptyDetail?: string | null
    skeletonRows?: number
  }>(),
  {
    meta: null,
    stale: false,
    invalid: () => [],
    idleTitle: null,
    idleDetail: null,
    emptyTitle: null,
    emptyDetail: null,
    skeletonRows: 6,
  },
)

const emit = defineEmits<{ retry: [] }>()

const unavailableReason = computed<string | null>(() => {
  if (props.phase === 'loading') return null
  if (props.error?.kind === 'unavailable') return props.error.reason ?? t('state.unavailable.noReason')
  if (props.phase !== 'error' && props.meta?.completeness === 'unavailable') {
    return props.meta.unavailableReason ?? t('state.unavailable.noReason')
  }
  return null
})

type Primary = 'unavailable' | 'invalid' | 'error' | 'loading' | 'idle' | 'empty' | 'content'

const primary = computed<Primary>(() => {
  if (unavailableReason.value !== null) return 'unavailable'
  if (props.invalid.length > 0 && props.phase !== 'loading') return 'invalid'
  if (props.phase === 'error') return 'error'
  if (props.phase === 'loading') return 'loading'
  if (props.phase === 'idle' && !props.hasData) return 'idle'
  if (props.isEmpty) return 'empty'
  return 'content'
})

const errorTitle = computed(() => {
  const error = props.error
  if (!error) return t('state.error.generic')
  switch (error.kind) {
    case 'http':
      return t('state.error.http', { status: error.status ?? '?' })
    case 'network':
      return t('state.error.network')
    case 'invalid':
      return t('state.error.invalid')
    case 'timeout':
      return t('state.error.timeout')
    default:
      return t('state.error.generic')
  }
})

const errorDetail = computed(() => props.error?.reason ?? props.error?.message ?? null)

const partialDetail = computed(() => {
  const coverage = props.meta?.coverage
  if (!coverage) return null
  const covered = coverage.coveredDays ?? '?'
  const expected = coverage.expectedDays ?? '?'
  const missing = coverage.missingDates.length > 0 ? coverage.missingDates.join(', ') : t('state.partial.noMissingList')
  return t('state.partial.detail', { covered, expected, missing })
})

const showContent = computed(() => primary.value === 'content' || primary.value === 'empty')
const refreshing = computed(() => false)
const refreshFailed = computed(() => false)
const partial = computed(() => primary.value === 'content' && props.hasData && props.meta?.completeness === 'partial')
</script>

<template>
  <div class="ds" :aria-busy="phase === 'loading'">
    <StateNotice
      v-if="primary === 'unavailable'"
      kind="unavailable"
      :title="t('state.unavailable.title')"
      :detail="unavailableReason"
    />
    <StateNotice v-else-if="primary === 'invalid'" kind="invalid" :title="t('state.invalid.title')" :items="invalid" />
    <StateNotice v-else-if="primary === 'error'" kind="error" :title="errorTitle" :detail="errorDetail">
      <template #actions>
        <el-button size="small" @click="emit('retry')">{{ t('state.retry') }}</el-button>
      </template>
    </StateNotice>
    <div
      v-else-if="primary === 'loading'"
      class="ds__skeleton"
      :style="{ '--ds-rows': String(Math.max(3, skeletonRows)) }"
      :aria-label="t('state.loading')"
    >
      <div class="ds__skel-head">
        <span class="ds__skel-pill"><i class="ds__skel-dot" aria-hidden="true" />{{ t('state.loading') }}</span>
      </div>
      <div class="ds__bar ds__bar--head" />
      <div v-for="index in skeletonRows" :key="index" class="ds__bar" />
    </div>
    <StateNotice
      v-else-if="primary === 'idle'"
      kind="idle"
      :title="idleTitle ?? t('state.idle.title')"
      :detail="idleDetail"
    >
      <template v-if="$slots['idle-actions']" #actions>
        <slot name="idle-actions" />
      </template>
    </StateNotice>

    <template v-if="showContent">
      <div v-if="refreshing" class="ds__progress" role="progressbar" :aria-label="t('state.refreshing')" />
      <StateNotice
        v-if="refreshFailed"
        kind="error"
        variant="banner"
        :title="t('state.refreshFailed')"
        :detail="errorDetail"
      >
        <template #actions>
          <el-button size="small" @click="emit('retry')">{{ t('state.retry') }}</el-button>
        </template>
      </StateNotice>
      <StateNotice v-if="stale" kind="stale" variant="banner" :title="t('state.stale.title')" :detail="t('state.stale.detail')" />
      <StateNotice v-if="partial" kind="partial" variant="banner" :title="t('state.partial.title')" :detail="partialDetail" />
      <StateNotice
        v-if="primary === 'empty'"
        kind="empty"
        :title="emptyTitle ?? t('state.empty.title')"
        :detail="emptyDetail ?? t('state.empty.detail')"
      />
      <div v-else class="ds__content" :class="{ 'ds__content--busy': refreshing }">
        <slot />
      </div>
    </template>
  </div>
</template>

<style scoped>
.ds {
  display: flex;
  flex-direction: column;
  gap: 6px;
  position: relative;
  min-width: 0;
}

.ds__skeleton {
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-height: calc(var(--ds-rows, 6) * var(--yfn-row-h) + 54px);
  padding: 10px 12px;
  background: var(--yfn-surface-sunken);
  border: 1px dashed var(--yfn-border-strong);
  border-radius: var(--yfn-radius-panel);
  box-shadow: var(--yfn-shadow-panel);
}

.ds__skel-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: var(--yfn-fs-xs);
  color: var(--yfn-text-secondary);
}

.ds__skel-pill {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  color: var(--yfn-sky-hi);
  font-weight: var(--yfn-fw-bold);
}

.ds__skel-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--yfn-sky-hi);
  box-shadow: var(--yfn-dot-info-ring);
}

.ds__bar {
  height: var(--yfn-row-h);
  border-radius: var(--yfn-radius-sm);
  background: linear-gradient(90deg, var(--yfn-skel-base) 25%, var(--yfn-skel-shine) 50%, var(--yfn-skel-base) 75%);
  background-size: 200% 100%;
  animation: ds-shimmer 1.4s ease-in-out infinite;
}

.ds__bar--head {
  height: 26px;
  background: linear-gradient(90deg, var(--yfn-surface-head) 25%, var(--yfn-skel-shine) 50%, var(--yfn-surface-head) 75%);
  background-size: 200% 100%;
}

.ds__progress {
  height: 2px;
  background: linear-gradient(90deg, transparent, var(--yfn-brand-500), transparent);
  background-size: 50% 100%;
  background-repeat: no-repeat;
  animation: ds-progress 1.1s linear infinite;
}

.ds__content {
  min-width: 0;
  transition: opacity var(--yfn-dur-base) var(--yfn-ease);
}

.ds__content--busy {
  opacity: 0.6;
}

@keyframes ds-shimmer {
  from {
    background-position: 200% 0;
  }
  to {
    background-position: -200% 0;
  }
}

@keyframes ds-progress {
  from {
    background-position: -50% 0;
  }
  to {
    background-position: 150% 0;
  }
}
</style>
