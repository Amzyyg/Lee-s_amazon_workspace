// Shell UI state (Opus-owned).
import { defineStore } from 'pinia'
import { ref } from 'vue'

export const useShellStore = defineStore('shell', () => {
  /** md: rail collapsed by default; user toggle persists for the session. */
  const railCollapsed = ref<boolean | null>(null)
  const mobileNavOpen = ref(false)
  const navGroupKey = ref<string | null>(null)
  const expandedNavKeys = ref<Record<string, boolean>>({})

  function toggleRail(currentlyCollapsed: boolean): void {
    railCollapsed.value = !currentlyCollapsed
  }

  function setMobileNav(open: boolean): void {
    mobileNavOpen.value = open
  }

  return { railCollapsed, mobileNavOpen, navGroupKey, expandedNavKeys, toggleRail, setMobileNav }
})
