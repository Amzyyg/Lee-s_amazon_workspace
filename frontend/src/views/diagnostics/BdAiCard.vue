<script setup lang="ts">
// Reserved AI placeholder (V1 has no model integration): states the pending status and the reserved capabilities of
// the server's `ai` block. It makes no request, holds no setting and never shows a generated conclusion.
import { t } from '../../i18n'
import type { BdAi } from '../../types/businessDiagnostics'
import { tx } from './diagnosticsFormat'

defineProps<{ ai: BdAi | null }>()
</script>

<template>
  <aside class="bd-ai" :aria-label="t('bd.ai.title')">
    <header class="bd-ai__head">
      <h2 class="bd-ai__title">{{ t('bd.ai.title') }}</h2>
      <span class="bd-chip bd-chip--pending">{{ t('bd.ai.status') }}</span>
    </header>
    <p class="bd-ai__body">{{ t('bd.ai.body') }}</p>
    <p v-if="ai && ai.reservedCapabilities.length > 0" class="bd-ai__caps">
      <span class="bd-muted">{{ t('bd.ai.capabilities') }}</span>
      <span v-for="capability in ai.reservedCapabilities" :key="capability" class="bd-chip bd-chip--ghost">{{ tx(`bd.ai.cap.${capability}`, capability) }}</span>
    </p>
    <details class="bd-disclosure">
      <summary>{{ t('bd.ai.more') }}</summary>
      <p>{{ t('bd.ai.moreBody') }}</p>
    </details>
  </aside>
</template>
