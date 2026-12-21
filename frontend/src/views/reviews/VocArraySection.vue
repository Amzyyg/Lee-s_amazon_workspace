<script setup lang="ts">
// One customer voice detail array. The three states stay distinct: `null` means the source did not report the
// array, `[]` means it reported no entries, and a non-empty array is read in full. Long arrays are windowed in
// steps of 20 for rendering only; no entry text is truncated and no further request is made.
import { computed, ref } from 'vue'
import { ElCollapse as epCollapse } from 'element-plus/es/components/collapse/index'
import CopyButton from '../../components/value/CopyButton.vue'
import IdText from '../../components/value/IdText.vue'
import TagBadge from '../../components/value/TagBadge.vue'
import ValueText from '../../components/value/ValueText.vue'
import { t, type MessageKey } from '../../i18n'
import { registerLocalElementPlus } from '../../plugins/elementPlus'
import { formatDecimal } from '../../utils/format'
import { returnReasonLabel, formatPoints, valueStateOf, type VocSectionEntry } from './reviewsFormat'
import 'element-plus/theme-chalk/el-collapse.css'
import 'element-plus/theme-chalk/el-collapse-item.css'

registerLocalElementPlus(epCollapse)

const props = defineProps<{
  titleKey: MessageKey
  /** Normalised entries, or null when the source did not report the array at all. */
  entries: VocSectionEntry[] | null
  kind: 'buckets' | 'summaries' | 'comments' | 'reviews'
  defaultOpen: boolean
  /** Marks VoC content that is not linked to the reviews or returns tabs. */
  inSnapshot?: boolean
}>()

const STEP = 20

const open = ref<string[]>(props.defaultOpen ? ['section'] : [])
const shownCount = ref(STEP)

const total = computed(() => props.entries?.length ?? 0)
const shown = computed(() => (props.entries ?? []).slice(0, shownCount.value))
const remaining = computed(() => Math.max(total.value - shown.value.length, 0))
const heading = computed(() => (props.entries === null ? t(props.titleKey) : `${t(props.titleKey)} (${total.value})`))

function onOpen(value: string[]): void {
  open.value = value
}

function showMore(): void {
  shownCount.value += STEP
}

function copyLabel(): string {
  return props.kind === 'reviews' ? t('reviews.field.comment') : t('reviews.col.customerComments')
}
</script>

<template>
  <el-collapse class="rv-ins__collapse" :model-value="open" @update:model-value="onOpen">
    <el-collapse-item name="section">
      <template #title>
        <span class="rv-ins__inline">
          <span>{{ heading }}</span>
          <TagBadge v-if="inSnapshot" :label="t('reviews.inSnapshot')" />
        </span>
      </template>

      <ValueText v-if="entries === null" state="null" />
      <p v-if="entries === null" class="rv-ins__note">{{ t('reviews.notReported') }}</p>
      <p v-else-if="total === 0" class="rv-ins__note">{{ t('reviews.noEntries') }}</p>

      <ul v-else class="rv-ins__entries">
        <li v-for="(entry, index) in shown" :key="index" class="rv-ins__entry">
          <span class="rv-ins__index">#{{ index + 1 }}</span>

          <div v-if="kind === 'buckets'" class="rv-ins__bucket">
            <span v-if="entry.title" class="rv-ins__text" :title="entry.title">{{ returnReasonLabel(entry.title) }}</span>
            <ValueText v-else :state="valueStateOf(entry.title)" />
            <span class="yfn-num">{{ entry.count === null ? t('value.missing') : formatDecimal(entry.count, 'integer') }}</span>
            <span class="yfn-num" :title="t('reviews.points')">{{ formatPoints(entry.percent) ?? t('value.missing') }}</span>
          </div>

          <template v-else>
            <span class="rv-ins__blockhead">
              <template v-if="kind === 'reviews'">
                <strong v-if="entry.title" class="rv-ins__text">{{ entry.title }}</strong>
                <ValueText v-else :state="valueStateOf(entry.title)" />
              </template>
              <CopyButton v-if="entry.text" :text="entry.text" :label="copyLabel()" icon />
            </span>
            <p v-if="entry.text" class="rv-ins__text">{{ entry.text }}</p>
            <ValueText v-else :state="valueStateOf(entry.text)" />
            <IdText v-if="entry.orderId !== null" icon-copy :value="entry.orderId" :label="t('reviews.field.orderId')" :max="24" />
            <p v-if="entry.time !== null" class="rv-ins__note">
              <span class="yfn-num">{{ entry.time }}</span> ({{ t('reviews.sourceTime') }})
            </p>
          </template>
        </li>
      </ul>

      <p v-if="remaining > 0" class="rv-ins__actions">
        <el-button size="small" @click="showMore">{{ t('reviews.showMore', { count: remaining }) }}</el-button>
        <span class="rv-ins__note">{{ t('reviews.remaining', { count: remaining }) }}</span>
      </p>
    </el-collapse-item>
  </el-collapse>
</template>
