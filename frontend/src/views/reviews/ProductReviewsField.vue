<script setup lang="ts">
// One filter field in the dense Product Reviews bar: the label sits inline before the control. An unavailable
// reason or a static hint is a focusable marker (tooltip plus screen-reader text), never a permanent paragraph.
import { computed, useId } from 'vue'

const props = withDefaults(
  defineProps<{
    label: string
    /** Source unavailable: rendered as a warning marker. */
    reason?: string | null
    /** Static explanation, rendered as an info marker when no reason exists. */
    hint?: string | null
    /** Width of the inner control in pixels; omitted for controls that size themselves. */
    width?: number
    /** The slot holds a multi-line input or several controls, so the label names the group. */
    groupLabel?: boolean
    /** The slot holds the multi-line search field, which keeps a readable minimum width. */
    wide?: boolean
  }>(),
  { reason: null, hint: null, width: undefined, groupLabel: false, wide: false },
)

const uid = useId()
const id = `${uid}-c`
const labelId = `${uid}-l`

const note = computed(() => props.reason ?? props.hint)
</script>

<template>
  <div class="rv-f" :class="{ 'rv-f--group': groupLabel, 'rv-f--wide': wide }" :style="width !== undefined ? { '--rv-w': `${width}px` } : undefined">
    <span v-if="groupLabel" :id="labelId" class="rv-f__l">{{ label }}</span>
    <label v-else class="rv-f__l" :for="id">{{ label }}</label>
    <slot :id="id" :label-id="labelId" />
    <el-tooltip v-if="note" :content="note" placement="bottom">
      <span :class="['rv-f__why', { 'rv-f__why--info': !reason }]" tabindex="0" role="note">
        <span aria-hidden="true">{{ reason ? '!' : 'i' }}</span>
        <span class="yfn-sr-only">{{ note }}</span>
      </span>
    </el-tooltip>
  </div>
</template>
