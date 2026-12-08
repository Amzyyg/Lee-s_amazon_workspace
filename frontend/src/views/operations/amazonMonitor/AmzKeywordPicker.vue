<script setup lang="ts">
// Site + keyword hierarchy of the keyword desk (replaces the single long selector). Sites are grouped by their exact site
// string; the keywords of the active site are compact chips carrying the exact target identity (keyword text, display
// name when it differs, disabled = paused but readable). Choosing a site selects its first enabled keyword (else its first).
import { computed, ref, useId } from 'vue'
import { t } from '../../../i18n'
import type { AmzTarget } from '../../../types/amazonMonitor'
import { groupBySite } from './amazonMonitorModel'

const props = defineProps<{ targets: AmzTarget[]; selectedId: string | null }>()
const emit = defineEmits<{ choose: [id: string] }>()

const groups = computed(() => groupBySite(props.targets))
const selected = computed(() => props.targets.find((target) => target.id === props.selectedId) ?? null)
const activeSite = computed(() => selected.value?.site ?? groups.value[0]?.site ?? null)
const filter = ref('')
const FILTER_FROM = 13
const siteTargets = computed(() => groups.value.find((group) => group.site === activeSite.value)?.targets ?? [])
const shown = computed(() => {
  const needle = filter.value.trim().toLowerCase()
  if (needle === '') return siteTargets.value
  return siteTargets.value.filter((target) => (target.keyword ?? '').toLowerCase().includes(needle) || target.name.toLowerCase().includes(needle))
})
const word = (target: AmzTarget): string => target.keyword || target.name || target.id
const alias = (target: AmzTarget): string | null => (target.name !== '' && target.name !== target.keyword ? target.name : null)

function chooseSite(site: string): void {
  if (site === activeSite.value) return
  const list = groups.value.find((group) => group.site === site)?.targets ?? []
  const next = list.find((target) => target.enabled) ?? list[0]
  if (next) { filter.value = ''; emit('choose', next.id) }
}
const ids = useId()
const siteTab = (index: number): string => `${ids}-site-${index}`
function onSiteKey(event: KeyboardEvent, index: number): void {
  const last = groups.value.length - 1
  const next = event.key === 'ArrowRight' ? (index === last ? 0 : index + 1) : event.key === 'ArrowLeft' ? (index === 0 ? last : index - 1) : event.key === 'Home' ? 0 : event.key === 'End' ? last : -1
  if (next < 0) return
  event.preventDefault()
  ;(event.currentTarget as HTMLElement | null)?.parentElement?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next]?.focus()
}
</script>

<template>
  <div class="kp">
    <div class="kp__sites" role="tablist" :aria-label="t('amz.kw.sites')">
      <span class="kp__label" aria-hidden="true">{{ t('amz.target.site') }}</span>
      <button
        v-for="(group, index) in groups"
        :id="siteTab(index)"
        :key="group.site"
        type="button"
        role="tab"
        class="kp__site"
        :aria-selected="group.site === activeSite"
        :tabindex="group.site === activeSite ? 0 : -1"
        :data-amz-site="group.site"
        @click="chooseSite(group.site)"
        @keydown="onSiteKey($event, index)"
      >
        <span>{{ group.site }}</span><span class="kp__n">{{ group.targets.length }}</span>
      </button>
    </div>
    <div class="kp__words" role="tabpanel" :aria-labelledby="siteTab(Math.max(0, groups.findIndex((group) => group.site === activeSite)))">
      <span class="kp__label" aria-hidden="true">{{ t('amz.target.keyword') }}</span>
      <input
        v-if="siteTargets.length >= FILTER_FROM"
        :value="filter"
        class="kp__filter"
        type="search"
        :placeholder="t('amz.rail.filter')"
        :aria-label="t('amz.rail.filterLabel', { kind: t('amz.target.keyword') })"
        @input="filter = ($event.target as HTMLInputElement).value"
      />
      <ul class="kp__list" :aria-label="t('amz.kw.keywordsOf', { site: activeSite ?? '' })">
        <li v-for="target in shown" :key="target.id">
          <button
            type="button"
            class="kp__word"
            :class="{ 'kp__word--on': target.id === selectedId, 'kp__word--off': !target.enabled }"
            :data-amz-target="target.id"
            :aria-current="target.id === selectedId ? 'true' : undefined"
            :title="[word(target), alias(target), target.site, target.enabled ? '' : t('amz.target.disabledNote')].filter(Boolean).join(' · ')"
            @click="emit('choose', target.id)"
          >
            <span class="kp__term">{{ word(target) }}</span>
            <span v-if="alias(target)" class="kp__alias">{{ alias(target) }}</span>
            <span v-if="!target.enabled" class="kp__paused"><span aria-hidden="true">Ⅱ</span><span class="yfn-sr-only">{{ t('amz.target.disabledNote') }}</span></span>
          </button>
        </li>
        <li v-if="shown.length === 0" class="kp__none">{{ t('amz.rail.noMatch') }}</li>
      </ul>
    </div>
  </div>
</template>

<style scoped>
.kp { display: flex; flex-direction: column; min-width: 0; border: 1px solid var(--yfn-border); border-radius: var(--yfn-radius-panel); background: var(--yfn-surface-panel); overflow: hidden; }
.kp__label { flex: 0 0 auto; min-width: 44px; color: var(--yfn-text-muted); font-size: 11px; font-weight: var(--yfn-fw-semibold); }
.kp__sites { display: flex; flex-wrap: wrap; align-items: center; gap: 4px; padding: 6px 10px; background: var(--yfn-surface-head); border-bottom: 1px solid var(--yfn-border); }
.kp__sites > .kp__label { display: inline-flex; align-items: center; gap: 5px; color: var(--yfn-text-primary); }
.kp__sites > .kp__label::before { content: ''; width: 3px; height: 11px; border-radius: 2px; background: var(--yfn-brand-600); }
.kp__site { display: inline-flex; align-items: center; gap: 5px; min-height: 24px; padding: 0 8px; border: 1px solid var(--yfn-border); border-radius: var(--yfn-radius-sm); background: var(--yfn-surface-panel); color: var(--yfn-text-body); font: inherit; font-size: var(--yfn-fs-xs); font-weight: var(--yfn-fw-medium); cursor: pointer; transition: var(--yfn-transition-colors); }
.kp__site:hover { border-color: var(--yfn-border-strong); color: var(--yfn-text-primary); }
.kp__site[aria-selected="true"] { border-color: var(--yfn-brand-600); background: var(--yfn-brand-600); color: var(--yfn-text-inverse); font-weight: var(--yfn-fw-semibold); }
.kp__site:focus-visible, .kp__word:focus-visible { outline: none; box-shadow: var(--yfn-focus-ring); }
.kp__n { padding: 0 4px; border-radius: var(--yfn-radius-sm); background: var(--yfn-surface-sunken); color: var(--yfn-text-secondary); font-size: 10.5px; line-height: 15px; font-variant-numeric: tabular-nums; }
.kp__site[aria-selected="true"] .kp__n { background: var(--yfn-brand-700); color: var(--yfn-text-inverse); }
.kp__words { display: flex; flex-wrap: wrap; align-items: flex-start; gap: 4px 6px; min-width: 0; padding: 6px 10px; }
.kp__words > .kp__label { padding-top: 4px; }
.kp__filter { width: 148px; height: 24px; padding: 0 6px; border: 1px solid var(--yfn-border-strong); border-radius: var(--yfn-radius-sm); background: var(--yfn-surface-panel); color: var(--yfn-text-primary); font: inherit; font-size: var(--yfn-fs-xs); }
.kp__filter:focus-visible { outline: none; border-color: var(--yfn-brand-500); box-shadow: var(--yfn-brand-focus-glow); }
.kp__list { display: flex; flex: 1 1 0; flex-wrap: wrap; gap: 4px; min-width: 0; max-height: 88px; margin: 0; padding: 0; overflow-y: auto; list-style: none; scrollbar-width: thin; }
.kp__word { position: relative; display: inline-flex; align-items: baseline; gap: 5px; max-width: 248px; min-height: 24px; padding: 2px 8px; border: 1px solid var(--yfn-border); border-radius: var(--yfn-radius-sm); background: var(--yfn-surface-panel); color: var(--yfn-text-body); font: inherit; font-size: var(--yfn-fs-xs); font-weight: var(--yfn-fw-medium); cursor: pointer; transition: var(--yfn-transition-colors); }
.kp__word:hover { border-color: var(--yfn-brand-500); color: var(--yfn-text-primary); }
.kp__word--on { border-color: var(--yfn-brand-600); background: var(--yfn-brand-50); color: var(--yfn-brand-700); font-weight: var(--yfn-fw-semibold); }
.kp__word--off:not(.kp__word--on) { color: var(--yfn-text-muted); border-style: dashed; }
.kp__term, .kp__alias { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.kp__alias { color: var(--yfn-text-muted); font-size: 11px; font-weight: 400; }
.kp__word--on .kp__alias { color: var(--yfn-brand-600); }
.kp__paused { font-size: 9px; font-weight: 800; color: var(--yfn-warning-600); }
.kp__none { padding: 4px; color: var(--yfn-text-muted); font-size: 11px; }
</style>
