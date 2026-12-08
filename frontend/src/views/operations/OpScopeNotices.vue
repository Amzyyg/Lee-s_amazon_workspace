<script setup lang="ts">
// The single banner slot of the scope (DESIGN.md 5/11.2): open run, current refresh outcome, missing weeks, adapter
// unconfirmed. The view computes the list; this only renders it. A banner may link into the central history area.
import StateNotice from '../../components/state/StateNotice.vue'
import type { ScopeNotice } from './viewTypes'

defineProps<{ items: ScopeNotice[] }>()
</script>

<template>
  <StateNotice
    v-for="item in items"
    :key="item.id"
    :kind="item.kind"
    variant="banner"
    :title="item.title"
    :detail="item.detail ?? null"
    :items="item.items ?? []"
  >
    <template v-if="item.link" #actions>
      <RouterLink :to="item.link.to" class="osn__link">{{ item.link.label }}</RouterLink>
    </template>
  </StateNotice>
</template>

<style scoped>
.osn__link {
  font-size: var(--yfn-fs-sm);
}
</style>
