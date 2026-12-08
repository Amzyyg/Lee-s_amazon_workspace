<script setup lang="ts">
// Query compare input (AC-ADV-41). Results open in the What-if drawer so every simulation
// result shares one presentation.
import { ref } from 'vue'
import QueryField from '../../../components/form/QueryField.vue'
import WhatIfFrame from '../../../components/whatif/WhatIfFrame.vue'
import { t } from '../../../i18n'

const emit = defineEmits<{ run: [query: string] }>()
const query = ref('')

function submit(): void {
  const value = query.value.trim()
  if (value) emit('run', value)
}
</script>

<template>
  <WhatIfFrame :title="t('simType.queryCompare')">
    <form class="qc yfn-qf-inline" @submit.prevent="submit">
      <QueryField :label="t('terms.queryCompare.label')" width="xl" :hint="t('terms.queryCompare.hint')">
        <template #default="{ id }">
          <el-input :id="id" v-model="query" clearable :placeholder="t('terms.queryCompare.placeholder')" />
        </template>
      </QueryField>
      <el-button native-type="submit" :disabled="query.trim().length === 0">{{ t('terms.queryCompare.open') }}</el-button>
    </form>
  </WhatIfFrame>
</template>

<style scoped>
.qc {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  gap: var(--yfn-space-3);
}
</style>
