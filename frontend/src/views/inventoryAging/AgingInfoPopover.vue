<script setup lang="ts">
// One exclamation icon next to the page title replaces the standing meta line, partial banner, warning banners and the
// "about" button. Hover or keyboard focus previews the panel; a click pins it open until Escape, a second click or a click
// outside. Native button + non-teleported panel (no new dependency); the icon turns orange when a quality warning exists.
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { t } from '../../i18n'
import type { AgingInfoModel } from './agingInfo'
import './aging.css'

const props = defineProps<{ info: AgingInfoModel }>()

const root = ref<HTMLElement | null>(null)
const hovered = ref(false)
const focused = ref(false)
const pinned = ref(false)
const open = computed(() => pinned.value || hovered.value || focused.value)
const panelId = `ag-info-${Math.random().toString(36).slice(2, 9)}`

function close(): void { pinned.value = false; hovered.value = false; focused.value = false }
/** First click pins the (possibly already previewed) panel; a click on a pinned panel closes it fully. */
function toggle(): void { if (pinned.value) close(); else pinned.value = true }
function onFocusOut(event: FocusEvent): void {
  const next = event.relatedTarget as Node | null
  if (next !== null && root.value?.contains(next)) return
  focused.value = false
}
function onDocumentClick(event: MouseEvent): void {
  const target = event.target as Node | null
  if (target !== null && root.value?.contains(target)) return
  pinned.value = false
}
watch(pinned, (value) => {
  if (typeof document === 'undefined') return
  if (value) document.addEventListener('click', onDocumentClick, true)
  else document.removeEventListener('click', onDocumentClick, true)
})
onBeforeUnmount(() => { if (typeof document !== 'undefined') document.removeEventListener('click', onDocumentClick, true) })

const label = computed(() => (props.info.warn ? t('aging.info.buttonWarn') : t('aging.info.button')))
</script>

<template>
  <span
    ref="root"
    class="ag-info"
    :class="{ 'ag-info--warn': info.warn }"
    @mouseenter="hovered = true"
    @mouseleave="hovered = false"
    @focusin="focused = true"
    @focusout="onFocusOut"
    @keydown.esc.stop="close"
  >
    <button
      type="button"
      class="ag-info__btn"
      :aria-label="label"
      :title="label"
      :aria-expanded="open ? 'true' : 'false'"
      :aria-controls="panelId"
      @click="toggle"
    >!</button>
    <div v-show="open" :id="panelId" class="ag-info__panel" role="dialog" :aria-label="t('aging.info.title')">
      <dl class="ag-info__facts">
        <div class="ag-info__fact">
          <dt>{{ t('aging.info.completeness') }}</dt>
          <dd :class="{ 'ag-info__warn': info.completeness === 'partial' }">{{ info.completenessLabel }}</dd>
        </div>
        <div class="ag-info__fact">
          <dt>{{ t('aging.meta.asOf') }}</dt>
          <dd class="yfn-num">{{ info.asOfText }}</dd>
        </div>
        <div class="ag-info__fact">
          <dt>{{ t('aging.meta.rows') }}</dt>
          <dd class="yfn-num">{{ info.rowCountText }}</dd>
        </div>
        <div class="ag-info__fact">
          <dt>{{ t('aging.info.scope') }}</dt>
          <dd>{{ info.scopeText }}</dd>
        </div>
        <div v-for="row in info.quality" :key="row.label" class="ag-info__fact">
          <dt>{{ row.label }}</dt>
          <dd class="yfn-num">{{ row.value }}</dd>
        </div>
      </dl>
      <p v-if="info.completenessDetail" class="ag-info__p ag-info__detail">{{ info.completenessDetail }}</p>
      <section v-if="info.warnings.length > 0" class="ag-info__sec">
        <h3 class="ag-info__h">{{ t('aging.info.warnings') }}</h3>
        <ul class="ag-info__list">
          <li v-for="warning in info.warnings" :key="warning.code" :class="{ 'ag-info__warn': warning.code !== 'noPublishedSnapshot' }">{{ warning.text }}</li>
        </ul>
      </section>
      <section class="ag-info__sec">
        <h3 class="ag-info__h">{{ t('aging.about.button') }}</h3>
        <p v-for="(note, index) in info.notes" :key="index" class="ag-info__p">{{ note }}</p>
      </section>
    </div>
  </span>
</template>
