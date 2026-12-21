<script setup lang="ts">
import { ref, watch } from 'vue'

const props = withDefaults(
  defineProps<{
    title: string
    countText?: string
    open?: boolean
  }>(),
  {
    open: false,
  },
)

const emit = defineEmits<{
  'update:open': [value: boolean]
}>()

const isOpen = ref(props.open)
const rootEl = ref<HTMLElement | null>(null)

watch(
  () => props.open,
  (next) => {
    isOpen.value = next
  },
)

function setOpen(next: boolean): void {
  isOpen.value = next
  emit('update:open', next)
}

function toggle(): void {
  setOpen(!isOpen.value)
}

function scrollIntoView(): void {
  rootEl.value?.scrollIntoView({ behavior: 'smooth', block: 'start' })
}

defineExpose({ setOpen, scrollIntoView, el: rootEl })
</script>

<template>
  <section ref="rootEl" class="yfn-panel yfn-collapse" :class="{ 'is-open': isOpen }">
    <button type="button" class="yfn-collapse-btn" :aria-expanded="isOpen" @click="toggle">
      <div class="yfn-collapse-left">
        <span class="yfn-panel-title">{{ title }}</span>
        <span v-if="countText" class="yfn-note">{{ countText }}</span>
      </div>
      <div class="yfn-collapse-right">
        <span class="yfn-collapse-toggle">{{ isOpen ? '收起明细 ▲' : '展开明细 ▼' }}</span>
      </div>
    </button>
    <div v-show="isOpen" class="yfn-panel-body yfn-collapse-body">
      <slot />
    </div>
  </section>
</template>
