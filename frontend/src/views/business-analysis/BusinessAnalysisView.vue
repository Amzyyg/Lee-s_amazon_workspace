<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import { useRoute, useRouter, type LocationQuery, type LocationQueryRaw, type LocationQueryValue } from 'vue-router'
import {
  BA_DEFAULT_WINDOW,
  BA_PROFIT_GRAINS,
  BA_SITE_IDS,
  BA_TAB_IDS,
  BA_TAB_WINDOWS,
  baCacheKey,
  getBusinessAnalysis,
  type BaData,
  type BaMeta,
  type BaProfitGrain,
  type BaSiteId,
  type BaTabId,
  type BaWindow,
} from '../../api/businessAnalysis'
import { toApiError } from '../../api/http'
import PageFrame from '../../components/layout/PageFrame.vue'
import { t } from '../../i18n'
import './businessAnalysis.css'
import BaBadge from './components/BaBadge.vue'
import BaNote from './components/BaNote.vue'
import BaPanel from './components/BaPanel.vue'
import { BA_SITES, BA_TABS, getRegisteredTab, type BaNavParams, type BaQueryPatch, type BaViewState } from './tabRegistry'

const route = useRoute()
const router = useRouter()

const rootEl = ref<HTMLDivElement | null>(null)
const siteRailEl = ref<HTMLDivElement | null>(null)
const tabRailEl = ref<HTMLElement | null>(null)
const isMobile = ref(false)

const activeData = shallowRef<BaData | null>(null)
const loadedKey = ref('')
const lastMeta = shallowRef<BaMeta | null>(null)
const loading = ref(false)
const errorMsg = ref<string | null>(null)

let ro: ResizeObserver | null = null
let activeController: AbortController | null = null
const RESERVED_KEYS = new Set(['tab', 'site', 'window', 'grain'])

function firstStr(val: LocationQueryValue | LocationQueryValue[] | undefined): string {
  const item = Array.isArray(val) ? val[0] : val
  return typeof item === 'string' ? item : ''
}

function isSiteId(v: string): v is BaSiteId {
  return (BA_SITE_IDS as readonly string[]).includes(v)
}
function isTabId(v: string): v is BaTabId {
  return (BA_TAB_IDS as readonly string[]).includes(v)
}
function isProfitGrain(v: string): v is BaProfitGrain {
  return (BA_PROFIT_GRAINS as readonly string[]).includes(v)
}

function parseQuery(q: LocationQuery): BaViewState {
  const rawTab = firstStr(q.tab)
  const tab: BaTabId = isTabId(rawTab) ? rawTab : 'pareto'
  const rawSite = firstStr(q.site)
  const site: BaSiteId = isSiteId(rawSite) ? rawSite : 'ALL'
  const rawWin = firstStr(q.window)
  const allowedWins = BA_TAB_WINDOWS[tab] as readonly string[]
  const win: BaWindow = allowedWins.includes(rawWin) ? (rawWin as BaWindow) : BA_DEFAULT_WINDOW[tab]
  const rawGrain = firstStr(q.grain)
  const grain: BaProfitGrain = isProfitGrain(rawGrain) ? rawGrain : 'asin'
  const params: Record<string, string> = {}
  for (const [k, v] of Object.entries(q)) {
    if (RESERVED_KEYS.has(k)) continue
    const s = firstStr(v)
    if (s !== '') params[k] = s
  }
  return { tab, site, window: win, grain, params }
}

const viewState = computed<BaViewState>(() => parseQuery(route.query))
const activeTabDef = computed(() => getRegisteredTab(viewState.value.tab))
const activeTabTitle = computed(() => {
  const reg = activeTabDef.value
  if (reg) return reg.title
  return BA_TABS.find((item) => item.id === viewState.value.tab)?.title ?? viewState.value.tab
})
const currentCacheKey = computed(() => baCacheKey(viewState.value.tab, viewState.value))
const shownData = computed<BaData | null>(() =>
  activeData.value !== null && loadedKey.value === currentCacheKey.value ? activeData.value : null,
)
const asOfText = computed(() => shownData.value?.meta.data_as_of ?? lastMeta.value?.data_as_of ?? '—')

function buildRouteQuery(next: {
  tab: BaTabId
  site: BaSiteId
  window?: BaWindow
  grain?: BaProfitGrain
  params?: Record<string, string>
}): LocationQueryRaw {
  const out: LocationQueryRaw = { tab: next.tab, site: next.site }
  const allowedWins = BA_TAB_WINDOWS[next.tab]
  if (next.window && allowedWins.includes(next.window) && next.window !== BA_DEFAULT_WINDOW[next.tab]) {
    out.window = next.window
  }
  if (next.tab === 'profit' && next.grain && next.grain !== 'asin') {
    out.grain = next.grain
  }
  if (next.params) {
    for (const [k, v] of Object.entries(next.params)) {
      if (!RESERVED_KEYS.has(k) && v !== '') out[k] = v
    }
  }
  return out
}

function scrollModuleTop(): void {
  const scroller = rootEl.value?.closest('.shell__main') as HTMLElement | null
  if (scroller) scroller.scrollTop = 0
}

function centerActiveChips(): void {
  for (const rail of [siteRailEl.value, tabRailEl.value]) {
    const act = rail?.querySelector('.is-active') as HTMLElement | null
    act?.scrollIntoView({ inline: 'center', block: 'nearest' })
  }
}

function selectSite(siteId: BaSiteId): void {
  if (viewState.value.site === siteId) return
  const query = buildRouteQuery({
    tab: viewState.value.tab,
    site: siteId,
    window: viewState.value.window,
    grain: viewState.value.grain,
    params: {},
  })
  void router.replace({ query })
}

function go(nextTab: BaTabId, rawParams?: BaNavParams): void {
  const tabChanged = viewState.value.tab !== nextTab
  let nextSite = viewState.value.site
  let nextWin: BaWindow = tabChanged ? BA_DEFAULT_WINDOW[nextTab] : viewState.value.window
  let nextGrain: BaProfitGrain = tabChanged ? 'asin' : viewState.value.grain
  const cleanParams: Record<string, string> = {}
  if (rawParams) {
    for (const [k, v] of Object.entries(rawParams)) {
      if (v === null || v === undefined || v === '') continue
      const s = String(v)
      if (k === 'site' && isSiteId(s)) nextSite = s
      else if (k === 'window' && (BA_TAB_WINDOWS[nextTab] as readonly string[]).includes(s)) nextWin = s as BaWindow
      else if (k === 'grain' && isProfitGrain(s)) nextGrain = s
      else if (!RESERVED_KEYS.has(k)) cleanParams[k] = s
    }
  }
  const query = buildRouteQuery({ tab: nextTab, site: nextSite, window: nextWin, grain: nextGrain, params: cleanParams })
  if (tabChanged) {
    scrollModuleTop()
    void router.push({ query })
  } else {
    void router.replace({ query })
  }
}

function setParams(patch: BaNavParams): void {
  setQuery({ params: patch })
}

function setQuery(patch: BaQueryPatch): void {
  const cur = viewState.value
  const mergedParams: Record<string, string> = { ...cur.params }
  if (patch.params) {
    for (const [k, v] of Object.entries(patch.params)) {
      if (RESERVED_KEYS.has(k)) continue
      if (v === null || v === undefined || v === '') delete mergedParams[k]
      else mergedParams[k] = String(v)
    }
  }
  const query = buildRouteQuery({
    tab: cur.tab,
    site: patch.site ?? cur.site,
    window: patch.window ?? cur.window,
    grain: patch.grain ?? cur.grain,
    params: mergedParams,
  })
  void router.replace({ query })
}

const tabComputed = computed(() => {
  const def = activeTabDef.value
  const data = shownData.value
  if (!def || !data) return null
  return def.compute(data as never, viewState.value)
})

async function loadData(force = false): Promise<void> {
  if (route.name !== 'business-analysis') return
  const st = viewState.value
  const key = baCacheKey(st.tab, st)
  if (!force && loadedKey.value === key && activeData.value !== null) return
  activeController?.abort()
  const controller = new AbortController()
  activeController = controller
  loading.value = true
  errorMsg.value = null
  try {
    const res = await getBusinessAnalysis(
      st.tab,
      { site: st.site, window: st.window, grain: st.grain },
      { signal: controller.signal, force },
    )
    if (controller.signal.aborted) return
    activeData.value = res
    loadedKey.value = key
    lastMeta.value = res.meta
    loading.value = false
  } catch (caught) {
    const err = toApiError(caught)
    if (err.kind === 'aborted' || controller.signal.aborted) return
    errorMsg.value = err.detail || err.reason || err.message
    loading.value = false
  }
}

watch(
  () => [route.name, viewState.value.tab, currentCacheKey.value] as const,
  ([name]) => {
    if (name !== 'business-analysis') return
    void loadData(false)
    void nextTick(centerActiveChips)
  },
  { immediate: true },
)

watch(() => viewState.value.site, () => { void nextTick(centerActiveChips) })

onMounted(() => {
  const el = rootEl.value
  if (el) {
    isMobile.value = el.clientWidth > 0 && el.clientWidth <= 680
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver((entries) => {
        const w = entries[0]?.contentRect.width ?? el.clientWidth
        if (w > 0) isMobile.value = w <= 680
      })
      ro.observe(el)
    }
  }
  void nextTick(centerActiveChips)
})

onBeforeUnmount(() => {
  activeController?.abort()
  activeController = null
  ro?.disconnect()
  ro = null
})
</script>

<template>
  <PageFrame class="yfn-ba-frame" dense layout="analysis" :title="t('businessAnalysis.title')">
    <template #context>
      <div class="yfn-ba-context">
        <span>数据截至 {{ asOfText }}</span>
        <span>金额：人民币（按月汇率换算）</span>
        <span>CA/US 无商品级数据未纳入</span>
      </div>
    </template>

    <div ref="rootEl" class="yfn-ba" :class="{ 'is-narrow': isMobile }">
      <div class="yfn-sticky-deck">
        <div ref="siteRailEl" class="yfn-chip-rail" role="group" aria-label="站点筛选">
          <span class="yfn-rail-label">站点</span>
          <button
            v-for="s in BA_SITES"
            :key="s.id"
            type="button"
            class="yfn-site-chip"
            :class="{ 'is-active': viewState.site === s.id }"
            :aria-pressed="viewState.site === s.id"
            @click="selectSite(s.id)"
          >
            {{ s.label }}
          </button>
        </div>

        <nav ref="tabRailEl" class="yfn-chip-rail yfn-tab-rail" aria-label="分析模型">
          <button
            v-for="item in BA_TABS"
            :key="item.id"
            type="button"
            class="yfn-model-chip"
            :class="{ 'is-active': viewState.tab === item.id }"
            :aria-current="viewState.tab === item.id ? 'page' : undefined"
            @click="go(item.id, {})"
          >
            {{ getRegisteredTab(item.id)?.title ?? item.title }}
          </button>
        </nav>
      </div>

      <div class="yfn-main">
        <BaPanel v-if="!activeTabDef" :title="activeTabTitle">
          <template #actions>
            <BaBadge text="待接入" tone="info" />
          </template>
          <BaNote text="待接入" />
        </BaPanel>

        <component
          :is="activeTabDef.component"
          v-else-if="shownData"
          :data="shownData"
          :state="viewState"
          :computed="tabComputed"
          :is-mobile="isMobile"
          :go="go"
          :set-params="setParams"
          :set-query="setQuery"
        />

        <BaPanel v-else-if="errorMsg" :title="activeTabTitle">
          <template #actions>
            <BaBadge text="请求失败" tone="neg" />
            <button type="button" class="yfn-btn yfn-btn--primary" @click="loadData(true)">重试</button>
          </template>
          <BaNote :text="errorMsg" />
        </BaPanel>

        <BaPanel v-else :title="activeTabTitle">
          <BaNote :text="loading ? '正在加载经营分析数据…' : '暂无数据'" />
        </BaPanel>
      </div>
    </div>
  </PageFrame>
</template>
