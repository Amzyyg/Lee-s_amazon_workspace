// Active campaign-report query owner. A tab revisit verifies the current published data with a new read.
// Only an identical request that is STILL IN FLIGHT is joined; completed results never bypass server verification.
// Query/revision/identity changes supersede the old request, while draft-only edits do not trigger reads.
import { watch, type Ref } from 'vue'
import type { RequestPhase } from '../../../composables/useRequest'
import type { ReportKind, ReportRequest } from '../../../types/adsWorkflow'

export interface ReportLoaderHandle {
  phase: Ref<RequestPhase>
  run: (params: ReportRequest) => Promise<void>
}

/** Remembers the key each report last started with; decides whether a (re)visit must send again. */
export function createReportRunGate(): {
  claim: (report: ReportKind, key: string, phase: RequestPhase) => boolean
  clear: () => void
} {
  const started = new Map<ReportKind, string>()
  return {
    /** true = start a verified read; false = join the identical request that is still pending. */
    claim(report, key, phase) {
      if (started.get(report) === key && phase === 'loading') return false
      started.set(report, key)
      return true
    },
    clear() {
      started.clear()
    },
  }
}

export function useReportLoader(options: {
  request: () => ReportRequest | null
  revision: () => number
  handleFor: (report: ReportKind) => ReportLoaderHandle
}): { clear: () => void } {
  const gate = createReportRunGate()
  watch(
    () => `${JSON.stringify(options.request())}#${options.revision()}`,
    (key) => {
      const request = options.request()
      if (request === null) return
      const handle = options.handleFor(request.report)
      if (!gate.claim(request.report, key, handle.phase.value)) return
      void handle.run(request)
    },
    { immediate: true },
  )
  return { clear: gate.clear }
}
