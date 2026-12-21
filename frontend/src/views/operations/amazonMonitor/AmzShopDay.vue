<script setup lang="ts">
import { computed, onActivated, onDeactivated, ref, useId, watch } from 'vue'
import StateNotice from '../../../components/state/StateNotice.vue'
import { t } from '../../../i18n'
import type { AmzDayView, AmzTarget } from '../../../types/amazonMonitor'
import AmzDatePicker from './AmzDatePicker.vue'
import AmzDayDock from './AmzDayDock.vue'
import AmzMerchToolbar from './AmzMerchToolbar.vue'
import AmzTargetRail from './AmzTargetRail.vue'
import AmzShopDayRows from './AmzShopDayRows.vue'
import { DAY_VIEWS, resolveTargetId, targetName, type AmzLayout } from './amazonMonitorModel'
const props = defineProps<{ targets: AmzTarget[]; layout: AmzLayout; filtered?: boolean; suspended?: boolean }>()
const emit = defineEmits<{ 'update:layout': [value: AmzLayout] }>()

const targetId = ref<string | null>(resolveTargetId(props.targets, null))
const overview = ref(false), shopPage = ref(1)
const perPage = 4
watch(() => props.targets.map(s => s.id).join('\n'), () => { targetId.value = resolveTargetId(props.targets,targetId.value); shopPage.value = 1 })
const target = computed(() => props.targets.find((entry) => entry.id === targetId.value) ?? null)

/** null = follow the latest source date with data (server-resolved on every read); a string = explicitly pinned date. */
const pinnedDate = ref<string | null>(null)
const view = ref<AmzDayView>('all')
const draftQ = ref('')
const appliedQ = ref('')
const active = ref(true)
onActivated(() => { active.value = true }); onDeactivated(() => { active.value = false })
const pages = computed(() => Math.ceil(props.targets.length / perPage))
const visible = computed(() => overview.value ? props.targets.slice((shopPage.value-1)*perPage, shopPage.value*perPage) : target.value ? [target.value] : [])
const rows = ref<InstanceType<typeof AmzShopDayRows>[]>([])
const single = computed(() => overview.value ? null : rows.value.find(r => r.day?.targetId === targetId.value) ?? null)
const latest = computed(() => single.value?.latest ?? null)
const shownDate = computed(() => pinnedDate.value ?? single.value?.day?.date ?? null)
const loading = computed(() => rows.value.some(r => r.loading))
function chooseTarget(id: string) { overview.value = false; targetId.value = id }
function chooseAll() { overview.value = true; shopPage.value = 1 }
function chooseDate(date: string) { pinnedDate.value = date }
function followLatest() { pinnedDate.value = null }
function chooseView(v: AmzDayView) { view.value = v }
function applySearch(q: string) { appliedQ.value = q }
function resetSearch() { draftQ.value = ''; appliedQ.value = '' }
function refresh() { if (active.value) rows.value.forEach(r => r.refresh()) }
defineExpose({refresh, loading, chooseTarget})

const ids = useId()
const tabId = (value: AmzDayView): string => `${ids}-view-${value}`
const panelId = `${ids}-day-panel`
function onViewKey(event: KeyboardEvent, index: number): void {
  const last = DAY_VIEWS.length - 1
  const next = event.key === 'ArrowRight' ? (index === last ? 0 : index + 1) : event.key === 'ArrowLeft' ? (index === 0 ? last : index - 1) : event.key === 'Home' ? 0 : event.key === 'End' ? last : -1
  if (next < 0) return
  event.preventDefault()
  ;(event.currentTarget as HTMLElement | null)?.parentElement?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next]?.focus()
}
const countOf = (v: AmzDayView) => single.value?.day?.counts[v] ?? null
</script>

<template>
  <div class="sd">
    <StateNotice v-if="!suspended && targets.length === 0" kind="empty" :title="filtered ? t('amz.group.empty',{kind:t('amz.tab.shop')}) : t('amz.targets.none')" :detail="filtered ? t('amz.group.all') : t('amz.targets.noneShop')" />
    <div v-else-if="targets.length > 0" class="sd__stack">
      <AmzDayDock v-if="!suspended" :title="overview ? t('amz.shop.all') : target ? targetName(target) : ''" :identity="overview ? null : target?.sellerId" :site="overview ? t('amz.shop.count',{count:targets.length}) : target?.site ?? ''" :paused="!overview && !!target && !target.enabled">
        <template #date>
          <AmzDatePicker :date="shownDate" :pinned="pinnedDate !== null" :latest="latest" @choose="chooseDate" @follow="followLatest" />
        </template>
        <template #switch><slot v-if="!overview" name="target-switch" :target="target" /></template>
        <template #footer>
          <div class="chg" role="tablist" :aria-label="t('amz.day.changes')">
            <button
              v-for="(value, index) in DAY_VIEWS"
              :id="tabId(value)"
              :key="value"
              type="button"
              role="tab"
              class="chg__tab"
              :class="`chg__tab--${value}`"
              :aria-selected="view === value"
              :aria-controls="panelId"
              :tabindex="view === value ? 0 : -1"
              :data-amz="`view-${value}`"
              @click="chooseView(value)"
              @keydown="onViewKey($event, index)"
            >
              <span class="chg__label">{{ t(`amz.day.view.${value}`) }}</span>
              <span v-if="!overview" class="chg__count" :title="countOf(value) === null ? t('amz.day.countUnknown') : undefined">{{ value !== 'all' && single?.day?.comparisonStatus === 'partialDay' && countOf(value) !== null ? '≥' : '' }}{{ countOf(value) ?? '—' }}</span>
            </button>
          </div>
          <p v-if="single?.basis" class="chg__basis" :class="{ 'chg__basis--warn': single.day?.comparisonStatus !== 'comparable' }" role="status">{{ single.basis }}</p>
          <p v-else-if="overview && !pinnedDate" class="chg__basis">{{ t('amz.shop.latestEach') }}</p>
        </template>
      </AmzDayDock>

      <!-- Below the date / change bar: compact shop list left, merchandise right. -->
      <div class="sd__layout">
        <AmzTargetRail v-if="!suspended" class="sd__rail" :targets="targets" :selected-id="overview ? null : targetId" kind="shop" :label="t('amz.tab.shop')" @all="chooseAll" @choose="chooseTarget" />

        <section class="sd__main" :aria-label="suspended ? undefined : overview ? t('amz.shop.all') : target ? targetName(target) : t('amz.tab.shop')">
          <AmzMerchToolbar v-if="!suspended" v-model:draft="draftQ" :applied="appliedQ" :layout="layout" :read-at="single?.readAt ?? null" @apply="applySearch" @reset="resetSearch" @update:layout="emit('update:layout', $event)" />
          <nav v-if="!suspended && overview && pages > 1" class="shop-pager" :aria-label="t('amz.shop.all')"><el-button :disabled="shopPage === 1" data-amz="shops-prev" @click="shopPage--">{{ t('pager.prev') }}</el-button><span>{{ t('amz.shop.page',{page:shopPage,pages}) }}</span><el-button :disabled="shopPage >= pages" data-amz="shops-next" @click="shopPage++">{{ t('pager.next') }}</el-button></nav>
          <div :id="panelId" class="sd__panel" role="tabpanel" :aria-labelledby="tabId(view)">
            <AmzShopDayRows v-for="shop in visible" :key="shop.id" ref="rows" :target="shop" :date="pinnedDate" :view="view" :q="appliedQ" :layout="layout" :overview="overview" :active="active" :suspended="suspended" @follow="followLatest" />
          </div>
        </section>
      </div>
    </div>

  </div>
</template>

<style scoped>
.sd { min-width: 0; }
.sd__stack { display: flex; flex-direction: column; gap: 8px; min-width: 0; }
.sd__layout { display: grid; grid-template-columns: 168px minmax(0, 1fr); align-items: start; gap: 8px; min-width: 0; }
.sd__main { display: flex; flex-direction: column; gap: 8px; min-width: 0; }
.sd__panel, .sd__data { display: flex; flex-direction: column; gap: 8px; min-width: 0; }
.shop-pager { display: flex; align-items: center; justify-content: flex-end; gap: 8px; padding: 4px 8px; border: 1px solid var(--yfn-border); border-radius: var(--yfn-radius-panel); background: var(--yfn-surface-panel); font-size: var(--yfn-fs-xs); color: var(--yfn-text-secondary); }

/* Change tabs live in the day dock footer: ALL | NEW | REMOVED with complete link-set counts (unknown stays "—"). */
.chg { display: inline-flex; gap: 2px; padding: 2px; border-radius: var(--yfn-radius-md); background: var(--yfn-seg-track); }
.chg__tab { display: inline-flex; align-items: center; gap: 6px; min-height: 24px; padding: 0 10px; border: 0; border-radius: var(--yfn-radius-sm); background: transparent; color: var(--yfn-text-secondary); font: inherit; font-size: var(--yfn-fs-xs); font-weight: var(--yfn-fw-medium); cursor: pointer; transition: var(--yfn-transition-colors); }
.chg__tab:hover { color: var(--yfn-text-primary); }
.chg__tab:focus-visible { outline: none; box-shadow: var(--yfn-focus-ring); }
.chg__count { min-width: 20px; padding: 0 5px; border-radius: var(--yfn-radius-sm); background: var(--yfn-surface-panel); color: var(--yfn-text-secondary); font-size: 11px; font-weight: var(--yfn-fw-semibold); line-height: 17px; text-align: center; font-variant-numeric: tabular-nums; }
.chg__tab[aria-selected="true"] { background: var(--yfn-surface-panel); color: var(--yfn-text-primary); font-weight: var(--yfn-fw-semibold); box-shadow: var(--yfn-seg-shadow); }
.chg__tab--all[aria-selected="true"] .chg__count { background: var(--yfn-brand-600); color: var(--yfn-text-inverse); }
.chg__tab--added[aria-selected="true"] .chg__count { background: var(--yfn-success-600); color: var(--yfn-text-inverse); }
.chg__tab--removed[aria-selected="true"] .chg__count { background: var(--yfn-danger-600); color: var(--yfn-text-inverse); }
.chg__basis { margin: 0; color: var(--yfn-text-secondary); font-size: var(--yfn-fs-xs); font-variant-numeric: tabular-nums; }
.chg__basis--warn { color: var(--yfn-warning-600); font-weight: var(--yfn-fw-medium); }

@media (prefers-reduced-motion: reduce) { .chg__tab { transition: none; } }
@media (max-width: 900px) {
  .sd__layout { grid-template-columns: minmax(0, 1fr); }
}
@media (max-width: 560px) {
  .chg { display: flex; width: 100%; }
  .chg__tab { flex: 1 1 0; justify-content: center; padding: 0 8px; }
}
</style>
