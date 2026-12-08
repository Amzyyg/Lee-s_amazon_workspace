// Visited-page tabs of the shell header. Presentation state only: it remembers which routes were opened during this browser
// session so the header can offer one-click return. In memory (no storage), holds no page data, and every tab is a plain link
// to its original route; opening a tab remounts that route's view exactly like any other navigation.
import { defineStore } from 'pinia'
import { ref } from 'vue'
import type { MessageKey } from '../i18n'

export interface PageTab {
  /** Route name; detail routes add their params so two campaigns are two tabs. */
  key: string
  /** Last full path (query and hash included) of the route while it was open. */
  to: string
  labelKey: MessageKey
  /** Short identifier for detail routes (e.g. the campaign id), shown after the label. */
  detail: string | null
}

export const MAX_PAGE_TABS = 10

export const usePageTabsStore = defineStore('pageTabs', () => {
  const tabs = ref<PageTab[]>([])

  function visit(tab: PageTab): void {
    const at = tabs.value.findIndex((entry) => entry.key === tab.key)
    if (at >= 0) {
      tabs.value[at] = tab
      return
    }
    tabs.value.push(tab)
    if (tabs.value.length > MAX_PAGE_TABS) tabs.value.shift()
  }

  function close(key: string): void {
    tabs.value = tabs.value.filter((entry) => entry.key !== key)
  }

  return { tabs, visit, close }
})
