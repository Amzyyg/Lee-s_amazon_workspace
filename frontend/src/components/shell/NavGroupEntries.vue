<script setup lang="ts">
// Entries of one navigation group inside the Deep Midnight/Slate rail (inline tree or collapsed flyout).
// Preserves all routes, nested subgroups, dynamic operations project list, and shared-route shortcut highlights.
import { computed } from 'vue'
import { useRoute } from 'vue-router'
import { isNavSubgroup, type NavEntry, type NavGroup } from '../../config/navigation'
import { t } from '../../i18n'
import { useOperationsProjects } from '../../stores/operationsProjects'
import { useShellStore } from '../../stores/shell'
import { groupOfNavRoute, navRouteOf } from './navGroups'
import { prefetchRoute } from '../../auth/guard'
import NavRailItem from './NavRailItem.vue'

const props = defineProps<{ group: NavGroup; flat?: boolean; idPrefix: string; filterText?: string }>()
defineEmits<{ navigate: [] }>()

const route = useRoute()
const shell = useShellStore()
const operations = useOperationsProjects()
const navRoute = computed(() => navRouteOf(typeof route.name === 'string' ? route.name : null, route.meta.navRoute))
const activeGroup = computed(() => groupOfNavRoute(navRoute.value, undefined, shell.navGroupKey))
const query = computed(() => (props.filterText ?? '').trim().toLowerCase())
const groupMatched = computed(() => query.value !== '' && t(props.group.labelKey).toLowerCase().includes(query.value))

const visibleEntries = computed<NavEntry[]>(() => {
  const q = query.value
  if (!q || groupMatched.value) return props.group.entries
  const out: NavEntry[] = []
  for (const entry of props.group.entries) {
    if (isNavSubgroup(entry)) {
      if (t(entry.labelKey).toLowerCase().includes(q)) {
        out.push(entry)
      } else {
        const items = entry.items.filter((item) => t(item.labelKey).toLowerCase().includes(q))
        if (items.length > 0) out.push({ ...entry, items })
      }
    } else {
      const itemHit = t(entry.labelKey).toLowerCase().includes(q)
      const projectHit = entry.children === 'operationsProjects' && operations.projects.some((p) => p.name.toLowerCase().includes(q))
      if (itemHit || projectHit) out.push(entry)
    }
  }
  return out
})

const visibleProjects = computed(() => {
  const q = query.value
  if (!q || groupMatched.value) return operations.projects
  const opsEntry = props.group.entries.find((e) => !isNavSubgroup(e) && e.children === 'operationsProjects')
  if (opsEntry && t(opsEntry.labelKey).toLowerCase().includes(q)) return operations.projects
  return operations.projects.filter((p) => p.name.toLowerCase().includes(q))
})

function isOpen(key: string): boolean {
  return shell.expandedNavKeys[key] === true
}

function toggle(key: string): void {
  shell.expandedNavKeys[key] = !isOpen(key)
}

function isActive(routeName: string): boolean {
  return navRoute.value === routeName && activeGroup.value?.labelKey === props.group.labelKey
}

function isProjectActive(projectId: string): boolean {
  return route.name === 'operations' && route.params.projectId === projectId
}

function entryKey(entry: NavEntry): string {
  return isNavSubgroup(entry) ? `sub-${entry.labelKey}` : entry.routeName
}

function panelId(key: string): string {
  return `${props.idPrefix}-${key}`
}
</script>

<template>
  <div class="ne" :class="{ 'ne--flat': flat }">
    <template v-for="entry in visibleEntries" :key="entryKey(entry)">
      <div v-if="isNavSubgroup(entry)" class="rail__subgroup" role="group" :aria-label="t(entry.labelKey)">
        <p v-if="flat" class="rail__subgroup-head">
          <span class="rail__heading-icon" aria-hidden="true"><component :is="entry.icon" /></span>
          <span class="rail__heading-text">{{ t(entry.labelKey) }}</span>
        </p>
        <button
          v-else
          type="button"
          class="rail__subgroup-label"
          :class="{ 'rail__subgroup-label--active': entry.items.some((item) => isActive(item.routeName)) }"
          :title="t(entry.labelKey)"
          :aria-expanded="Boolean(query) || isOpen(entry.labelKey)"
          :aria-controls="panelId(entry.labelKey)"
          @click="toggle(entry.labelKey)"
        >
          <span class="rail__heading-icon" aria-hidden="true"><component :is="entry.icon" /></span>
          <span class="rail__heading-text">{{ t(entry.labelKey) }}</span>
          <span class="rail__chevron" :class="{ 'rail__chevron--open': Boolean(query) || isOpen(entry.labelKey) }" aria-hidden="true" />
        </button>
        <div v-show="flat || Boolean(query) || isOpen(entry.labelKey)" :id="panelId(entry.labelKey)" class="rail__subgroup-items">
          <NavRailItem
            v-for="item in entry.items"
            :key="item.routeName"
            :item="item"
            :active="isActive(item.routeName)"
            @navigate="$emit('navigate')"
          />
        </div>
      </div>
      <template v-else>
        <div class="rail__entry-row">
          <NavRailItem :item="entry" :active="isActive(entry.routeName)" @navigate="$emit('navigate')" />
          <button
            v-if="entry.children === 'operationsProjects'"
            type="button"
            class="rail__project-toggle"
            :aria-label="t('ops.projects.label')"
            :title="t('ops.projects.label')"
            :aria-expanded="Boolean(query) || isOpen('operationsProjects')"
            :aria-controls="panelId('operationsProjects')"
            @click="toggle('operationsProjects')"
          >
            <span class="rail__chevron" :class="{ 'rail__chevron--open': Boolean(query) || isOpen('operationsProjects') }" aria-hidden="true" />
          </button>
        </div>
        <ul
          v-if="entry.children === 'operationsProjects'"
          v-show="Boolean(query) || isOpen('operationsProjects')"
          :id="panelId('operationsProjects')"
          class="rail__sub"
          :aria-label="t('ops.projects.label')"
        >
          <li v-if="operations.phase === 'loading' && operations.projects.length === 0" class="rail__sub-note">
            {{ t('ops.rail.loading') }}
          </li>
          <li v-else-if="operations.phase === 'error' && operations.projects.length === 0" class="rail__sub-note">
            {{ t('ops.rail.unreadable') }}
          </li>
          <li v-for="project in visibleProjects" :key="project.projectId">
            <RouterLink
              :to="{ name: 'operations', params: { projectId: project.projectId } }"
              class="rail__sub-item"
              :class="{ 'rail__sub-item--active': isProjectActive(project.projectId) }"
              :aria-current="isProjectActive(project.projectId) ? 'true' : undefined"
              :title="project.name"
              @click="$emit('navigate')"
              @mouseenter="prefetchRoute('operations')"
              @focus="prefetchRoute('operations')"
            >{{ project.name }}</RouterLink>
          </li>
        </ul>
      </template>
    </template>
  </div>
</template>

<style scoped>
.ne,
.rail__subgroup,
.rail__subgroup-items {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.ne--flat .rail__subgroup {
  margin-top: 6px;
  padding-top: 6px;
  border-top: 1px solid var(--yfn-nav-divider);
}

.rail__subgroup-head {
  display: flex;
  align-items: center;
  gap: 6px;
  margin: 0;
  padding: 2px 8px;
  color: var(--yfn-rail-muted);
  font-size: 10.5px;
  font-weight: var(--yfn-fw-bold);
  letter-spacing: var(--yfn-tracking-eyebrow);
  text-transform: uppercase;
}

.rail__subgroup-label,
.rail__project-toggle {
  display: flex;
  align-items: center;
  gap: 7px;
  min-height: 28px;
  padding: 3px 8px;
  border: 0;
  border-radius: var(--yfn-radius-md);
  background: transparent;
  color: var(--yfn-rail-muted);
  font: inherit;
  text-align: left;
  cursor: pointer;
  transition: var(--yfn-transition-colors);
}

.rail__subgroup-label {
  width: 100%;
  font-size: var(--yfn-fs-base);
  font-weight: var(--yfn-fw-medium);
}

.rail__subgroup-label:hover,
.rail__project-toggle:hover {
  background: var(--yfn-rail-hover);
  color: var(--yfn-rail-strong);
}

.rail__subgroup-label:focus-visible,
.rail__project-toggle:focus-visible {
  outline: 2px solid var(--yfn-focus-outline);
  outline-offset: -2px;
}

.rail__subgroup-label--active {
  color: var(--yfn-rail-strong);
  font-weight: var(--yfn-fw-semibold);
}

.rail__heading-icon {
  display: inline-flex;
  flex: none;
  font-size: 14px;
  opacity: 0.85;
}

.rail__heading-icon :deep(svg) {
  width: 1em;
  height: 1em;
}

.rail__heading-text {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.rail__chevron {
  display: block;
  flex: 0 0 5px;
  width: 5px;
  height: 5px;
  margin: 0 2px 0 auto;
  border-right: 1.5px solid currentColor;
  border-bottom: 1.5px solid currentColor;
  transform: rotate(-45deg);
  transition: transform var(--yfn-dur-fast) var(--yfn-ease);
}

.rail__chevron--open {
  transform: rotate(45deg);
}

.rail__subgroup-items {
  margin-left: 11px;
  padding-left: 6px;
  border-left: 1px solid var(--yfn-nav-divider);
}

.ne--flat .rail__subgroup-items {
  margin-left: 0;
  padding-left: 0;
  border-left: 0;
}

.rail__entry-row {
  display: flex;
  align-items: center;
  gap: 2px;
  min-width: 0;
}

.rail__entry-row > :deep(.rail__item) {
  flex: 1;
  min-width: 0;
}

.rail__project-toggle {
  flex: none;
  width: 24px;
  min-height: 28px;
  padding: 4px;
  justify-content: center;
}

.rail__sub {
  display: flex;
  flex-direction: column;
  gap: 1px;
  margin: 1px 0 3px 15px;
  padding: 0 0 0 7px;
  list-style: none;
  border-left: 1px solid var(--yfn-nav-divider);
}

.rail__sub-item {
  display: block;
  min-height: 26px;
  padding: 3px 8px;
  border-radius: var(--yfn-radius-sm);
  color: var(--yfn-rail-muted);
  font-size: var(--yfn-fs-sm);
  line-height: 20px;
  text-decoration: none;
  overflow-wrap: anywhere;
  transition: var(--yfn-transition-colors);
}

.rail__sub-item:hover {
  background: var(--yfn-rail-hover);
  color: var(--yfn-rail-strong);
  text-decoration: none;
}

.rail__sub-item:focus-visible {
  outline: 2px solid var(--yfn-focus-outline);
  outline-offset: -2px;
}

.rail__sub-item--active,
.rail__sub-item--active:hover {
  color: var(--yfn-rail-sub-active-fg);
  background: var(--yfn-rail-sub-active-bg);
  font-weight: var(--yfn-fw-semibold);
}

.rail__sub-note {
  padding: 3px 6px;
  color: var(--yfn-rail-muted);
  font-size: var(--yfn-fs-xs);
}
</style>
