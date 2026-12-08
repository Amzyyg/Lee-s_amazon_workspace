<script setup lang="ts">
// Application shell: full-height Deep Midnight/Slate navigation rail on the left (232px inline tree when expanded,
// 56px icon rail + dark flyout when collapsed, full-tree midnight drawer below md) paired with a compact light
// precision header (visited-page tabs, collection status, session control, sibling quick-switch links) over the pale
// gray workspace canvas. Route keying, KeepAlive/remount identity, and shell store contracts stay intact.
import { computed } from 'vue'
import { useBreakpoint } from '../../composables/useBreakpoint'
import { t } from '../../i18n'
import { useShellStore } from '../../stores/shell'
import LiveRegion from './LiveRegion.vue'
import NavRail from './NavRail.vue'
import PageTabs from './PageTabs.vue'
import TopBar from './TopBar.vue'

const bp = useBreakpoint()
const shell = useShellStore()
const PANEL_ID = 'yfn-nav-rail'

const isMobile = computed(() => bp.below('md'))
const collapsed = computed(() => shell.railCollapsed ?? bp.name.value === 'md')

function onToggle(): void {
  if (isMobile.value) shell.setMobileNav(!shell.mobileNavOpen)
  else shell.toggleRail(collapsed.value)
}

function onDrawerChange(open: boolean): void {
  shell.setMobileNav(open)
}

function closeMobileNav(): void {
  shell.setMobileNav(false)
}
</script>

<template>
  <div
    class="shell"
    data-density="compact"
    :class="{ 'shell--collapsed': collapsed && !isMobile, 'shell--mobile': isMobile }"
  >
    <a class="shell__skip" href="#main-content">{{ t('shell.skipToContent') }}</a>
    <NavRail v-if="!isMobile" :id="PANEL_ID" class="shell__rail" :collapsed="collapsed" />
    <el-drawer
      v-else
      class="yfn-mobile-nav-drawer"
      :model-value="shell.mobileNavOpen"
      direction="ltr"
      size="252px"
      :with-header="false"
      :aria-label="t('shell.navigation')"
      @update:model-value="onDrawerChange"
    >
      <NavRail :collapsed="false" variant="tree" @navigate="closeMobileNav" />
    </el-drawer>
    <TopBar
      class="shell__topbar"
      :mobile="isMobile"
      :collapsed="collapsed"
      :nav-open="shell.mobileNavOpen"
      :controls="isMobile ? undefined : PANEL_ID"
      @toggle="onToggle"
    >
      <template #tabs><PageTabs /></template>
    </TopBar>
    <main id="main-content" class="shell__main" tabindex="-1">
      <slot />
    </main>
    <LiveRegion />
  </div>
</template>

<style scoped>
.shell {
  display: grid;
  grid-template-columns: var(--yfn-rail-w) minmax(0, 1fr);
  grid-template-rows: var(--yfn-topbar-h) minmax(0, 1fr);
  grid-template-areas:
    'rail top'
    'rail main';
  height: 100vh;
  overflow: hidden;
  background: var(--yfn-surface-app);
}

.shell--collapsed {
  grid-template-columns: var(--yfn-rail-w-collapsed) minmax(0, 1fr);
}

.shell--mobile {
  grid-template-columns: minmax(0, 1fr);
  grid-template-areas:
    'top'
    'main';
}

.shell__rail {
  grid-area: rail;
  z-index: var(--yfn-z-rail);
  min-width: 0;
  min-height: 0;
}

.shell__topbar {
  grid-area: top;
  z-index: var(--yfn-z-topbar);
  min-width: 0;
}

.shell__main {
  grid-area: main;
  overflow: auto;
  min-width: 0;
  outline: none;
}

.shell__skip {
  position: absolute;
  left: var(--yfn-space-2);
  top: -100px;
  z-index: 3000;
  padding: var(--yfn-space-2) var(--yfn-space-3);
  background: var(--yfn-surface-panel);
  border: 1px solid var(--yfn-border-strong);
  border-radius: var(--yfn-radius-md);
}

.shell__skip:focus {
  top: var(--yfn-space-2);
}
</style>
