<script setup lang="ts">
import { t } from '../../../i18n'

defineProps<{ enabled: boolean; plus14: boolean; plus21: boolean; loading: boolean; error: string | null }>()
const emit = defineEmits<{ 'update:enabled': [value: boolean]; 'update:plus14': [value: boolean]; 'update:plus21': [value: boolean]; retry: [] }>()
</script>

<template>
  <div class="cum-controls">
    <label class="cum-controls__toggle">
      <input type="checkbox" :checked="enabled" @change="emit('update:enabled', ($event.target as HTMLInputElement).checked)" />
      <span>{{ t('ads.terms.compare') }}</span>
    </label>
    <template v-if="enabled">
      <span class="cum-controls__fixed" :title="t('ads.cumulative.required')">{{ t('ads.cumulative.selected') }} · {{ t('ads.cumulative.plus7') }}</span>
      <label><input type="checkbox" :checked="plus14" @change="emit('update:plus14', ($event.target as HTMLInputElement).checked)" /> {{ t('ads.cumulative.plus14') }}</label>
      <label><input type="checkbox" :checked="plus21" @change="emit('update:plus21', ($event.target as HTMLInputElement).checked)" /> {{ t('ads.cumulative.plus21') }}</label>
      <el-tooltip :content="t('ads.cumulative.hint')" placement="bottom"><span tabindex="0" class="cum-controls__help" :aria-label="t('ads.cumulative.hint')">?</span></el-tooltip>
      <span v-if="loading" class="ads-sub" role="status">{{ t('ads.window.loading') }}</span>
      <span v-if="error" class="ads-notice ads-notice--err" role="alert">{{ t('ads.window.failed') }} {{ error }} <el-button size="small" @click="emit('retry')">{{ t('state.retry') }}</el-button></span>
    </template>
  </div>
</template>

<style scoped>
.cum-controls { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 12px; padding: 4px var(--yfn-space-3); font-size: var(--yfn-fs-sm); }
.cum-controls label { display: inline-flex; align-items: center; gap: 4px; white-space: nowrap; cursor: pointer; }
.cum-controls__toggle { font-weight: var(--yfn-fw-medium); }
.cum-controls__fixed { color: var(--yfn-text-secondary); }
.cum-controls__help { color: var(--yfn-brand-600); cursor: help; }
</style>
