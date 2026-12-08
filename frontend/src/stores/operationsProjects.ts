// Operations Dashboard project list (DESIGN.md 4): the single source for the rail sub-list and the top project tabs,
// so both always show the same projects in the same server order. Loading it is a local API read only.
import { defineStore } from 'pinia'
import { computed, ref, shallowRef } from 'vue'
import { ApiError, toApiError } from '../api/http'
import { fetchOperationsOptions } from '../api/operations'
import type { RequestPhase } from '../composables/useRequest'
import type { OperationsOptions, SiteCode } from '../types/operations'

export const useOperationsProjects = defineStore('operationsProjects', () => {
  const options = shallowRef<OperationsOptions | null>(null)
  const phase = ref<RequestPhase>('idle')
  const error = shallowRef<ApiError | null>(null)
  /** Last site viewed per project in this session (memory only, never persisted). */
  const lastSiteByProject = ref<Record<string, SiteCode>>({})
  let controller: AbortController | null = null
  let sequence = 0

  const projects = computed(() => options.value?.projects ?? [])

  async function reload(): Promise<void> {
    controller?.abort()
    const current = new AbortController()
    controller = current
    const ticket = ++sequence
    phase.value = 'loading'
    error.value = null
    try {
      const result = await fetchOperationsOptions(current.signal)
      if (ticket !== sequence) return
      options.value = result
      phase.value = 'success'
    } catch (caught) {
      if (ticket !== sequence) return
      const apiError = toApiError(caught)
      if (apiError.kind === 'aborted') return
      error.value = apiError
      phase.value = 'error'
    }
  }

  async function ensureLoaded(): Promise<void> {
    if (phase.value === 'idle') await reload()
  }

  function rememberSite(projectId: string, siteCode: SiteCode): void {
    if (lastSiteByProject.value[projectId] !== siteCode) {
      lastSiteByProject.value = { ...lastSiteByProject.value, [projectId]: siteCode }
    }
  }

  return { options, projects, phase, error, lastSiteByProject, reload, ensureLoaded, rememberSite }
})
