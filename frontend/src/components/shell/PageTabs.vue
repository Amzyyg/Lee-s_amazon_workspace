<script setup lang="ts">
// Visited-page tabs in the precision header strip. Pure navigation memory: each tab links to its original route,
// route guards run normally, and closing a tab never mutates page data. Active tab gets a crisp white surface + indigo top bar.
import { computed, nextTick, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { t } from '../../i18n'
import { usePageTabsStore, type PageTab } from '../../stores/pageTabs'
import { itemOfNavRoute, navRouteOf } from './navGroups'

const route = useRoute()
const router = useRouter()
const store = usePageTabsStore()
const list = ref<HTMLElement | null>(null)

const current = computed<PageTab | null>(() => {
  if (typeof route.name !== 'string' || route.name === 'not-found') return null
  const detail = route.meta.navRoute !== undefined
  const item = itemOfNavRoute(navRouteOf(route.name, route.meta.navRoute))
  const labelKey = detail ? route.meta.titleKey : (item?.labelKey ?? route.meta.titleKey)
  if (labelKey === undefined) return null
  const params = Object.values(route.params).map(String)
  const scope = (route.meta.tabQuery ?? []).map((name) => (typeof route.query[name] === 'string' ? (route.query[name] as string) : ''))
  const scoped = detail && scope.length > 0
  return {
    key: detail ? (scoped ? `${route.name}:${JSON.stringify([...params, ...scope])}` : `${route.name}:${params.join('/')}`) : route.name,
    to: route.fullPath,
    labelKey,
    detail: detail ? (scoped ? [params.at(-1), scope.filter((part) => part !== '').join('/')].filter((part) => part !== undefined && part !== '').join(' · ') || null : (params.at(-1) ?? null)) : null,
  }
})
const activeKey = computed(() => current.value?.key ?? null)

watch(
  () => [current.value?.key, current.value?.to] as const,
  () => {
    if (current.value === null) return
    store.visit(current.value)
    void nextTick(() => list.value?.querySelector('[aria-current="page"]')?.scrollIntoView({ inline: 'nearest', block: 'nearest' }))
  },
  { immediate: true },
)

function label(tab: PageTab): string {
  return tab.detail === null ? t(tab.labelKey) : `${t(tab.labelKey)} · ${tab.detail}`
}

async function onClose(tab: PageTab): Promise<void> {
  if (tab.key === activeKey.value) {
    const at = store.tabs.findIndex((entry) => entry.key === tab.key)
    const next = store.tabs[at + 1] ?? store.tabs[at - 1]
    if (next === undefined) return
    if ((await router.push(next.to)) !== undefined) return
  }
  store.close(tab.key)
}
</script>

<template>
  <nav class="pt" :aria-label="t('shell.pageTabs')">
    <ul ref="list" class="pt__list">
      <li v-for="tab in store.tabs" :key="tab.key" class="pt__tab" :class="{ 'pt__tab--on': tab.key === activeKey }">
        <RouterLink :to="tab.to" class="pt__link" :aria-current="tab.key === activeKey ? 'page' : undefined" :title="label(tab)">{{ label(tab) }}</RouterLink>
        <button
          v-if="store.tabs.length > 1"
          type="button"
          class="pt__close"
          :aria-label="t('shell.closeTab', { name: label(tab) })"
          :title="t('shell.closeTab', { name: label(tab) })"
          @click="onClose(tab)"
        >
          <span aria-hidden="true">×</span>
        </button>
      </li>
    </ul>
  </nav>
</template>

<style scoped>
.pt {
  display: flex;
  align-items: center;
  min-width: 0;
  height: 100%;
}

.pt__list {
  display: flex;
  align-items: center;
  gap: 4px;
  min-width: 0;
  margin: 0;
  padding: 0;
  list-style: none;
  overflow-x: auto;
  scrollbar-width: none;
}

.pt__list::-webkit-scrollbar {
  display: none;
}

.pt__tab {
  display: flex;
  flex: none;
  align-items: center;
  max-width: 176px;
  height: 28px;
  border: 1px solid transparent;
  border-radius: var(--yfn-radius-md);
  color: var(--yfn-text-secondary);
  background: transparent;
  transition: var(--yfn-transition-colors);
}

.pt__tab:hover {
  background: var(--yfn-gray-75);
  color: var(--yfn-text-primary);
}

.pt__tab--on,
.pt__tab--on:hover {
  background: var(--yfn-surface-panel);
  border-color: var(--yfn-brand-200);
  box-shadow: var(--yfn-shadow-xs);
  color: var(--yfn-brand-600);
}

.pt__link {
  min-width: 0;
  padding: 0 4px 0 10px;
  overflow: hidden;
  color: inherit;
  font-size: var(--yfn-fs-sm);
  font-weight: var(--yfn-fw-medium);
  line-height: 26px;
  text-overflow: ellipsis;
  white-space: nowrap;
  text-decoration: none;
}

.pt__tab:not(:has(.pt__close)) .pt__link {
  padding-right: 10px;
}

.pt__link:hover {
  color: inherit;
  text-decoration: none;
}

.pt__link:focus-visible {
  outline: none;
  box-shadow: var(--yfn-focus-ring-inset);
  border-radius: var(--yfn-radius-sm);
}

.pt__tab--on .pt__link {
  font-weight: var(--yfn-fw-semibold);
}

.pt__close {
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 16px;
  height: 16px;
  margin-right: 5px;
  padding: 0;
  border: 0;
  border-radius: var(--yfn-radius-sm);
  background: transparent;
  color: var(--yfn-text-muted);
  font: inherit;
  font-size: 13px;
  line-height: 1;
  cursor: pointer;
  transition: var(--yfn-transition-colors);
}

.pt__close:hover {
  background: var(--yfn-gray-100);
  color: var(--yfn-text-primary);
}

.pt__close:focus-visible {
  outline: none;
  box-shadow: var(--yfn-focus-ring-inset);
}
</style>
