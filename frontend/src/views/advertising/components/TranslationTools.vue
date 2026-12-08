<script setup lang="ts">
import type { TermTranslations } from '../../../composables/useTermTranslations'
import { t } from '../../../i18n'
defineProps<{ translation: TermTranslations; disabled?: boolean }>()
</script>
<template>
  <div class="translation-tools">
    <el-button size="small" type="warning" plain :loading="translation.busy.value" :disabled="disabled || translation.loading.value || translation.uncertain.value || !translation.pending.value.length" :title="t('translate.hint')" @click="translation.translate">{{ t('translate.button') }}</el-button>
    <el-button size="small" :disabled="translation.busy.value || translation.loading.value" @click="translation.lookup">{{ t('translate.read') }}</el-button>
    <span v-if="translation.status.value" class="translation-tools__status" role="status">{{ translation.status.value }}</span>
  </div>
</template>
<style scoped>
.translation-tools { display: flex; align-items: center; flex-wrap: wrap; gap: var(--yfn-space-2); min-width: 0; }
.translation-tools__status { font-size: var(--yfn-fs-sm); color: var(--yfn-text-secondary); overflow-wrap: anywhere; }
</style>
