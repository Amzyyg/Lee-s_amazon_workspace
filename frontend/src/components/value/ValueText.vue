<script setup lang="ts">
// Six value states, all visibly distinct (DESIGN_APPROVAL 8.2; AC-DAT-08).
import { t } from '../../i18n'
import type { ValueState } from '../../types/common'

withDefaults(defineProps<{ state: ValueState; text?: string | null; mono?: boolean }>(), { text: null, mono: false })
</script>

<template>
  <span v-if="state === 'present' || state === 'zero'" class="vs" :class="{ 'yfn-mono': mono }">{{ text ?? '' }}</span>
  <span v-else-if="state === 'null'" class="vs vs--missing" :title="t('value.missing')">
    <span aria-hidden="true">&mdash;</span><span class="yfn-sr-only">{{ t('value.missing') }}</span>
  </span>
  <span v-else-if="state === 'emptyString'" class="vs vs--empty" :title="t('value.emptyStringTitle')">
    <span class="yfn-mono" aria-hidden="true">""</span> {{ t('value.emptyString') }}
  </span>
  <span v-else-if="state === 'unknown'" class="vs vs--unknown">{{ t('value.unknown') }}</span>
  <span v-else class="vs vs--redacted">{{ t('value.redacted') }}</span>
</template>

<style scoped>
.vs {
  min-width: 0;
}

.vs--missing {
  color: var(--yfn-vs-missing-fg);
  border-bottom: 1px dotted var(--yfn-vs-missing-fg);
  cursor: help;
}

.vs--empty {
  display: inline-flex;
  gap: 4px;
  align-items: center;
  padding: 0 4px;
  border-radius: var(--yfn-radius-sm);
  background: var(--yfn-vs-empty-bg);
  color: var(--yfn-vs-empty-fg);
  font-size: var(--yfn-fs-xs);
}

.vs--unknown {
  font-style: italic;
  color: var(--yfn-vs-unknown-fg);
}

.vs--redacted {
  display: inline-block;
  padding: 0 6px;
  border-radius: var(--yfn-radius-sm);
  background: var(--yfn-vs-redacted-bg);
  color: var(--yfn-vs-redacted-fg);
  font-size: var(--yfn-fs-xs);
  font-weight: var(--yfn-fw-semibold);
}
</style>
