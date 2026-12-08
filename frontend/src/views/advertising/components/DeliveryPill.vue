<script setup lang="ts">
// Latest observed delivery state of an ad group / target with its evidence. It comes from the latest collected
// records and does NOT change with the selected reporting dates. Unknown is not enabled.
import { computed } from 'vue'
import { t, type MessageKey } from '../../../i18n'
import type { DeliveryState } from '../../../types/adsWorkflow'
import { formatTimestamp } from '../../../utils/format'

const props = withDefaults(defineProps<{ delivery: DeliveryState | null | undefined; quietUnknown?: boolean }>(), { quietUnknown: false })

const state = computed(() => props.delivery?.state ?? 'unknown')
const tone = computed(() => ({ enabled: 'ok', paused: 'warn', archived: 'idle', unknown: 'idle' })[state.value])
const quiet = computed(() => props.quietUnknown && state.value === 'unknown')
const levelKey = (level: string): MessageKey => `ads.delivery.level.${level}` as MessageKey
</script>

<template>
  <el-popover placement="bottom-start" trigger="hover" :width="320" :show-after="200">
    <template #reference>
      <span class="ads-tone" :class="`ads-tone--${tone}`" tabindex="0">{{ quiet ? '—' : t(`ads.delivery.${state}` as MessageKey) }}</span>
    </template>
    <div class="dp">
      <p class="dp__reason">{{ delivery?.reason ?? t('ads.delivery.noReason') }}</p>
      <p class="dp__note">{{ t('ads.delivery.note') }}</p>
      <ul v-if="delivery && delivery.evidence.length > 0" class="dp__list">
        <li v-for="(item, index) in delivery.evidence" :key="index">
          <strong>{{ t(levelKey(item.level)) }}</strong>: {{ item.raw ?? t('ads.delivery.notProvided') }};
          {{ t('ads.delivery.businessDate') }} {{ item.businessDate ?? '—' }};
          {{ t('ads.delivery.observed') }} {{ formatTimestamp(item.observedAt) ?? '—' }}
        </li>
      </ul>
    </div>
  </el-popover>
</template>

<style scoped>
.dp {
  display: flex;
  flex-direction: column;
  gap: var(--yfn-space-1);
  font-size: var(--yfn-fs-sm);
}

.dp__reason,
.dp__note {
  margin: 0;
}

.dp__note {
  color: var(--yfn-text-muted);
}

.dp__list {
  margin: 0;
  padding-left: var(--yfn-space-4);
}
</style>
