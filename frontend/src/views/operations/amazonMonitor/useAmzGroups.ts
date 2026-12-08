import { computed, ref, shallowRef } from 'vue'
import type { AmzTarget } from '../../../types/amazonMonitor'

export interface AmzLocalGroup { id: string; name: string; members: string[] }
const KEY = 'yfn.amazon-monitor.product-groups.v1'
export const UNGROUPED = ':ungrouped'

// Only group names and stable target IDs live here. No API, settings, run data or credentials.
export function useAmzGroups() {
  const groups = shallowRef<AmzLocalGroup[]>([]), selected = ref(''), storageError = ref(false)
  let previous: string | null = null
  function load() {
    try {
      if (typeof localStorage === 'undefined') return
      const raw = localStorage.getItem(KEY), list: unknown = raw === null ? [] : JSON.parse(raw)
      if (!Array.isArray(list) || !list.every(g => g && typeof g.id === 'string' && typeof g.name === 'string' && Array.isArray(g.members) && g.members.every((m: unknown) => typeof m === 'string'))) throw new Error('invalid groups')
      groups.value = list; previous = raw; storageError.value = false
      if (selected.value !== UNGROUPED && !list.some(g => g.id === selected.value)) selected.value = ''
    } catch { storageError.value = true }
  }
  load()
  function persist(next: AmzLocalGroup[]) {
    try {
      if (localStorage.getItem(KEY) !== previous) { load(); storageError.value = true; return false }
      const json = JSON.stringify(next); localStorage.setItem(KEY,json); previous = json; groups.value = next; storageError.value = false
      return true
    } catch { storageError.value = true; return false }
  }
  const members = computed(() => new Set(selected.value === UNGROUPED ? groups.value.flatMap(g => g.members) : groups.value.find(g => g.id === selected.value)?.members ?? []))
  function matches(t: AmzTarget) { return !selected.value || (selected.value === UNGROUPED ? !members.value.has(t.id) : members.value.has(t.id)) }
  return { groups, selected, matches, persist, storageError, load }
}
